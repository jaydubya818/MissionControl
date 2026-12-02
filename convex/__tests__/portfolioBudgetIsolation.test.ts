import "./support/domainFunctions.fixture";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reservationFixture } from "./helpers/inference.fixture";

// Operator authorization across projects is covered with the real resolver in
// portfolioIsolation.test.ts. Here the permission adapter is fixed so that only
// the reservation scope and money-ceiling logic is under test.
vi.mock("../lib/companyAccess", async (importOriginal) => ({
  ...await importOriginal<typeof import("../lib/companyAccess")>(),
  requireWorkspacePermission: vi.fn(async (_ctx: unknown, projectId: string) => ({ actorId: "operator", project: { _id: projectId, tenantId: "tenant" } })),
}));

type Fixture = ReturnType<typeof reservationFixture>;

/** Adds a second project with its own WorkOrder, Attempt, profile, price book and routes. */
function addProjectB(f: Fixture) {
  const clone = (id: string, extra: Record<string, unknown> = {}) => {
    f.records.set(`${id}-b`, { ...structuredClone(f.records.get(id)!), _id: `${id}-b`, projectId: "project-b", ...extra });
  };
  clone("order");
  clone("task");
  clone("attempt", { parentTaskId: "task-b", workOrderId: "order-b", executionProfileId: "profile-b" });
  clone("profile");
  clone("price-book");
  const routes = f.tableRows("modelCatalog").filter((row) => row.projectId === "project");
  f.tableRows("modelCatalog").push(...routes.map((row, index) => ({ ...row, _id: `route-b-${index}`, projectId: "project-b" })));
  return {
    projectId: "project-b", workOrderId: "order-b", taskId: "task-b", workflowRunId: "attempt-b",
    executionProfileId: "profile-b", priceBookId: "price-book-b",
  };
}

describe("budget isolation between projects", () => {
  beforeEach(() => vi.stubEnv("MC_GOVERNED_INFERENCE_GATEWAY_ENABLED", "1"));
  afterEach(() => vi.unstubAllEnvs());

  it("does not draw down project B's WorkOrder ceiling when project A exhausts its own", async () => {
    const f = reservationFixture();
    const scopeB = addProjectB(f);
    await expect(f.reserve({ maxCostMicrousd: 100 })).resolves.toMatchObject({ created: true });
    await expect(f.reserve({ logicalRequestKey: "a-2", registrationIdempotencyKey: "a-reg-2" }))
      .rejects.toThrow("Aggregate inference reservations exceed the approved WorkOrder cost ceiling.");
    await expect(f.reserve({ ...scopeB, maxCostMicrousd: 100 })).resolves.toMatchObject({ created: true });
    expect(f.rows.map((row) => [row.projectId, row.workOrderId, row.maxCostMicrousd])).toEqual([
      ["project", "order", 100],
      ["project-b", "order-b", 100],
    ]);
  });

  it("refuses to reserve under project B against project A's WorkOrder and Attempt", async () => {
    const f = reservationFixture();
    const scopeB = addProjectB(f);
    await expect(f.reserve({ ...scopeB, workOrderId: "order", taskId: "task", workflowRunId: "attempt" }))
      .rejects.toThrow("Reservation Attempt scope is unavailable, substituted, or inactive.");
    expect(f.rows).toHaveLength(0);
  });

  it.each([
    ["price book", { priceBookId: "price-book-b" }, "Reservation requires the active workspace price book."],
    ["Execution Profile", { executionProfileId: "profile-b" }, "Reservation Execution Profile is not exact and current."],
  ])("refuses to spend project A's allocation through project B's %s", async (_label, override, message) => {
    const f = reservationFixture();
    addProjectB(f);
    await expect(f.reserve(override)).rejects.toThrow(message);
    expect(f.rows).toHaveLength(0);
  });

  it("fails closed when an allocation on A's WorkOrder is attributed to another project", async () => {
    const f = reservationFixture();
    addProjectB(f);
    f.rows.push({ _id: "mislabelled", projectId: "project-b", workOrderId: "order", maxCostMicrousd: 10,
      immutableSnapshot: { maxCostMicrousd: 10 } });
    await expect(f.reserve({ maxCostMicrousd: 10 }))
      .rejects.toThrow("Existing WorkOrder inference allocation is invalid");
  });
});
