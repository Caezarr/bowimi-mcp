/**
 * Test: get_weekly_report handles empty or missing route/user payloads.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/server.js";

function createWeeklyClient({ stops = [], users = [] } = {}) {
  const calls = [];
  const client = {
    version: "v4.6.1",
    async getRoute() {
      calls.push("getRoute");
      return stops;
    },
    async getVisitSummary() {
      return { doneYesterday: 0, remainingToday: 0 };
    },
    async getTaskSummary() {
      return { available: 0, overdue: 0, today: 0 };
    },
    async getOrderSummary() {
      return { thisWeek: 0, thisMonth: 0 };
    },
    async listUsers() {
      calls.push("listUsers");
      return users;
    },
    async getEntities(uuids) {
      calls.push({ getEntities: uuids });
      return {};
    },
  };
  return { client, calls };
}

async function withServer(client, fn) {
  const auth = { apiBase: "https://test.invalid/_api", fetch: async () => { throw new Error("network disabled in tests"); } };
  const server = createServer({ client, auth, version: "0.0.0-test" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const mcp = new Client({ name: "test", version: "0.0.0" });
  await Promise.all([server.connect(serverTransport), mcp.connect(clientTransport)]);
  try {
    return await fn(mcp);
  } finally {
    await mcp.close();
  }
}

describe("get_weekly_report empty payloads", () => {
  it("returns zeroed visit stats when the route is empty instead of NaN percentages", async () => {
    const mock = createWeeklyClient({ stops: [] });
    await withServer(mock.client, async (mcp) => {
      const res = await mcp.callTool({ name: "get_weekly_report", arguments: {} });
      const text = res.content.map((c) => c.text).join("\n");
      assert.ok(!res.isError, text);
      const data = JSON.parse(text);
      assert.strictEqual(data.visits.total_route_stops, 0);
      assert.strictEqual(data.visits.visited_this_week, 0);
      assert.strictEqual(data.visits.visit_rate_pct, 0);
      assert.strictEqual(data.cold_stops.count, 0);
      assert.strictEqual(data.cold_stops.pct_of_route, 0);
    });
  });

  it("does not throw when getRoute returns null", async () => {
    const mock = createWeeklyClient({ stops: null });
    await withServer(mock.client, async (mcp) => {
      const res = await mcp.callTool({ name: "get_weekly_report", arguments: {} });
      const text = res.content.map((c) => c.text).join("\n");
      assert.ok(!res.isError, text);
      const data = JSON.parse(text);
      assert.strictEqual(data.visits.total_route_stops, 0);
      assert.strictEqual(data.visits.visit_rate_pct, 0);
    });
  });

  it("does not throw when listUsers returns a paginated {items} envelope", async () => {
    const mock = createWeeklyClient({
      stops: [],
      users: { items: [{ userUuid: "u1", name: "Alice" }], total: 1 },
    });
    await withServer(mock.client, async (mcp) => {
      const res = await mcp.callTool({ name: "get_weekly_report", arguments: {} });
      const text = res.content.map((c) => c.text).join("\n");
      assert.ok(!res.isError, text);
      const data = JSON.parse(text);
      assert.ok(Array.isArray(data.tasks.per_rep));
      assert.strictEqual(data.tasks.per_rep[0].name, "Alice");
    });
  });
});
