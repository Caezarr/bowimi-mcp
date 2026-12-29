/**
 * Test: get_introductions pagination and entity-name lookup.
 */

import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/server.js";

function makeResponse(i) {
  return {
    createdAt: `2026-07-01T10:00:00.${String(i).padStart(3, "0")}Z`,
    entityUuid: `loc-${i}`,
    responseUuid: `resp-${i}`,
    surveyUuid: "survey-1",
    userUuid: "user-1",
    verified: true,
  };
}

function createIntroductionsClient({ pages, entities } = {}) {
  const calls = [];
  const pageList = pages ?? [
    { items: [makeResponse(0)], next: null, total: 1 },
  ];
  const client = {
    version: "v4.6.1",
    async querySurveyResponses(body) {
      calls.push({ querySurveyResponses: body });
      const index = Math.floor((body?.offset ?? 0) / (body?.limit ?? 100));
      if (index >= 20) {
        throw new Error(`too many pagination calls: ${calls.length}`);
      }
      return pageList[index] ?? { items: [], next: null, total: 0 };
    },
    async listUsers() {
      return [{ userUuid: "user-1", name: "Alice" }];
    },
    async getSurvey() {
      return { questions: [{ questionUuid: "q-intro", text: "Products introduced today?" }] };
    },
    async getSurveyResponseAnswers() {
      return { items: [{ questionUuid: "q-intro", value: "SKU-1" }], total: 1 };
    },
    async getEntities(uuids) {
      calls.push({ getEntities: uuids });
      if (entities) return entities;
      return Object.fromEntries((uuids ?? []).map((id) => [id, { name: `Name ${id}` }]));
    },
  };
  return { client, calls };
}

describe("get_introductions pagination", () => {
  it("fetches the next page with offset and keeps the original date filters", async () => {
    const page1Items = Array.from({ length: 100 }, (_, i) => makeResponse(i));
    const page2Items = Array.from({ length: 20 }, (_, i) => makeResponse(100 + i));
    const mock = createIntroductionsClient({
      pages: [
        // `next` is a URL, which querySurveyResponses cannot consume as a QUERY body.
        { items: page1Items, next: "https://acme.bowimi.com/_api/v4.6.1/survey-responses?offset=100", total: 120 },
        { items: page2Items, next: null, total: 120 },
      ],
    });

    const auth = { apiBase: "https://test.invalid/_api", fetch: async () => { throw new Error("network disabled in tests"); } };
    const server = createServer({ client: mock.client, auth, version: "0.0.0-test" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const mcp = new Client({ name: "test", version: "0.0.0" });
    await Promise.all([server.connect(serverTransport), mcp.connect(clientTransport)]);

    const res = await mcp.callTool({
      name: "get_introductions",
      arguments: { from: "2026-07-01", to: "2026-07-31" },
    });
    const text = res.content.map((c) => c.text).join("\n");
    assert.ok(!res.isError, text);

    const queryCalls = mock.calls.filter((c) => c.querySurveyResponses);
    assert.strictEqual(queryCalls.length, 2, `expected two QUERY pages, got ${queryCalls.length}`);

    const first = queryCalls[0].querySurveyResponses;
    const second = queryCalls[1].querySurveyResponses;
    assert.strictEqual(first.createdAfter, "2026-07-01T00:00:00.000Z");
    assert.strictEqual(first.createdBefore, "2026-07-31T23:59:59.999Z");
    assert.strictEqual(first.limit, 100);
    assert.strictEqual(first.offset, 0);

    assert.strictEqual(typeof second, "object", "next page must be a QUERY body, not page.next");
    assert.notStrictEqual(typeof second, "string");
    assert.strictEqual(second.createdAfter, first.createdAfter, "date filter must be kept on page 2");
    assert.strictEqual(second.createdBefore, first.createdBefore, "date filter must be kept on page 2");
    assert.strictEqual(second.limit, 100);
    assert.strictEqual(second.offset, 100);

    const data = JSON.parse(text);
    assert.strictEqual(data.summary.responses_analyzed, 120);

    await mcp.close();
  });

  it("stops after a short page even when next stays set", async () => {
    const mock = createIntroductionsClient({
      pages: [
        { items: [], next: { offset: 100, limit: 100 }, total: 0 },
      ],
    });
    // Always-truthy next with empty items used to loop until the mock threw.
    mock.client.querySurveyResponses = async (body) => {
      mock.calls.push({ querySurveyResponses: body });
      if (mock.calls.filter((c) => c.querySurveyResponses).length > 5) {
        throw new Error(`too many pagination calls: ${mock.calls.length}`);
      }
      return { items: [], next: { offset: (body?.offset ?? 0) + 100, limit: 100 }, total: 0 };
    };

    const auth = { apiBase: "https://test.invalid/_api", fetch: async () => { throw new Error("network disabled in tests"); } };
    const server = createServer({ client: mock.client, auth, version: "0.0.0-test" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const mcp = new Client({ name: "test", version: "0.0.0" });
    await Promise.all([server.connect(serverTransport), mcp.connect(clientTransport)]);

    const res = await mcp.callTool({
      name: "get_introductions",
      arguments: { from: "2026-07-01", to: "2026-07-31" },
    });
    const text = res.content.map((c) => c.text).join("\n");
    assert.ok(!res.isError, text);
    assert.doesNotMatch(text, /too many pagination calls/);

    const queryCalls = mock.calls.filter((c) => c.querySurveyResponses);
    assert.strictEqual(queryCalls.length, 1, "empty first page must not paginate");

    await mcp.close();
  });
});

describe("get_introductions location names", () => {
  it("resolves locationName from the UUID-keyed map that getEntities returns", async () => {
    const mock = createIntroductionsClient({
      pages: [
        {
          items: [{
            createdAt: "2026-07-15T12:00:00.000Z",
            entityUuid: "loc-cafe",
            responseUuid: "resp-1",
            surveyUuid: "survey-1",
            userUuid: "user-1",
            verified: true,
          }],
          next: null,
          total: 1,
        },
      ],
      // Same shape as fixtures.query.locations / get_route enrichment.
      entities: {
        "loc-cafe": { name: "Café Central", address: "1 Rue A" },
      },
    });

    const auth = { apiBase: "https://test.invalid/_api", fetch: async () => { throw new Error("network disabled in tests"); } };
    const server = createServer({ client: mock.client, auth, version: "0.0.0-test" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const mcp = new Client({ name: "test", version: "0.0.0" });
    await Promise.all([server.connect(serverTransport), mcp.connect(clientTransport)]);

    const res = await mcp.callTool({
      name: "get_introductions",
      arguments: { from: "2026-07-01", to: "2026-07-31" },
    });
    const text = res.content.map((c) => c.text).join("\n");
    assert.ok(!res.isError, text);
    const data = JSON.parse(text);
    assert.strictEqual(data.by_location[0].locationName, "Café Central");
    assert.strictEqual(data.details[0].locationName, "Café Central");
    assert.notStrictEqual(data.details[0].locationName, "loc-cafe");

    await mcp.close();
  });
});

