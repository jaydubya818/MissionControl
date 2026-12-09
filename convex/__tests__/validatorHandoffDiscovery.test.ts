import { describe, expect, it } from "vitest";
import { discoverValidatorHandoffs, selectAcceptedCandidateAttempt } from "../lib/validatorHandoff";

type Row = Record<string, any>;
const SHA = "b".repeat(40);

function fixture(over: {
  predecessorState?: string; validatorContract?: boolean; changeBudget?: boolean; handoffOutcome?: string;
  verificationRun?: boolean; missionBudget?: [number, number]; planStatus?: string; missionState?: string;
  factory?: boolean; validatorState?: string; approvalStatus?: string; extraWorkerDependency?: boolean;
} = {}) {
  const tables: Record<string, Row[]> = {
    missions: [{ _id: "mission-1", tenantId: "t", projectId: "p", state: over.missionState ?? "AWAITING_VALIDATION",
      executionPolicy: "SERIAL_MUTATIONS", currentPlanId: "plan-1", correctiveIterations: 0, maxCorrectiveIterations: 2,
      budgetUsd: over.missionBudget?.[0] ?? 10, spentUsd: over.missionBudget?.[1] ?? 1 }],
    missionPlans: [{ _id: "plan-1", status: over.planStatus ?? "APPROVED" }],
    workOrders: [
      { _id: "wo-1", tenantId: "t", projectId: "p", repositoryId: "repo-1", missionId: "mission-1", missionRole: "WORKER",
        state: over.predecessorState ?? "DONE", acceptedRevisionNumber: 5, currentRevisionNumber: 5 },
      { _id: "wo-2", tenantId: "t", projectId: "p", repositoryId: "repo-1", missionId: "mission-1", missionRole: "VALIDATOR",
        state: over.validatorState ?? "READY", releasedAt: 1, currentRevisionNumber: 2, approvalStatus: over.approvalStatus ?? "APPROVED",
        dependencies: over.extraWorkerDependency ? ["wo-1", "wo-3"] : ["wo-1"],
        ...(over.validatorContract === false ? {} : { verificationContract: { schemaVersion: 2, enforcementMode: "ENFORCED" }, verificationContractDigest: "sha256:v" }),
        ...(over.changeBudget === false ? {} : { changeBudget: { maxFiles: 0 } }) },
      { _id: "wo-3", tenantId: "t", projectId: "p", repositoryId: "repo-1", missionId: "mission-1", missionRole: "WORKER",
        state: "DONE", acceptedRevisionNumber: 1, currentRevisionNumber: 1 },
      // Another repository's and a non-validator READY WorkOrder must never be considered.
      { _id: "wo-other", tenantId: "t", projectId: "p", repositoryId: "repo-2", missionId: "mission-1", missionRole: "VALIDATOR", state: "READY" },
      { _id: "wo-worker-ready", tenantId: "t", projectId: "p", repositoryId: "repo-1", missionId: "mission-1", missionRole: "WORKER", state: "READY" },
    ],
    missionHandoffs: [
      { _id: "h-1", missionId: "mission-1", workOrderId: "wo-1", outcome: over.handoffOutcome ?? "COMPLETE", incompleteAssertionIds: [], unknownAssertionIds: [] },
      { _id: "h-3", missionId: "mission-1", workOrderId: "wo-3", outcome: "COMPLETE", incompleteAssertionIds: [], unknownAssertionIds: [] },
    ],
    workflowRuns: [
      { _id: "source-1", workOrderId: "wo-1", attemptPurpose: "IMPLEMENTATION", status: "COMPLETED", workOrderRevisionNumber: 5,
        headSha: SHA, candidateReadyAt: 100, startedAt: 10, verificationSubject: { kind: "GIT_CANDIDATE", version: 2 } },
      { _id: "source-3", workOrderId: "wo-3", attemptPurpose: "IMPLEMENTATION", status: "COMPLETED", workOrderRevisionNumber: 1,
        headSha: "c".repeat(40), candidateReadyAt: 100, startedAt: 10, verificationSubject: { kind: "GIT_CANDIDATE", version: 2 } },
      ...(over.verificationRun ? [{ _id: "verify-1", workOrderId: "wo-2", attemptPurpose: "VERIFICATION", status: "FAILED" }] : []),
    ],
    factoryDefinitions: over.factory === false ? [] : [
      { _id: "def-impl", repositoryId: "repo-1", status: "ACTIVE", purpose: "IMPLEMENTATION", activeVersionId: "ver-impl" },
      { _id: "def-ver", repositoryId: "repo-1", status: "ACTIVE", purpose: "VERIFICATION", activeVersionId: "ver-1" },
    ],
    factoryDefinitionVersions: [{ _id: "ver-impl" }, { _id: "ver-1" }],
  };
  const writes: string[] = [];
  const find = (id: string) => Object.values(tables).flat().find((row) => row._id === id);
  const db = {
    get: async (id: string) => structuredClone(find(id) ?? null),
    insert: async () => { writes.push("insert"); },
    patch: async () => { writes.push("patch"); },
    delete: async () => { writes.push("delete"); },
    query: (table: string) => {
      let rows = [...(tables[table] ?? [])];
      const query: any = {
        withIndex: (_name: string, select: (q: any) => unknown) => {
          const predicates: Array<[string, unknown]> = [];
          const index: any = { eq: (field: string, value: unknown) => { predicates.push([field, value]); return index; } };
          select(index);
          rows = rows.filter((row) => predicates.every(([field, value]) => row[field] === value));
          return query;
        },
        collect: async () => structuredClone(rows),
        first: async () => structuredClone(rows[0] ?? null),
        take: async (n: number) => structuredClone(rows.slice(0, n)),
        order: (direction: "asc" | "desc") => { if (direction === "desc") rows.reverse(); return query; },
      };
      return query;
    },
  };
  return { db, writes };
}

const scope = { projectId: "p", repositoryId: "repo-1" };

describe("validator handoff discovery", () => {
  it("returns an eligible validator bound to the exact accepted candidate, mutating nothing", async () => {
    const f = fixture();
    const result = await discoverValidatorHandoffs(f.db, scope);
    expect(result.eligible).toEqual([{
      workOrderId: "wo-2", missionId: "mission-1", predecessorWorkOrderId: "wo-1", expectedCandidateSha: SHA,
      candidateAttemptId: "source-1", validatorRevisionNumber: 2, verificationContractDigest: "sha256:v",
      factoryDefinitionVersionId: "ver-1",
    }]);
    expect(result.factoryDefinitionVersionId).toBe("ver-1");
    expect(f.writes).toEqual([]);
  });

  it("ignores other repositories and non-validators", async () => {
    const result = await discoverValidatorHandoffs(fixture().db, scope);
    expect(result.scanned).toBe(1);
  });

  it.each([
    ["the predecessor is not DONE (human acceptance outstanding)", { predecessorState: "AWAITING_VERIFICATION" }, "predecessor-not-done"],
    ["the predecessor is only AWAITING_APPROVAL", { predecessorState: "AWAITING_APPROVAL" }, "predecessor-not-done"],
    ["the validator has no frozen verification contract", { validatorContract: false }, "no-frozen-verification-contract-or-change-budget"],
    ["the validator has no changeBudget", { changeBudget: false }, "no-frozen-verification-contract-or-change-budget"],
    ["a verification run already exists", { verificationRun: true }, "verification-run-exists"],
    ["the predecessor handoff is not COMPLETE", { handoffOutcome: "INCOMPLETE" }, "predecessor-handoff-incomplete"],
    ["the Mission budget is exhausted", { missionBudget: [5, 5] as [number, number] }, "mission-budget-exhausted"],
    ["the Mission plan is not approved", { planStatus: "DRAFT" }, "plan-not-approved"],
    ["the Mission state does not admit validators", { missionState: "BLOCKED" }, "mission-not-dispatchable:BLOCKED"],
    ["the validator approval is not granted", { approvalStatus: "PENDING" }, "validator-approval-not-granted"],
    ["more than one worker predecessor exists", { extraWorkerDependency: true }, "ambiguous-predecessor"],
  ])("does not dispatch when %s", async (_name, over, reason) => {
    const f = fixture(over as any);
    const result = await discoverValidatorHandoffs(f.db, scope);
    expect(result.eligible).toEqual([]);
    expect(result.skipped).toEqual([{ workOrderId: "wo-2", reason }]);
    expect(f.writes).toEqual([]);
  });

  it("never considers a validator that is not READY", async () => {
    const result = await discoverValidatorHandoffs(fixture({ validatorState: "IN_PROGRESS" }).db, scope);
    expect(result).toMatchObject({ eligible: [], skipped: [], scanned: 0 });
  });

  it("does not dispatch without an active Verification Factory", async () => {
    const result = await discoverValidatorHandoffs(fixture({ factory: false }).db, scope);
    expect(result.eligible).toEqual([]);
    expect(result.skipped).toEqual([{ workOrderId: "wo-2", reason: "no-active-verification-factory" }]);
  });

  it("selects only the accepted revision's completed candidate", () => {
    const attempts = [
      { _id: "a", attemptPurpose: "IMPLEMENTATION", status: "COMPLETED", workOrderRevisionNumber: 4, headSha: "old", verificationSubject: { kind: "GIT_CANDIDATE" }, startedAt: 1 },
      { _id: "b", attemptPurpose: "IMPLEMENTATION", status: "FAILED", workOrderRevisionNumber: 5, headSha: "failed", verificationSubject: { kind: "GIT_CANDIDATE" }, startedAt: 2 },
      { _id: "c", attemptPurpose: "IMPLEMENTATION", status: "COMPLETED", workOrderRevisionNumber: 5, headSha: "new", verificationSubject: { kind: "GIT_CANDIDATE" }, startedAt: 3 },
    ];
    expect(selectAcceptedCandidateAttempt(attempts, 5)?._id).toBe("c");
    expect(selectAcceptedCandidateAttempt(attempts, 5, "failed")).toBeUndefined();
    expect(selectAcceptedCandidateAttempt(attempts, undefined)).toBeUndefined();
  });
});
