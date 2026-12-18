/**
 * Test: BowimiAuth cookie parsing, login errors, 401 retry, and token coalescing.
 */

import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert";
import { BowimiAuth } from "../src/auth.js";

const EXPIRES = "Wed, 21 Oct 2026 07:28:00 GMT";

function sessionAuth(overrides = {}) {
  return new BowimiAuth({
    email: "user@example.com",
    password: "secret",
    subdomain: "acme",
    ...overrides,
  });
}

describe("Set-Cookie parsing", () => {
  let originalFetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("uses headers.getSetCookie() when available and keeps Expires commas intact", async () => {
    const cookies = [
      `sid=abc; Path=/; Expires=${EXPIRES}`,
      "pref=xyz; Path=/",
    ];
    let combinedGetCalls = 0;
    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      headers: {
        getSetCookie: () => cookies,
        get(name) {
          if (String(name).toLowerCase() === "set-cookie") {
            combinedGetCalls += 1;
            throw new Error("should use getSetCookie() instead of get('set-cookie')");
          }
          return null;
        },
      },
      text: async () => "",
      json: async () => ({}),
    });

    const auth = sessionAuth();
    await auth._fetchWithCookies("https://app.bowimi.com/api/login-with-password");

    assert.strictEqual(combinedGetCalls, 0, "must not fall back to get('set-cookie')");
    assert.strictEqual(auth.cookieJar.sid, "abc");
    assert.strictEqual(auth.cookieJar.pref, "xyz");
    assert.strictEqual(
      Object.prototype.hasOwnProperty.call(auth.cookieJar, "21 Oct 2026 07:28:00 GMT"),
      false,
      "must not treat the Expires date fragment as a cookie",
    );
  });

  it("falls back to comma-safe splitting that does not split on Expires= day commas", async () => {
    const combined =
      `sid=abc; Path=/; Expires=${EXPIRES}, pref=xyz; Path=/`;
    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      headers: {
        get(name) {
          return String(name).toLowerCase() === "set-cookie" ? combined : null;
        },
      },
      text: async () => "",
      json: async () => ({}),
    });

    const auth = sessionAuth();
    await auth._fetchWithCookies("https://app.bowimi.com/api/login-with-password");

    assert.strictEqual(auth.cookieJar.sid, "abc");
    assert.strictEqual(auth.cookieJar.pref, "xyz");
    assert.deepStrictEqual(Object.keys(auth.cookieJar).sort(), ["pref", "sid"]);
  });

  it("parses a single Set-Cookie with Expires= without creating extra jar entries", () => {
    const auth = sessionAuth();
    const jar = auth._parseCookies(`sid=abc; Path=/; Expires=${EXPIRES}`);
    assert.deepStrictEqual(jar, { sid: "abc" });
  });
});

describe("login()", () => {
  let originalFetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("throws a clear error when login-token-details returns non-2xx HTML", async () => {
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes("login-with-password")) {
        return new Response("{}", {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (u.includes("login-token-details")) {
        return new Response("<html>Internal Server Error</html>", {
          status: 500,
          headers: { "Content-Type": "text/html" },
        });
      }
      return new Response("not found", { status: 404 });
    };

    const auth = sessionAuth();
    await assert.rejects(
      () => auth.login(),
      (err) => {
        assert.ok(err instanceof Error);
        assert.strictEqual(
          err.message,
          "Login failed (500): <html>Internal Server Error</html>",
        );
        return true;
      },
    );
  });
});

describe("fetch() 401 handling", () => {
  let originalFetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("returns the 401 response in API key mode without attempting login", async () => {
    const auth = new BowimiAuth({ subdomain: "acme", apiKey: "key-1" });
    const calls = [];
    globalThis.fetch = async (url, opts = {}) => {
      calls.push({ url: String(url), method: opts.method || "GET" });
      if (String(url).includes("login") || String(url).includes("/_auth/token")) {
        return new Response("login should not run", { status: 500 });
      }
      return new Response("denied", { status: 401 });
    };

    const res = await auth.fetch("/users");
    assert.strictEqual(res.status, 401);
    assert.strictEqual(await res.text(), "denied");
    assert.deepStrictEqual(
      calls.map((c) => c.url),
      ["https://acme.bowimi.com/_api/users"],
    );
  });

  it("retries a session 401 after login with refreshed Authorization and Cookie", async () => {
    const auth = sessionAuth();
    auth._token = "stale-token";
    auth._tokenExpiry = Date.now() + 60_000;
    auth.cookieJar = { sid: "stale-session" };

    const calls = [];
    let apiHits = 0;
    globalThis.fetch = async (url, opts = {}) => {
      const u = String(url);
      calls.push({ url: u, headers: { ...(opts.headers || {}) } });
      if (u.includes("/_api/")) {
        apiHits += 1;
        if (apiHits === 1) {
          return new Response("expired", { status: 401 });
        }
        return new Response("ok", { status: 200 });
      }
      if (u.includes("login-with-password")) {
        const headers = new Headers();
        headers.append("Set-Cookie", "sid=fresh-session; Path=/");
        return new Response("{}", { status: 200, headers });
      }
      if (u.includes("login-token-details")) {
        return Response.json({
          accounts: [{ subdomain: "acme", accountUuid: "acc-1" }],
        });
      }
      if (u.includes("complete-login")) {
        return new Response("{}", { status: 200 });
      }
      if (u.includes("/_auth/token")) {
        return new Response("refreshed-token", { status: 200 });
      }
      return new Response("not found", { status: 404 });
    };

    const res = await auth.fetch("/users");
    assert.strictEqual(res.status, 200);
    assert.strictEqual(await res.text(), "ok");

    const apiCalls = calls.filter((c) => c.url.includes("/_api/users"));
    assert.strictEqual(apiCalls.length, 2);
    assert.ok(
      calls.some((c) => c.url.includes("login-with-password")),
      "session 401 should re-login",
    );

    const retry = apiCalls[1];
    assert.strictEqual(retry.headers.Authorization, "Bearer refreshed-token");
    assert.ok(
      String(retry.headers.Cookie).includes("sid=fresh-session"),
      `retry Cookie should use the post-login jar, got: ${retry.headers.Cookie}`,
    );
    assert.ok(
      !String(retry.headers.Cookie).includes("stale-session"),
      "retry Cookie must not keep the stale session id",
    );
  });
});

describe("getToken() coalescing", () => {
  let originalFetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("coalesces parallel getToken() calls onto a single login", async () => {
    const auth = sessionAuth();
    let loginPasswordCalls = 0;
    let tokenRefreshCalls = 0;
    /** @type {(() => void)|undefined} */
    let releaseLogin;
    const gate = new Promise((resolve) => {
      releaseLogin = resolve;
    });

    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes("login-with-password")) {
        loginPasswordCalls += 1;
        await gate;
        return new Response("{}", { status: 200 });
      }
      if (u.includes("login-token-details")) {
        return Response.json({
          accounts: [{ subdomain: "acme", accountUuid: "acc-1" }],
        });
      }
      if (u.includes("complete-login")) {
        return new Response("{}", { status: 200 });
      }
      if (u.includes("/_auth/token")) {
        tokenRefreshCalls += 1;
        return new Response("shared-token", { status: 200 });
      }
      return new Response("not found", { status: 404 });
    };

    const pending = [auth.getToken(), auth.getToken(), auth.getToken()];
    assert.ok(releaseLogin, "login gate should be armed");
    releaseLogin();
    const tokens = await Promise.all(pending);

    assert.deepStrictEqual(tokens, ["shared-token", "shared-token", "shared-token"]);
    assert.strictEqual(loginPasswordCalls, 1, "only one login-with-password should run");
    assert.strictEqual(tokenRefreshCalls, 1, "only one token refresh should run");
  });
});
