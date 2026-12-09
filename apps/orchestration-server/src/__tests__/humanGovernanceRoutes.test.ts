import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

// The orchestration server holds a service identity, never a human operator session. Human-only governance
// mutations (revision approval, reopen, supersede) must therefore not be reachable through it: a caller-supplied
// `approvedBy` / `actorId` string cannot establish approval authority.
const convexCalls = vi.hoisted(() => ({
  mutations: [] as Array<{ name: unknown; args: unknown }>,
  queries: [] as Array<{ name: unknown; args: unknown }>,
}));

vi.mock("convex/browser", () => ({
  ConvexHttpClient: class {
    setAuth() {}
    setAdminAuth() {}
    async mutation(name: unknown, args: unknown) {
      convexCalls.mutations.push({ name, args });
      return { ok: true };
    }
    async query(name: unknown, args: unknown) {
      convexCalls.queries.push({ name, args });
      return {};
    }
    async action() {
      return {};
    }
  },
}));

vi.hoisted(() => {
  process.env.CONVEX_URL = "https://governance-route-test.convex.cloud";
  process.env.ORCHESTRATION_API_TOKEN = "governance-route-test-token-0123456789";
  delete process.env.NODE_ENV;
});

let app: { request: (path: string, init?: RequestInit) => Promise<Response> | Response };

const authHeaders = {
  Authorization: "Bearer governance-route-test-token-0123456789",
  "Content-Type": "application/json",
};

async function post(path: string, body: unknown, headers: Record<string, string> = authHeaders) {
  return await app.request(path, { method: "POST", headers, body: JSON.stringify(body) });
}

beforeAll(async () => {
  ({ app } = await import("../index.js"));
});

afterEach(() => {
  convexCalls.mutations.length = 0;
  convexCalls.queries.length = 0;
});

describe("human-only governance mutations are not reachable through the orchestration server", () => {
  it("does not expose revision approval and never calls Convex with a caller-supplied approver", async () => {
    const response = await post("/workorder-revisions/rev_1/approve", { approvedBy: "jay@example.com" });
    expect([403, 404]).toContain(response.status);
    expect(convexCalls.mutations).toEqual([]);
  });

  it("does not expose revision approval to unauthenticated callers either", async () => {
    const response = await post("/workorder-revisions/rev_1/approve", { approvedBy: "jay" }, { "Content-Type": "application/json" });
    expect([401, 403, 404]).toContain(response.status);
    expect(convexCalls.mutations).toEqual([]);
  });

  it("does not expose WorkOrder reopen with a caller-supplied approvedBy", async () => {
    const response = await post("/workorders/wo_1/reopen", {
      reason: "defect",
      reopenScope: "full-workorder",
      requestedBy: "someone",
      approvedBy: "jay@example.com",
    });
    expect([403, 404]).toContain(response.status);
    expect(convexCalls.mutations).toEqual([]);
  });

  it("does not expose WorkOrder supersede with a caller-supplied HUMAN actor", async () => {
    const response = await post("/workorders/wo_1/supersede", {
      replacementWorkOrderId: "wo_2",
      reason: "replace",
      actorType: "HUMAN",
      actorId: "jay@example.com",
    });
    expect([403, 404]).toContain(response.status);
    expect(convexCalls.mutations).toEqual([]);
  });

  it("keeps the human-only mutations out of the orchestration Convex call map", async () => {
    const { ConvexMutations } = await import("../convexCalls.js");
    const names = Object.keys(ConvexMutations.workOrders);
    expect(names).not.toContain("approveWorkOrderRevision");
    expect(names).not.toContain("reopenWorkOrder");
    expect(names).not.toContain("supersedeWorkOrder");
  });
});
