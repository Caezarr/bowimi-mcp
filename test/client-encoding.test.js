/**
 * Test: BowimiClient encodes path IDs and query fields.
 *
 * IDs containing /, ?, #, or % must not break or traverse URL paths.
 * queryLocations must pass `fields` via params, not string interpolation.
 */

import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert";
import { BowimiAuth } from "../src/auth.js";
import { BowimiClient } from "../src/client.js";
import { MockFetch } from "./mock-fetch.js";

/** Characters that break unencoded path interpolation. */
const NASTY_ID = "a/b?c=1#d%e";
const ENCODED_ID = encodeURIComponent(NASTY_ID);

describe("BowimiClient path encoding", () => {
  let mockFetch;
  let client;
  let originalFetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    mockFetch = new MockFetch();
    globalThis.fetch = mockFetch.createFetch();

    const auth = new BowimiAuth({
      subdomain: "test",
      apiKey: "test:apikey123",
    });
    client = new BowimiClient(auth, "v4.6.1");
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  function lastUrl(method) {
    const calls = mockFetch.getCalls(method);
    assert.ok(calls.length >= 1, `expected at least one ${method} call`);
    return calls[calls.length - 1].url;
  }

  function assertEncodedPath(url, segmentBefore, segmentAfter = "") {
    const encoded = `${segmentBefore}${ENCODED_ID}${segmentAfter}`;
    assert.ok(
      url.includes(encoded),
      `URL should contain encoded path ${encoded}, got ${url}`
    );
    assert.ok(
      !url.includes(`${segmentBefore}${NASTY_ID}`),
      `URL must not contain the raw ID, got ${url}`
    );
    // A slash in the ID must not become an extra path segment.
    assert.ok(!url.includes("/a/b?"), `URL must not split on ID slash, got ${url}`);
  }

  it("encodes userUuid on update and delete", async () => {
    mockFetch.addResponse("users", "PATCH", { status: 200, body: {} });
    mockFetch.addResponse("users", "DELETE", { status: 200, body: {} });

    await client.updateUser(NASTY_ID, { name: "x" });
    assertEncodedPath(lastUrl("PATCH"), "/users/");

    await client.deleteUser(NASTY_ID);
    assertEncodedPath(lastUrl("DELETE"), "/users/");
  });

  it("encodes tag, tag-group, role, team, task, order, and product IDs", async () => {
    mockFetch.addResponse("tags", "PATCH", { status: 200, body: {} });
    mockFetch.addResponse("tag-groups", "DELETE", { status: 200, body: {} });
    mockFetch.addResponse("roles", "PATCH", { status: 200, body: {} });
    mockFetch.addResponse("teams", "DELETE", { status: 200, body: {} });
    mockFetch.addResponse("tasks", "PATCH", { status: 200, body: {} });
    mockFetch.addResponse("orders", "DELETE", { status: 200, body: {} });
    mockFetch.addResponse("products", "PATCH", { status: 200, body: {} });

    await client.updateTag(NASTY_ID, { name: "t" });
    assertEncodedPath(lastUrl("PATCH"), "/tags/");

    await client.deleteTagGroup(NASTY_ID);
    assertEncodedPath(lastUrl("DELETE"), "/tag-groups/");

    await client.updateRole(NASTY_ID, { name: "r" });
    assertEncodedPath(lastUrl("PATCH"), "/roles/");

    await client.deleteTeam(NASTY_ID);
    assertEncodedPath(lastUrl("DELETE"), "/teams/");

    await client.updateTask(NASTY_ID, { title: "x" });
    assertEncodedPath(lastUrl("PATCH"), "/tasks/");

    await client.deleteOrder(NASTY_ID);
    assertEncodedPath(lastUrl("DELETE"), "/orders/");

    await client.updateProduct(NASTY_ID, { name: "p" });
    assertEncodedPath(lastUrl("PATCH"), "/products/");
  });

  it("encodes nested team and entity path segments", async () => {
    mockFetch.addResponse("/members", "GET", { status: 200, body: {} });
    mockFetch.addResponse("/members", "POST", { status: 200, body: {} });
    mockFetch.addResponse("/members", "DELETE", { status: 200, body: {} });
    mockFetch.addResponse("/attributes", "GET", { status: 200, body: {} });
    mockFetch.addResponse("/contact", "GET", { status: 200, body: {} });
    mockFetch.addResponse("locations", "PATCH", { status: 200, body: {} });
    mockFetch.addResponse("companies", "DELETE", { status: 200, body: {} });

    await client.getTeamMembers(NASTY_ID);
    assertEncodedPath(lastUrl("GET"), "/teams/", "/members");

    await client.addTeamMember(NASTY_ID, "user-1");
    assertEncodedPath(lastUrl("POST"), "/teams/", "/members");

    await client.removeTeamMember(NASTY_ID, NASTY_ID);
    const removed = lastUrl("DELETE");
    assert.ok(
      removed.includes(`/teams/${ENCODED_ID}/members/${ENCODED_ID}`),
      `both nested IDs must be encoded, got ${removed}`
    );

    await client.getEntityAttributes(NASTY_ID);
    assertEncodedPath(lastUrl("GET"), "/entity/", "/attributes");

    await client.getEntityContactUuids(NASTY_ID);
    assertEncodedPath(lastUrl("GET"), "/entity/", "/contact");

    await client.updateLocation(NASTY_ID, { name: "loc" });
    assertEncodedPath(lastUrl("PATCH"), "/locations/");

    await client.deleteCompany(NASTY_ID);
    assertEncodedPath(lastUrl("DELETE"), "/companies/");
  });

  it("encodes survey and response UUIDs", async () => {
    mockFetch.addResponse("survey/", "GET", { status: 200, body: {} });
    mockFetch.addResponse("/questions", "GET", { status: 200, body: {} });
    mockFetch.addResponse("/answers", "GET", { status: 200, body: {} });
    mockFetch.addResponse("from-response", "GET", { status: 200, body: {} });

    await client.getSurvey(NASTY_ID);
    assertEncodedPath(lastUrl("GET"), "/survey/");

    await client.getSurveyQuestions(NASTY_ID);
    assertEncodedPath(lastUrl("GET"), "/surveys/", "/questions");

    await client.getSurveyResponseAnswers(NASTY_ID);
    assertEncodedPath(lastUrl("GET"), "/survey-responses/", "/answers");

    await client.getVisitFromResponse(NASTY_ID);
    assertEncodedPath(lastUrl("GET"), "/visit/from-response/");
  });

  it("passes queryLocations fields via params instead of raw interpolation", async () => {
    mockFetch.addResponse("locations", "QUERY", { status: 200, body: { Data: [] } });

    const fields = "name&inject=1#frag";
    await client.queryLocations({ limit: 1 }, fields);

    const url = lastUrl("QUERY");
    const parsed = new URL(url);
    assert.ok(
      parsed.pathname.endsWith("/locations"),
      `path should be /locations, got ${parsed.pathname}`
    );
    assert.strictEqual(parsed.searchParams.get("fields"), fields);
    assert.strictEqual(parsed.searchParams.get("inject"), null);
    assert.ok(
      !url.includes(`locations?fields=${fields}`),
      `fields must not be interpolated raw, got ${url}`
    );
  });
});
