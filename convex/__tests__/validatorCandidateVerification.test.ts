import { afterEach, describe, expect, it, vi } from "vitest";
import { createPrepublicationGitVerificationSubject } from "@mission-control/workflow-engine/verification-subject";
import { verifyAcceptedCandidateHandler, resolveVerificationCandidateProducerAttempt } from "../factory/attempts";

type Row = Record<string, any>;
const C1 = `sha256:${"1".repeat(64)}`;
const C2 = `sha256:${"3".repeat(64)}`;
const BASE = "a".repeat(40);
const CANDIDATE = "b".repeat(40);
const TREE = "c".repeat(40);

function fixture(over: { predecessorState?: string; validatorContract?: boolean; validatorRole?: string; missionId?: string;
  changeBudget?: boolean; missionSpentUsd?: number } = {}) {
  let sequence = 1;
  const base = createPrepublicationGitVerificationSubject({ version: 2, kind: "GIT_CANDIDATE",
    workOrderId: "wo-1", workOrderRevisionNumber: 5, verificationContractDigest: C1,
    sourceAttemptId: "source-1", repositoryId: "repo-1", provider: "GITHUB",
    providerRepositoryId: "provider-repo-1", candidateSha: CANDIDATE, treeSha: TREE, baseSha: BASE,
    rawDiffSha256: `sha256:${"9".repeat(64)}`, baseRef: "main", headRef: "mc/wo-1" } as any);
  const tables: Record<string, Row[]> = {
    tenants: [{ _id: "tenant-1", active: true }],
    missions: [{ _id: "mission-1", tenantId: "tenant-1", projectId: "project-1", state: "AWAITING_VALIDATION",
      executionPolicy: "SERIAL_MUTATIONS", currentPlanId: "plan-1", correctiveIterations: 0, maxCorrectiveIterations: 2,
      budgetUsd: 10, spentUsd: over.missionSpentUsd ?? 1 }],
    missionPlans: [{ _id: "plan-1", status: "APPROVED" }],
    projects: [{ _id: "project-1", tenantId: "tenant-1" }],
    workOrders: [
      { _id: "wo-1", tenantId: "tenant-1", projectId: "project-1", repositoryId: "repo-1", missionId: "mission-1",
        missionRole: "WORKER", state: over.predecessorState ?? "DONE", acceptedRevisionNumber: 5, currentRevisionNumber: 5,
        verificationContractDigest: C1, qualityContractDigest: C1, ownerMemberId: "member-1", riskLevel: "MEDIUM",
        requiredApprovals: [], isMutating: true, acceptanceCriteria: [] },
      { _id: "wo-2", tenantId: "tenant-1", projectId: "project-1", repositoryId: "repo-1",
        missionId: over.missionId ?? "mission-1", missionRole: over.validatorRole ?? "VALIDATOR", state: "READY",
        currentRevisionNumber: 2, currentRevisionId: "rev-2", approvalStatus: "APPROVED", ownerMemberId: "member-1",
        riskLevel: "MEDIUM", requiredApprovals: [], isMutating: false, qualityContractDigest: C2, releasedAt: 1,
        ...(over.changeBudget === false ? {} : { changeBudget: { maxFiles: 0 } }),
        ...(over.validatorContract === false ? {} : {
          verificationContract: { schemaVersion: 2, enforcementMode: "ENFORCED" }, verificationContractDigest: C2 }),
        acceptanceCriteria: [] },
    ],
    workflowRuns: [{ _id: "source-1", runId: "source-run", tenantId: "tenant-1", projectId: "project-1",
      missionId: "mission-1", missionRole: "WORKER", workOrderId: "wo-1", repositoryId: "repo-1",
      workOrderRevisionNumber: 5, verificationContractDigest: C1, qualityContractDigest: C1,
      attemptPurpose: "IMPLEMENTATION", status: "COMPLETED", executionPhase: "TERMINAL", candidateReadyAt: 100,
      startedAt: 10, executionBaseSha: BASE, headSha: CANDIDATE, treeSha: TREE, branch: "mc/wo-1",
      worktree: "/fixture/source", executorInvocationId: "builder-invocation", executionClaimId: "builder-lease",
      executionManifest: { causation: { workflowRunId: "source-run" }, repository: { baseSha: BASE } },
      executionManifestDigest: `sha256:${"e".repeat(64)}`, verificationSubject: base }],
    operators: [{ _id: "operator-1", tenantId: "tenant-1", active: true, authId: "fixture-user" }],
    orgMembers: [{ _id: "member-1", operatorId: "operator-1", tenantId: "tenant-1", active: true, projectAccess: [{ projectId: "project-1" }] }],
    roles: [{ _id: "role-1", tenantId: "tenant-1", name: "Factory dispatcher", permissions: ["workorders.dispatch"] }],
    roleAssignments: [{ _id: "assignment-1", operatorId: "operator-1", roleId: "role-1", scope: { type: "tenant", id: "tenant-1" } }],
  };
  const find = (id: string) => Object.values(tables).flat().find(row => row._id === id);
  const db = {
    get: async (id: string) => structuredClone(find(id) ?? null),
    insert: async (table: string, value: Row) => {
      const id = value._id ?? `${table}-${sequence++}`;
      (tables[table] ??= []).push(structuredClone({ ...value, _id: id, _creationTime: sequence }));
      return id;
    },
    patch: async (id: string, value: Row) => Object.assign(find(id)!, structuredClone(value)),
    query: (table: string) => {
      let rows = [...(tables[table] ?? [])];
      const query: any = {
        withIndex: (_n: string, select: (q: any) => unknown) => {
          const predicates: Array<[string, unknown]> = [];
          const index: any = { eq: (field: string, value: unknown) => { predicates.push([field, value]); return index; } };
          select(index); rows = rows.filter(row => predicates.every(([f, v]) => row[f] === v)); return query;
        },
        collect: async () => structuredClone(rows),
        first: async () => structuredClone(rows[0] ?? null),
        unique: async () => structuredClone(rows[0] ?? null),
        take: async (n: number) => structuredClone(rows.slice(0, n)),
        order: (d: "asc" | "desc") => { if (d === "desc") rows.reverse(); return query; },
      };
      return query;
    },
  };
  const jobs: unknown[][] = [];
  const ctx: any = { db, auth: { getUserIdentity: async () => ({ subject: "fixture-user" }) }, runMutation: async () => undefined,
    scheduler: { runAfter: async (...a: unknown[]) => { jobs.push(a); }, runAt: async (...a: unknown[]) => { jobs.push(a); } } };
  const scheduled: Array<{ workOrder: Row; source: Row }> = [];
  const schedule = async (_c: any, workOrder: Row, source: Row) => {
    scheduled.push({ workOrder, source });
    return { created: true as const, workflowRun: { _id: "verifier-1", workOrderId: workOrder._id } };
  };
  return { ctx, tables, scheduled, schedule };
}

afterEach(() => vi.unstubAllEnvs());

const args = { workOrderId: "wo-2" as any, predecessorWorkOrderId: "wo-1" as any, expectedCandidateSha: CANDIDATE,
  reason: "Independent validation of the accepted candidate." };

describe("validator verification of an accepted predecessor candidate", () => {
  it("adopts the exact accepted candidate under the validator and schedules a separate verification attempt", async () => {
    vi.stubEnv("MC_ALLOW_ANONYMOUS_COMPANY_CONTEXT", "1");
    const f = fixture();
    const result: any = await verifyAcceptedCandidateHandler(f.ctx, args, f.schedule as any);
    expect(result.created).toBe(true);
    const adoption = f.tables.workflowRuns.find(r => r.metadata?.validatorCandidateAdoption);
    expect(adoption).toMatchObject({ workOrderId: "wo-2", workOrderRevisionNumber: 2, missionRole: "VALIDATOR",
      attemptPurpose: "IMPLEMENTATION", status: "COMPLETED", headSha: CANDIDATE, treeSha: TREE, executionBaseSha: BASE });
    expect(adoption!.verificationSubject).toMatchObject({ kind: "GIT_CANDIDATE", candidateSha: CANDIDATE, treeSha: TREE,
      workOrderId: "wo-2", workOrderRevisionNumber: 2, verificationContractDigest: C2, sourceAttemptId: adoption!._id });
    expect(adoption!.verificationSubject.digest).not.toBe(f.tables.workflowRuns[0].verificationSubject.digest);
    expect(f.scheduled).toHaveLength(1);
    expect(f.scheduled[0].workOrder._id).toBe("wo-2");
    expect(f.scheduled[0].source._id).toBe(adoption!._id);
    // the predecessor is never mutated
    expect(f.tables.workOrders[0].state).toBe("DONE");
    expect(f.tables.workflowRuns[0].verificationSubject.workOrderId).toBe("wo-1");
  });

  it("lets the signed service command start verification without a human, but only of an accepted predecessor", async () => {
    // No anonymous-company escape hatch and no identity: only the service path may proceed.
    const f = fixture();
    const result: any = await verifyAcceptedCandidateHandler(f.ctx, args, f.schedule as any, "service:orchestration-server");
    expect(result.created).toBe(true);
    const adoption = f.tables.workflowRuns.find(r => r.metadata?.validatorCandidateAdoption);
    expect(adoption).toBeDefined();
    expect(f.tables.workflowEvents?.some((e: any) => e.actor === "service:orchestration-server") ?? true).toBe(true);
    const noBudget = fixture({ changeBudget: false });
    await expect(verifyAcceptedCandidateHandler(noBudget.ctx, args, noBudget.schedule as any, "service:orchestration-server"))
      .rejects.toThrow(/change budget/i);
    const exhausted = fixture({ missionSpentUsd: 10 });
    await expect(verifyAcceptedCandidateHandler(exhausted.ctx, args, exhausted.schedule as any, "service:orchestration-server"))
      .rejects.toThrow(/mission-budget-exhausted/);
    expect(noBudget.scheduled).toHaveLength(0);
    expect(exhausted.scheduled).toHaveLength(0);
    const unaccepted = fixture({ predecessorState: "AWAITING_VERIFICATION" });
    await expect(verifyAcceptedCandidateHandler(unaccepted.ctx, args, unaccepted.schedule as any, "service:orchestration-server"))
      .rejects.toThrow(/accepted/i);
  });

  it("is idempotent: a second request reuses the adopted source", async () => {
    vi.stubEnv("MC_ALLOW_ANONYMOUS_COMPANY_CONTEXT", "1");
    const f = fixture();
    await verifyAcceptedCandidateHandler(f.ctx, args, f.schedule as any);
    await verifyAcceptedCandidateHandler(f.ctx, args, f.schedule as any);
    expect(f.tables.workflowRuns.filter(r => r.metadata?.validatorCandidateAdoption)).toHaveLength(1);
  });

  it.each([
    ["predecessor not accepted", { predecessorState: "AWAITING_VERIFICATION" }, /accepted/i],
    ["validator has no enforced contract", { validatorContract: false }, /frozen verification contract/i],
    ["not a validator", { validatorRole: "WORKER" }, /validator/i],
    ["different Mission", { missionId: "mission-other" }, /Mission/i],
  ])("refuses when %s", async (_name, over, message) => {
    vi.stubEnv("MC_ALLOW_ANONYMOUS_COMPANY_CONTEXT", "1");
    const f = fixture(over);
    await expect(verifyAcceptedCandidateHandler(f.ctx, args, f.schedule as any)).rejects.toThrow(message);
    expect(f.scheduled).toHaveLength(0);
    expect(f.tables.workflowRuns).toHaveLength(1);
  });

  it("refuses a candidate sha that is not the accepted predecessor's exact candidate", async () => {
    vi.stubEnv("MC_ALLOW_ANONYMOUS_COMPANY_CONTEXT", "1");
    const f = fixture();
    await expect(verifyAcceptedCandidateHandler(f.ctx, { ...args, expectedCandidateSha: "d".repeat(40) }, f.schedule as any))
      .rejects.toThrow(/exact accepted candidate/i);
    expect(f.scheduled).toHaveLength(0);
  });

  it("resolves an adopted source back to the predecessor's builder Attempt for independence", async () => {
    vi.stubEnv("MC_ALLOW_ANONYMOUS_COMPANY_CONTEXT", "1");
    const f = fixture();
    await verifyAcceptedCandidateHandler(f.ctx, args, f.schedule as any);
    const adoption = f.tables.workflowRuns.find(r => r.metadata?.validatorCandidateAdoption)!;
    const producer = await resolveVerificationCandidateProducerAttempt(f.ctx, adoption);
    expect(producer._id).toBe("source-1");
    expect(producer.executorInvocationId).toBe("builder-invocation");
    // tampered lineage fails closed
    f.tables.workflowRuns[0].headSha = "e".repeat(40);
    await expect(resolveVerificationCandidateProducerAttempt(f.ctx, adoption)).rejects.toThrow(/lineage/i);
  });
});
