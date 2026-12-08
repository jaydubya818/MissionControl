import "./support/domainFunctions.fixture";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { summary } from "../portfolio";
import { handler, memoryDb, operatorCtx, type Row } from "./helpers/memoryDb.fixture";

/**
 * portfolio:summary against the indexed in-memory database (same harness as portfolioIsolation.test.ts):
 * tenant-scoped, per-Project authorization, budget isolation. Closes ws-GH lead L3 for this report.
 */
const A = "tenant-a";
const B = "tenant-b";
function seed(): Record<string, Row[]> {
  return {
    tenants: [{ _id: A, name: "A", slug: "a", active: true }, { _id: B, name: "B", slug: "b", active: true }],
    projects: [
      { _id: "project-a1", tenantId: A, name: "A1", slug: "a1", policyDefaults: { budgetDefaults: { projectBudgetCapUsd: 10 } } },
      { _id: "project-a2", tenantId: A, name: "A2", slug: "a2" },
      { _id: "project-b", tenantId: B, name: "B", slug: "b" },
    ],
    operators: [
      { _id: "op-owner-a", tenantId: A, authId: "auth-owner-a", email: "a@example.invalid", name: "Owner A", active: true },
      { _id: "op-dev-a1", tenantId: A, authId: "auth-dev-a1", email: "d@example.invalid", name: "Dev A1", active: true },
      { _id: "op-owner-b", tenantId: B, authId: "auth-owner-b", email: "b@example.invalid", name: "Owner B", active: true },
    ],
    roles: [
      { _id: "role-owner-a", tenantId: A, name: "Owner", permissions: ["settings.manage"] },
      { _id: "role-dev-a", tenantId: A, name: "Developer", permissions: ["workorders.write"] },
      { _id: "role-owner-b", tenantId: B, name: "Owner", permissions: ["settings.manage"] },
    ],
    roleAssignments: [
      { _id: "ra-owner-a", operatorId: "op-owner-a", roleId: "role-owner-a", scope: { type: "tenant", id: A } },
      { _id: "ra-dev-a1", operatorId: "op-dev-a1", roleId: "role-dev-a", scope: { type: "project", id: "project-a1" } },
      { _id: "ra-owner-b", operatorId: "op-owner-b", roleId: "role-owner-b", scope: { type: "tenant", id: B } },
    ],
    teamMemberships: [], orgMembers: [], featureFlags: [],
    missions: [
      { _id: "m-a1", tenantId: A, projectId: "project-a1", title: "A1 mission", state: "IN_PROGRESS", budgetUsd: 6, spentUsd: 2 },
      { _id: "m-a1-done", tenantId: A, projectId: "project-a1", title: "A1 done", state: "DONE", budgetUsd: 5, spentUsd: 5 },
      { _id: "m-a2", tenantId: A, projectId: "project-a2", title: "A2 mission", state: "AWAITING_PLAN_APPROVAL", budgetUsd: 100, spentUsd: 0, requiredHumanAction: "Approve plan" },
      { _id: "m-b", tenantId: B, projectId: "project-b", title: "B mission", state: "IN_PROGRESS", budgetUsd: 999, spentUsd: 999 },
    ],
    costEvents: [
      { _id: "c1", projectId: "project-a1", costCents: 250 },
      { _id: "c2", projectId: "project-b", costCents: 99999 },
    ],
  };
}

beforeEach(() => vi.stubEnv("MC_ALLOW_ANONYMOUS_COMPANY_CONTEXT", "0"));
afterEach(() => vi.unstubAllEnvs());

describe("portfolio:summary", () => {
  it("reports each Project for the tenant owner with isolated budgets and the optional Project cap", async () => {
    const { db } = memoryDb(seed());
    const r = await handler(summary)(operatorCtx(db, "auth-owner-a"), { tenantId: A });
    expect(r.projects.map((p: any) => p.projectId)).toEqual(["project-a1", "project-a2"]);
    const [a1, a2] = r.projects;
    expect(a1).toMatchObject({ committedBudgetUsd: 6, spentUsd: 7, observedCostUsd: 2.5, budgetCapUsd: 10, capHeadroomUsd: -1 });
    expect(a1.flags).toContain("PROJECT_CAP_EXCEEDED");
    expect(a2).toMatchObject({ committedBudgetUsd: 100, spentUsd: 0 }); // A1's activity never reaches A2
    expect(a2.needsHuman).toEqual([{ missionId: "m-a2", title: "A2 mission", state: "AWAITING_PLAN_APPROVAL", action: "Approve plan" }]);
    expect(r.totals.spentUsd).toBe(7);
    expect(JSON.stringify(r)).not.toContain("project-b");
  });

  it("omits Projects the caller cannot access instead of counting them", async () => {
    const { db } = memoryDb(seed());
    const r = await handler(summary)(operatorCtx(db, "auth-dev-a1"), { tenantId: A });
    expect(r.projects.map((p: any) => p.projectId)).toEqual(["project-a1"]);
    expect(r.totals.committedBudgetUsd).toBe(6);
  });

  it("refuses another tenant's owner and unauthenticated callers", async () => {
    const { db } = memoryDb(seed());
    await expect(handler(summary)(operatorCtx(db, "auth-owner-b"), { tenantId: A })).rejects.toThrow();
    await expect(handler(summary)(operatorCtx(db, null), { tenantId: A })).rejects.toThrow();
  });
});
