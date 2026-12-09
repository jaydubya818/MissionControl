
import { describe, expect, it } from "vitest";
import { requestWorkOrderRevisionHandler } from "../workOrders";

const ctx: any = { db: { get: async () => ({ _id: "wo-2", projectId: "p", state: "READY" }) } };
const base = { workOrderId: "wo-2" as any, idempotencyKey: "k", changeSummary: "s", reason: "r" };

describe("service-filed WorkOrder revisions", () => {
  it("lets a service request only the verification contract, its change budget and metadata", async () => {
    for (const patch of [{ riskLevel: "LOW" }, { acceptanceCriteria: [] }, { title: "x" }, { requirements: [] }]) {
      await expect(requestWorkOrderRevisionHandler(ctx, { ...base, patch }, "service:orchestration-server"))
        .rejects.toThrow(/may only request revisions of verificationContract, changeBudget, metadata/);
    }
  });
});

describe("revision pre-approval specification gate", () => {
  const emptyQuery = () => {
    const rows: any = {
      first: async () => null,
      unique: async () => null,
      collect: async () => [],
      take: async () => [],
      order: () => rows,
    };
    return { withIndex: () => rows };
  };
  const workOrder = {
    _id: "wo-2", projectId: "p", state: "READY", title: "Validate", desiredOutcome: "Verify", priority: 3, riskLevel: "MEDIUM",
    acceptanceCriteria: [{ id: "ASSERT-001", title: "t", requirementIds: [] }], requirements: [],
  };
  const filingCtx: any = { db: { get: async () => workOrder, query: emptyQuery } };
  const enforcedWithoutBudget = {
    schemaVersion: 2,
    enforcementMode: "ENFORCED",
    checks: [{
      id: "mission:independent-verification", name: "Independent verification", category: "UNIT_TEST", verifierId: "factory-command/v1",
      mandatory: true, acceptanceCriterionIds: ["ASSERT-001"], evidenceCategory: "TEST_RESULT",
      command: { executable: "npm", args: ["test"], commandClass: "TEST", timeoutMs: 120_000 },
    }],
    requiredRisks: [],
    requireHumanReview: false,
    independence: { required: true, minimumBoundary: "SEPARATE_ATTEMPT" },
  };

  it("refuses at filing time a service revision that freezes an enforced contract without a change budget (the WO-002 r2 defect)", async () => {
    await expect(requestWorkOrderRevisionHandler(
      filingCtx,
      { ...base, patch: { verificationContract: enforcedWithoutBudget } },
      "service:orchestration-server",
    )).rejects.toThrow(/cannot be filed for approval.*requires a change budget/);
  });

  it("refuses a verification contract whose check maps an unknown acceptance criterion", async () => {
    const dangling = { ...enforcedWithoutBudget, checks: [{ ...enforcedWithoutBudget.checks[0], acceptanceCriterionIds: ["ASSERT-404"] }] };
    await expect(requestWorkOrderRevisionHandler(
      filingCtx,
      { ...base, patch: { verificationContract: dangling, changeBudget: { maxFilesChanged: 1, maxLinesChanged: 1, allowedPaths: [], deniedPaths: [], allowedCommandClasses: ["TEST"], prohibitedCommandClasses: [] } } },
      "service:orchestration-server",
    )).rejects.toThrow(/unknown criterion ASSERT-404/);
  });
});
