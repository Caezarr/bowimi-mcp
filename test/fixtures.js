/**
 * Test fixtures: mock responses and expected request shapes.
 */

export const fixtures = {
  query: {
    locations: {
      requestBody: { entityUuids: ["abc-123", "def-456"] },
      responseData: {
        Data: {
          "abc-123": { name: "Location A", address: "123 Main St" },
          "def-456": { name: "Location B", address: "456 Oak Ave" }
        }
      }
    },
    users: {
      requestBody: { limit: 50, offset: 0 },
      responseData: {
        Data: [
          { userUuid: "u1", name: "Alice" },
          { userUuid: "u2", name: "Bob" }
        ]
      }
    }
  },

  list: {
    products: {
      requestBody: {},
      responseData: {
        Data: [
          { productUuid: "p1", name: "Product 1", sku: "SKU1" },
          { productUuid: "p2", name: "Product 2", sku: "SKU2" }
        ]
      }
    }
  },

  /**
   * Composite fixture for get_route_stops_with_tasks.
   * pendingCount / overdueCount are the names the tool currently assumes;
   * nothing else in the repo documents the real entity/task-status shape,
   * so one stop uses an unknown object to pin the keep-on-unknown behavior.
   */
  route: {
    stopsWithTasks: {
      stops: [
        { sequence: 1, entityUuid: "stop-pending", complete: false, groupName: "Namur" },
        { sequence: 2, entityUuid: "stop-completed", complete: true, groupName: "Namur" },
        { sequence: 3, entityUuid: "stop-unknown", complete: false, groupName: "Liège" },
      ],
      entities: {
        "stop-pending": { name: "Café pending", address: "1 Rue A", lastContacted: "2026-07-10T09:00:00Z" },
        "stop-completed": { name: "Café done", address: "2 Rue B", lastContacted: "2026-07-31T16:30:00Z" },
        "stop-unknown": { name: "Café unknown", address: "3 Rue C", lastContacted: null },
      },
      taskStatus: {
        "stop-pending": { pendingCount: 2, overdueCount: 1 },
        "stop-completed": { pendingCount: 0, overdueCount: 0 },
        "stop-unknown": { status: "open", taskUuids: ["t-1"] },
      },
    },
  },

  error: {
    unauthorized: {
      ErrorType: "Unauthorized",
      Message: "Invalid API key",
      Details: { code: 401 }
    },
    validation: {
      ErrorType: "ValidationError",
      Message: "entityUuids is required",
      Details: { field: "entityUuids" }
    },
    serverError: {
      ErrorType: "InternalServerError",
      Message: "Database connection failed",
      Details: {}
    }
  }
};
