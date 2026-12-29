/**
 * Test: ISO date argument parsing and the route/visit tools that use it.
 */

import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/server.js";
import { parseDateArg } from "../src/dates.js";

describe("parseDateArg", () => {
  it("parses a date-only value as UTC midnight", () => {
    assert.strictEqual(parseDateArg("2026-07-01", "from").toISOString(), "2026-07-01T00:00:00.000Z");
  });

  it("moves a date-only end bound to the last millisecond of the day", () => {
    assert.strictEqual(
      parseDateArg("2026-07-31", "to", { endOfDay: true }).toISOString(),
      "2026-07-31T23:59:59.999Z",
    );
  });

  it("keeps an explicit timestamp as given, even for an end bound", () => {
    assert.strictEqual(
      parseDateArg("2026-07-31T12:00:00Z", "to", { endOfDay: true }).toISOString(),
      "2026-07-31T12:00:00.000Z",
    );
  });

  it("rejects unparseable input with the field name", () => {
    assert.throws(() => parseDateArg("last tuesday", "notVisitedSince"), /notVisitedSince must be an ISO 8601 date/);
  });

  it("rejects impossible calendar dates instead of rolling over", () => {
    assert.throws(() => parseDateArg("2026-02-30", "from"), /not a valid calendar date/);
  });

  it("rejects non-ISO inputs that V8 would still parse", () => {
    // new Date() accepts all of these: "1" is 2001-01-01, the others local-time dates.
    for (const value of ["1", "12", "2026", "07/01/2026", "July 1 2026", "2026-7-1", "Tuesday 2026-07-01"]) {
      assert.throws(() => parseDateArg(value, "from"), /from must be an ISO 8601 date/, value);
    }
  });

  it("rejects a timestamp without timezone instead of reading it in server-local time", () => {
    assert.throws(() => parseDateArg("2026-07-01T10:00", "from"), /from needs a timezone, e\.g\. "2026-07-01T10:00Z"/);
    assert.throws(() => parseDateArg("2026-07-01 10:00:00", "to"), /to needs a timezone/);
  });

  it("accepts timestamps with Z or an offset", () => {
    assert.strictEqual(parseDateArg("2026-07-01T10:00Z", "from").toISOString(), "2026-07-01T10:00:00.000Z");
    assert.strictEqual(parseDateArg("2026-07-01T10:00:00.123+02:00", "from").toISOString(), "2026-07-01T08:00:00.123Z");
    assert.strictEqual(parseDateArg(" 2026-07-01 10:00:00-0130 ", "from").toISOString(), "2026-07-01T11:30:00.000Z");
  });

  it("rejects impossible calendar dates inside a timestamp", () => {
    assert.throws(() => parseDateArg("2026-02-30T10:00:00Z", "from"), /not a valid calendar date/);
    assert.throws(() => parseDateArg("2026-07-01T25:00:00Z", "from"), /must be an ISO 8601 date/);
  });

  it("rejects a missing value with the field name", () => {
    assert.throws(() => parseDateArg(undefined, "to"), /to must be an ISO 8601 date/);
    assert.throws(() => parseDateArg("  ", "to"), /to must be an ISO 8601 date/);
  });
});

/** Minimal BowimiClient stand-in with a three-stop route. */
function createRouteClient() {
  const calls = [];
  const stops = [
    { sequence: 1, entityUuid: "a", complete: true, groupName: "Namur" },
    { sequence: 2, entityUuid: "b", complete: false, groupName: "Namur" },
    { sequence: 3, entityUuid: "c", complete: false, groupName: "Liège" },
  ];
  const entities = {
    a: { name: "A", lastContacted: "2026-07-31T16:30:00Z" },
    b: { name: "B", lastContacted: "2026-07-10T09:00:00Z" },
    c: { name: "C", lastContacted: null },
  };
  const client = {
    version: "v4.6.1",
    async getRoute() { calls.push("getRoute"); return stops; },
    async querySurveyResponses(body) { calls.push({ querySurveyResponses: body }); return { items: [] }; },
    async getActivity(filter) { calls.push({ getActivity: filter }); return { items: [] }; },
    async getEntities(uuids) {
      calls.push("getEntities");
      return Object.fromEntries(uuids.map((u) => [u, entities[u]]));
    },
  };
  return { client, calls };
}

describe("date arguments in route and visit tools", () => {
  let mcp;
  let mock;

  before(async () => {
    mock = createRouteClient();
    const auth = { apiBase: "https://test.invalid/_api", fetch: async () => { throw new Error("network disabled in tests"); } };
    const server = createServer({ client: mock.client, auth, version: "0.0.0-test" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    mcp = new Client({ name: "test", version: "0.0.0" });
    await Promise.all([server.connect(serverTransport), mcp.connect(clientTransport)]);
  });

  after(async () => {
    await mcp.close();
  });

  const call = async (name, args) => {
    mock.calls.length = 0;
    const res = await mcp.callTool({ name, arguments: args });
    return { res, text: res.content.map((c) => c.text).join("\n") };
  };

  it("get_visit_counts includes visits made on the custom end date", async () => {
    const { res, text } = await call("get_visit_counts", { period: "custom", from: "2026-07-01", to: "2026-07-31" });
    assert.ok(!res.isError, text);
    const data = JSON.parse(text);
    assert.strictEqual(data.visited, 2);
    assert.strictEqual(data.period, "2026-07-01 → 2026-07-31");
  });

  it("get_visit_counts requires from for a custom period", async () => {
    const { res, text } = await call("get_visit_counts", { period: "custom" });
    assert.strictEqual(res.isError, true);
    assert.match(text, /requires from/);
    assert.deepStrictEqual(mock.calls, [], "must fail before fetching the route");
  });

  it("get_visit_counts rejects an invalid date and an inverted window", async () => {
    const bad = await call("get_visit_counts", { period: "custom", from: "July 1st" });
    assert.strictEqual(bad.res.isError, true);
    assert.match(bad.text, /from must be an ISO 8601 date/);

    const inverted = await call("get_visit_counts", { period: "custom", from: "2026-08-01", to: "2026-07-01" });
    assert.strictEqual(inverted.res.isError, true);
    assert.match(inverted.text, /is after to/);
  });

  it("get_route filters on a valid notVisitedSince", async () => {
    const { res, text } = await call("get_route", { notVisitedSince: "2026-07-20" });
    assert.ok(!res.isError, text);
    const names = JSON.parse(text).stops.map((s) => s.name).sort();
    assert.deepStrictEqual(names, ["B", "C"]);
  });

  it("get_route rejects an invalid notVisitedSince instead of returning only never-visited stops", async () => {
    const { res, text } = await call("get_route", { notVisitedSince: "two weeks ago" });
    assert.strictEqual(res.isError, true);
    assert.match(text, /notVisitedSince must be an ISO 8601 date/);
    assert.deepStrictEqual(mock.calls, []);
  });

  it("get_introductions sends a full-day window built from date-only bounds", async () => {
    const { res, text } = await call("get_introductions", { from: "2026-07-01", to: "2026-07-31" });
    assert.ok(!res.isError, text);
    assert.deepStrictEqual(mock.calls, [{
      querySurveyResponses: {
        createdAfter: "2026-07-01T00:00:00.000Z",
        createdBefore: "2026-07-31T23:59:59.999Z",
        limit: 100,
        offset: 0,
      },
    }]);
  });

  it("get_introductions keeps explicit timestamps instead of appending a second time", async () => {
    const { res, text } = await call("get_introductions", { from: "2026-07-01T08:00:00+02:00", to: "2026-07-01T18:00:00Z" });
    assert.ok(!res.isError, text);
    const [{ querySurveyResponses: body }] = /** @type {any[]} */ (mock.calls);
    assert.strictEqual(body.createdAfter, "2026-07-01T06:00:00.000Z");
    assert.strictEqual(body.createdBefore, "2026-07-01T18:00:00.000Z");
  });

  it("get_introductions rejects invalid dates and an inverted window before calling the API", async () => {
    const bad = await call("get_introductions", { from: "07/01/2026", to: "2026-07-31" });
    assert.strictEqual(bad.res.isError, true);
    assert.match(bad.text, /from must be an ISO 8601 date/);
    assert.deepStrictEqual(mock.calls, []);

    const inverted = await call("get_introductions", { from: "2026-08-01", to: "2026-07-01" });
    assert.strictEqual(inverted.res.isError, true);
    assert.match(inverted.text, /is after to/);
    assert.deepStrictEqual(mock.calls, []);
  });

  it("get_route rejects completedOnly together with pendingOnly", async () => {
    const { res, text } = await call("get_route", { completedOnly: true, pendingOnly: true });
    assert.strictEqual(res.isError, true);
    assert.match(text, /mutually exclusive/);
  });

  it("get_activity rejects an invalid from before calling the API", async () => {
    const { res, text } = await call("get_activity", { from: "July 1st" });
    assert.strictEqual(res.isError, true);
    assert.match(text, /from must be an ISO 8601 date/);
    assert.deepStrictEqual(mock.calls, []);
  });

  it("get_activity rejects an inverted from/to window", async () => {
    const { res, text } = await call("get_activity", { from: "2026-08-01", to: "2026-07-01" });
    assert.strictEqual(res.isError, true);
    assert.match(text, /is after to/);
    assert.deepStrictEqual(mock.calls, []);
  });

  it("get_activity forwards a valid ISO from/to to the client", async () => {
    const { res, text } = await call("get_activity", { from: "2026-07-01", to: "2026-07-31" });
    assert.ok(!res.isError, text);
    assert.deepStrictEqual(mock.calls, [{
      getActivity: { _type: "all", from: "2026-07-01", to: "2026-07-31", limit: 50 },
    }]);
  });
});
