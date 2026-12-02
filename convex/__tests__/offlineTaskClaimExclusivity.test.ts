import "./support/domainFunctions.fixture";
import { describe, expect, it, vi } from "vitest";
import { claimInternal } from "../factory/attempts";
import { missionScopedContext } from "../lib/missionScopedFunctions";
import { serviceAttemptEffects } from "../lib/missionServiceAuthority";
import { computeCanonicalHash } from "../lib/genomeHash";
import { buildWorkOrderTaskAuthority } from "../lib/taskAuthority";
import { NO_INFERENCE_CONSTRAINT } from "../lib/offlineExecutionPolicy";

/**
 * Offline (isolated-container) claim exclusivity through the real claimInternal
 * mutation: a governed Task may have only one active Attempt. Composition
 * admission that is covered elsewhere (frozen harness/profile resolution,
 * source currentness, qualification activation, approval policy, worker
 * eligibility) is stubbed to "current" so the claim reaches the Task check and,
 * without a competing Attempt, commits. Everything in claimInternal's offline
 * block itself stays real.
 */
vi.mock("../lib/factoryWorkerRuntime", async (importOriginal) => {
  const actual: any = await importOriginal();
  return { ...actual, factoryWorkerEligibility: (input: any) => ({ eligible: true, workerId: input.worker.workerId,
    sessionId: input.worker.workerRuntime.sessionId, generation: input.worker.workerRuntime.generation }) };
});
vi.mock("../lib/harnessCapabilities", async (importOriginal) => ({ ...(await importOriginal<any>()),
  resolveFrozenHarnessBinding: () => ({ capabilityManifestSha256: "cap", effectiveConfigSha256: "cfg", runtimeArtifactSha256: "rt" }),
  resolveHarnessAdapterRuntimeArtifact: () => ({ runtimeArtifactSha256: "rt" }) }));
vi.mock("@mission-control/workflow-engine/harness-contract", async (importOriginal) => ({ ...(await importOriginal<any>()),
  harnessRuntimeArtifactIssues: () => [], harnessRuntimeArtifactDigest: () => "rt" }));
vi.mock("../lib/attemptExecutionProfile", async (importOriginal) => ({ ...(await importOriginal<any>()),
  resolveCurrentAttemptExecutionProfile: async () => null }));
vi.mock("../lib/factoryAttempt", async (importOriginal) => ({ ...(await importOriginal<any>()),
  factoryAttemptSourceBindingMatches: () => true, offlineAttemptSourceCurrentnessIssues: () => [] }));
vi.mock("../lib/factoryQualificationScope", async (importOriginal) => ({ ...(await importOriginal<any>()),
  assertQualificationActivation: () => undefined }));
vi.mock("../lib/workOrderGovernance", async (importOriginal) => ({ ...(await importOriginal<any>()),
  requiredApprovalTypes: () => [] }));
vi.mock("../lib/repositoryExecutionPolicy", async (importOriginal) => ({ ...(await importOriginal<any>()),
  evaluateRepositoryRemoteExecutionPolicy: () => ({ allowed: true }) }));

type Row = Record<string, any> & { _id: string };
const BASE = "a".repeat(40);
const ACTIVE_ERROR = "Offline Task has another active Attempt.";

function fixture() {
  const now = Date.now();
  const scope = { tenantId: "tenant-1", projectId: "project-1" };
  const manifest = { version: "factory-execution-manifest/v4", executionBackend: "isolated-container",
    inferenceConstraint: { ...NO_INFERENCE_CONSTRAINT }, budgetReservationId: "run-1",
    causation: { workflowRunId: "run-1", taskId: "task-1" }, retryPolicy: { maxTotalWallClockMs: 3_600_000 },
    repository: { baseSha: BASE, worktree: "/fixture/worktree", dataClassification: "PUBLIC" },
    harness: { adapter: "isolated-invocation", version: "1", capabilityManifestSha256: "cap", effectiveConfigSha256: "cfg",
      runtimeArtifactDigest: "rt", runtimeArtifact: {} },
    workflow: { steps: [{ kind: "DETERMINISTIC" }] } };
  const workOrder = { _id: "work-order-1", ...scope, missionId: "mission-1", repositoryId: "repository-1",
    currentRevisionNumber: 1, currentExecutionRunId: "attempt-1", desiredOutcome: "Synthetic outcome", riskLevel: "LOW" };
  const policy = { _id: "policy-1", ...scope, active: true };
  const budget: Record<string, unknown> = { schema: "work-order-offline-cost-authorization/v1", reservationId: "run-1",
    factoryConfigurationDigest: "config-1", executionProfileDigest: "profile-digest", maxProviderCalls: 0, maxProviderLiabilityUsd: 0,
    reservedCostUsd: 1, hardLimitUsd: 2, policyEnvelopeId: "policy-1", policyEnvelopeDigest: computeCanonicalHash(policy),
    workOrderPolicyDigest: computeCanonicalHash(null) };
  budget.authorizationDigest = computeCanonicalHash(budget);
  const tables: Record<string, Row[]> = {
    tenants: [{ _id: "tenant-1", active: true }],
    projects: [{ _id: "project-1", tenantId: "tenant-1" }],
    missions: ["mission-1", "mission-2"].map((_id) => ({ _id, ...scope, ownerOperatorId: "operator-1" })),
    workflowRuns: [{ _id: "attempt-1", runId: "run-1", ...scope, missionId: "mission-1", parentTaskId: "task-1",
      repositoryId: "repository-1", workOrderId: "work-order-1", workOrderRevisionNumber: 1, status: "PENDING", startedAt: now - 1000,
      attemptPurpose: "IMPLEMENTATION", factoryPurpose: "SOFTWARE", isMutating: true, branch: "mc/candidate",
      steps: [], currentStepIndex: 0, hostBindingId: "host-binding-1", factoryDefinitionVersionId: "version-1",
      factoryConfigurationDigest: "config-1", executorAdapter: "isolated-invocation", executorVersion: "1", executorHostId: "worker-1",
      worktree: "/fixture/worktree", executionProfileDigest: "profile-digest", executionCostAuthorization: budget,
      policyEnvelopeId: "policy-1",
      executionManifest: manifest, executionManifestDigest: `sha256:${computeCanonicalHash(manifest)}` }],
    tasks: [{ _id: "task-1", ...scope, workOrderId: "work-order-1", status: "READY",
      metadata: { authorityScope: buildWorkOrderTaskAuthority(workOrder as any) } }],
    workOrders: [workOrder, { _id: "work-order-2", ...scope, missionId: "mission-2", repositoryId: "repository-1",
      currentRevisionNumber: 1, currentExecutionRunId: "attempt-2", desiredOutcome: "Other outcome" }],
    workspaceRepositories: [{ _id: "repository-1", projectId: "project-1", repository: "qualification/repo",
      provider: "GITHUB", providerRepositoryId: "provider-repository-1", defaultBranch: "main", status: "READY", dataClassification: "PUBLIC" }],
    githubAppInstallations: [{ _id: "installation-row-1", repositoryId: "repository-1", projectId: "project-1",
      installationId: "installation-1", status: "CONNECTED" }],
    workspaceHostBindings: [{ _id: "host-binding-1", hostId: "worker-1", status: "READY", dirty: false,
      checkoutRoot: "/fixture", baseCommit: BASE, capacity: { maxConcurrentRuns: 2 },
      workerRuntime: { sessionId: "session-1", generation: 1, repositoryAccess: [] } }],
    factoryDefinitionVersions: [{ _id: "version-1", factoryDefinitionId: "definition-1", configurationDigest: "config-1",
      executionBackend: "isolated-container", executor: { adapter: "isolated-invocation", version: "1" },
      policyEnvelopeId: "policy-1", budget: { maxCostUsd: 5 }, repositoryDataClassification: "PUBLIC" }],
    factoryDefinitions: [{ _id: "definition-1", status: "ACTIVE", activeVersionId: "version-1" }],
    policyEnvelopes: [policy],
  };
  let sequence = 0;
  const writes: Array<{ kind: string; table?: string; id: string }> = [];
  const find = (id: string) => Object.values(tables).flat().find((row) => row._id === id);
  const db = {
    normalizeId: (table: string, id: string) => (tables[table] ?? []).some((row) => row._id === id) ? id : null,
    get: async (id: string) => structuredClone(find(id) ?? null),
    insert: async (table: string, value: Row) => {
      const id = value._id ?? `${table}-${++sequence}`;
      (tables[table] ??= []).push(structuredClone({ ...value, _id: id, _creationTime: Date.now() }));
      writes.push({ kind: "insert", table, id });
      return id;
    },
    patch: async (id: string, patch: Row) => {
      const row = find(id);
      if (!row) throw new Error(`Missing fixture row ${id}`);
      for (const [key, value] of Object.entries(structuredClone(patch))) {
        if (value === undefined) delete row[key]; else row[key] = value;
      }
      writes.push({ kind: "patch", id });
    },
    query: (table: string) => {
      let rows = [...(tables[table] ?? [])];
      const query: any = {
        withIndex: (_name: string, select?: (q: any) => unknown) => {
          const predicates: Array<[string, unknown]> = [];
          const index: any = { eq: (field: string, value: unknown) => { predicates.push([field, value]); return index; } };
          select?.(index);
          rows = rows.filter((row) => predicates.every(([field, value]) => row[field] === value));
          return query;
        },
        order: () => query,
        first: async () => structuredClone(rows[0] ?? null),
        unique: async () => structuredClone(rows[0] ?? null),
        collect: async () => structuredClone(rows),
        take: async (count: number) => structuredClone(rows.slice(0, count)),
        [Symbol.asyncIterator]: async function* () { yield* structuredClone(rows); },
      };
      return query;
    },
  };
  const ctx = { db, runMutation: async () => undefined,
    scheduler: { runAfter: async () => undefined, runAt: async () => undefined } };
  const service = { ...scope, ownerOperatorId: "operator-1", missionId: "mission-1", workOrderId: "work-order-1",
    workflowRunId: "attempt-1", factoryDefinitionVersionId: "version-1",
    allowedEffects: serviceAttemptEffects["attempts.claim"], dependencyHandoffIds: [] };
  // Production: serviceCommands.claimFactoryAttempt runs the handler on this view, one per transaction.
  const scoped = () => missionScopedContext({ ...ctx, auth: { getUserIdentity: async () => null } } as any,
    "OWNER", service as any);
  const claim = (handlerCtx: any) => (claimInternal as any)._handler(handlerCtx, { workflowRunId: "attempt-1",
    ownerId: "service-1", leaseDurationMs: 120_000, requiredAttemptPurpose: "IMPLEMENTATION", leaseId: "lease-a",
    workerId: "worker-1", workerSessionId: "session-1" });
  return { ctx, tables, writes, scoped, claim, run: () => find("attempt-1")!, task: () => find("task-1")! };
}

const competitors: Array<[string, Row]> = [
  ["a superseded Attempt of the same Work Order", { _id: "attempt-0", runId: "run-0", tenantId: "tenant-1",
    projectId: "project-1", missionId: "mission-1", workOrderId: "work-order-1", parentTaskId: "task-1", status: "RUNNING" }],
  ["an Attempt of another Mission and Work Order", { _id: "attempt-2", runId: "run-2", tenantId: "tenant-1",
    projectId: "project-1", missionId: "mission-2", workOrderId: "work-order-2", parentTaskId: "task-1", status: "RUNNING" }],
];

describe("offline claim admits one active Attempt per governed Task", () => {
  it("claims through the service's scoped view when the Task has no other active Attempt (control)", async () => {
    const f = fixture();
    expect(await f.claim(f.scoped())).toMatchObject({ claimed: true, lease: { leaseId: "lease-a", workerId: "worker-1" } });
    expect(f.task().status).toBe("IN_PROGRESS");
    expect(f.run()).toMatchObject({ status: "RUNNING", lease: { leaseId: "lease-a" } });
  });

  it.each(competitors)("refuses on the unscoped database when %s is active", async (_name, competitor) => {
    const f = fixture();
    f.tables.workflowRuns.push(competitor);
    await expect(f.claim(f.ctx)).rejects.toThrow(ACTIVE_ERROR);
    expect(f.writes).toEqual([]);
  });

  it.each(competitors)("refuses under the service's scoped view when %s is hidden from it", async (_name, competitor) => {
    const f = fixture();
    f.tables.workflowRuns.push(competitor);
    // Precondition: the delegated service's filtered view hides the competing Attempt.
    const visible = await f.scoped().db.query("workflowRuns")
      .withIndex("by_parent_task", (q: any) => q.eq("parentTaskId", "task-1")).collect();
    expect(visible.map((run: Row) => run._id)).toEqual(["attempt-1"]);
    await expect(f.claim(f.scoped())).rejects.toThrow(ACTIVE_ERROR);
    expect(f.writes).toEqual([]);
    expect(f.run().lease).toBeUndefined();
    expect(f.task().status).toBe("READY");
  });
});
