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
