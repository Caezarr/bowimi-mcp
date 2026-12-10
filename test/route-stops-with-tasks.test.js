/**
 * Test: get_route_stops_with_tasks includeCompleted filtering.
 *
 * The real entity/task-status response shape is not documented in this repo.
 * The tool assumes pendingCount / overdueCount; unknown shapes must stay visible.
 */

import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/server.js";
import { fixtures } from "./fixtures.js";

/** BowimiClient stand-in using the mixed task-status fixture. */
function createRouteTasksClient() {
  const fx = fixtures.route.stopsWithTasks;
  const calls = [];
  const client = {
    version: "v4.6.1",
    async getRoute() {
      calls.push("getRoute");
      return fx.stops;
    },
    async getEntityTaskStatuses(uuids) {
      calls.push({ getEntityTaskStatuses: uuids });
      return Object.fromEntries(uuids.map((u) => [u, fx.taskStatus[u]]));
    },
    async getEntities(uuids) {
      calls.push("getEntities");
      return Object.fromEntries(uuids.map((u) => [u, fx.entities[u]]));
    },
  };
  return { client, calls };
}

describe("get_route_stops_with_tasks", () => {
  let mcp;
  let mock;

  before(async () => {
    mock = createRouteTasksClient();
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

  it("omits stops whose pendingCount and overdueCount are both 0, but keeps pending and unknown shapes", async () => {
    const { res, text } = await call("get_route_stops_with_tasks", {});
    assert.ok(!res.isError, text);
    const data = JSON.parse(text);
    const uuids = data.stops.map((s) => s.entityUuid);
    assert.deepStrictEqual(uuids, ["stop-pending", "stop-unknown"]);
    assert.strictEqual(data.count, 2);
    assert.deepStrictEqual(data.stops[0].taskStatus, { pendingCount: 2, overdueCount: 1 });
    assert.deepStrictEqual(data.stops[1].taskStatus, { status: "open", taskUuids: ["t-1"] });
  });

  it("returns every stop with a task-status entry when includeCompleted is true", async () => {
    const { res, text } = await call("get_route_stops_with_tasks", { includeCompleted: true });
    assert.ok(!res.isError, text);
    const data = JSON.parse(text);
    const uuids = data.stops.map((s) => s.entityUuid);
    assert.deepStrictEqual(uuids, ["stop-pending", "stop-completed", "stop-unknown"]);
    assert.strictEqual(data.count, 3);
  });
});
