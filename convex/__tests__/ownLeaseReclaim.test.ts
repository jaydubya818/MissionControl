import "./support/domainFunctions.fixture";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CODEX_V1_HARNESS_MANIFEST, CODEX_V1_RUNTIME_ARTIFACT, harnessCapabilityManifestDigest, harnessRuntimeArtifactDigest } from "@mission-control/workflow-engine";
import { claimInternal } from "../factory/attempts";
import { missionScopedContext } from "../lib/missionScopedFunctions";
import { serviceAttemptEffects } from "../lib/missionServiceAuthority";
import { computeCanonicalHash } from "../lib/genomeHash";
import { exactModelRouteDigest, exactModelRouteQualificationSnapshot, exactModelRouteSnapshot, modelRouteQualificationDigest } from "../lib/modelRouteAdmission";

/**
 * D-5 (owner-approved 2026-11-29) through the real claimInternal mutation on an
 * indexed in-memory database. Worker admission (`factoryWorkerEligibility`) is
 * replaced by a stub that keeps only its capacity rule and echoes the host's
 * registered session; its full matrix is covered in factoryWorkerRuntime.test.ts.
 * The real lease counter is wrapped so capacity input is observable.
 */
const capacityInputs: number[] = [];
vi.mock("../lib/factoryWorkerRuntime", async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    countActiveFactoryWorkerLeases: (input: any) => {
      const count = actual.countActiveFactoryWorkerLeases(input);
      capacityInputs.push(count);
      return count;
    },
    factoryWorkerEligibility: (input: any) => {
      const runtime = input.worker.workerRuntime;
      if (input.activeWorkerLeaseCount >= input.worker.capacity.maxConcurrentRuns) {
        return { eligible: false, reason: "worker-capacity-exhausted" };
      }
      return { eligible: true, workerId: input.worker.workerId, sessionId: runtime.sessionId, generation: runtime.generation };
    },
  };
});

type Row = Record<string, any> & { _id: string };
const BASE = "a".repeat(40);
const LEASE_MS = 120_000;

function fixture() {
  const harnessDigest = harnessCapabilityManifestDigest(CODEX_V1_HARNESS_MANIFEST);
  const runtimeDigest = harnessRuntimeArtifactDigest(CODEX_V1_RUNTIME_ARTIFACT);
  const route = exactModelRouteSnapshot({ provider: "openai", providerRoute: "openai", modelId: "fixture-explicit-model" });
  const routeDigest = exactModelRouteDigest(route);
  const qualification = exactModelRouteQualificationSnapshot({ routeDigest, evidenceReference: "synthetic-fixture",
    evidenceDigest: `sha256:${"2".repeat(64)}`, workloadClasses: ["SOFTWARE_CHANGE"], riskClasses: ["GREEN"],
    promotedBy: "fixture-operator", promotedAt: 1, compatibility: { adapter: "codex", version: "v1",
      capabilityManifestDigest: harnessDigest, effectiveConfigSha256: CODEX_V1_HARNESS_MANIFEST.effectiveConfigSha256,
      runtimeArtifactDigest: runtimeDigest, executionBackend: "persistent-worker" } });
  const qualificationDigest = modelRouteQualificationDigest(qualification);
  const manifest = { version: "factory-execution-manifest/v1", causation: { workflowRunId: "run-1" },
    repository: { baseSha: BASE, worktree: "/fixture/worktree", dataClassification: "PUBLIC" },
    harness: { adapter: "codex", version: "v1", capabilityManifestSha256: harnessDigest,
      effectiveConfigSha256: CODEX_V1_HARNESS_MANIFEST.effectiveConfigSha256, executionBackend: "persistent-worker",
      modelCatalogId: "model-1", modelRouteDigest: routeDigest, modelRouteSnapshot: route, modelQualificationDigest: qualificationDigest },
    workflow: { steps: [{ kind: "EXECUTE", modelRoute: route.modelId, modelConfiguration: { provider: route.provider } }] },
    workOrderSpecification: { verificationContract: { schemaVersion: 2, enforcementMode: "ENFORCED" } } };
  const tables: Record<string, Row[]> = {
    workflowRuns: [{ _id: "attempt-1", runId: "run-1", tenantId: "tenant-1", projectId: "project-1",
      repositoryId: "repository-1", workOrderId: "work-order-1", workOrderRevisionNumber: 1, status: "PENDING",
      attemptPurpose: "IMPLEMENTATION", factoryPurpose: "SOFTWARE", isMutating: true, branch: "mc/candidate",
      steps: [], currentStepIndex: 0, hostBindingId: "host-binding-1", factoryDefinitionVersionId: "version-1",
      factoryConfigurationDigest: "config-1", executorAdapter: "codex", executorVersion: "v1", executorHostId: "worker-1",
      worktree: "/fixture/worktree", verificationContractDigest: `sha256:${"f".repeat(64)}`,
      executionManifest: manifest, executionManifestDigest: `sha256:${computeCanonicalHash(manifest)}` }],
    workOrders: [{ _id: "work-order-1", tenantId: "tenant-1", projectId: "project-1", repositoryId: "repository-1",
      currentRevisionNumber: 1, currentExecutionRunId: "attempt-1" }],
    workspaceRepositories: [{ _id: "repository-1", projectId: "project-1", repository: "qualification/repo",
      provider: "GITHUB", providerRepositoryId: "provider-repository-1", defaultBranch: "main", status: "READY", dataClassification: "PUBLIC" }],
    githubAppInstallations: [{ _id: "installation-row-1", repositoryId: "repository-1", projectId: "project-1",
      installationId: "installation-1", status: "CONNECTED" }],
    workspaceHostBindings: [{ _id: "host-binding-1", hostId: "worker-1", status: "READY", dirty: false,
      checkoutRoot: "/fixture", baseCommit: BASE, capacity: { maxConcurrentRuns: 1 },
      workerRuntime: { sessionId: "session-1", generation: 1, repositoryAccess: [] } }],
    modelCatalog: [{ _id: "model-1", routeSnapshot: route, routeDigest, qualificationSnapshot: qualification, qualificationDigest,
      enabled: true, qualificationStatus: "EVIDENCE_QUALIFIED", admissionStatus: "PRODUCTION_PILOT_ELIGIBLE" }],
    factoryDefinitionVersions: [{ _id: "version-1", factoryDefinitionId: "definition-1", configurationDigest: "config-1",
      executor: { adapter: "codex", version: "v1" }, harnessRuntimeArtifact: CODEX_V1_RUNTIME_ARTIFACT,
      modelCatalogId: "model-1", modelRouteSnapshot: route, modelRouteDigest: routeDigest, modelQualificationSnapshot: qualification,
      modelQualificationDigest: qualificationDigest, repositoryDataClassification: "PUBLIC" }],
    factoryDefinitions: [{ _id: "definition-1", status: "ACTIVE", activeVersionId: "version-1" }],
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
  const scheduled: unknown[] = [];
  const ctx = { db, runMutation: async () => undefined,
    scheduler: { runAfter: async (...args: unknown[]) => { scheduled.push(args); }, runAt: async () => undefined } };
  const claim = (args: Partial<{ leaseId: string; workerSessionId: string; workerId: string }> = {}, handlerCtx: any = ctx) =>
    (claimInternal as any)._handler(handlerCtx, { workflowRunId: "attempt-1", ownerId: "service-1", leaseDurationMs: LEASE_MS,
      requiredAttemptPurpose: "IMPLEMENTATION", leaseId: "lease-a", workerId: "worker-1", workerSessionId: "session-1", ...args });
  return { db, ctx, tables, writes, claim, run: () => find("attempt-1")!, scheduled };
}

/** First claim commits; its response is then "lost" (the caller never sees it). */
async function committedButLost() {
  const f = fixture();
  const first = await f.claim();
  expect(first).toMatchObject({ claimed: true, lease: { leaseId: "lease-a", workerSessionId: "session-1" } });
  return { f, committedLease: structuredClone(f.run().lease) };
}

beforeEach(() => { capacityInputs.length = 0; });

describe("own-lease reclaim through the real claimInternal mutation (D-5)", () => {
  it("returns the identical committed lease to the same session with no writes", async () => {
    const { f, committedLease } = await committedButLost();
    const before = f.writes.length;
    const reclaim = await f.claim();
    expect(reclaim).toMatchObject({ claimed: true, reclaimed: false, lease: committedLease });
    expect(f.writes.slice(before)).toEqual([]);
    expect(f.run().lease).toEqual(committedLease);
  });

  it("is idempotent on replay: same lease, no second lease, capacity counted once", async () => {
    const { f, committedLease } = await committedButLost();
    capacityInputs.length = 0;
    const before = f.writes.length;
    const first = await f.claim();
    const replay = await f.claim();
    expect(first.lease).toEqual(committedLease);
    expect(replay.lease).toEqual(committedLease);
    expect(f.writes.slice(before)).toEqual([]);
    expect(capacityInputs).toEqual([0, 0]);
    expect(f.tables.workflowRuns.filter((run) => run.lease?.expiresAt > Date.now())).toHaveLength(1);
    expect(f.tables.runEvents.filter((event) => event.idempotencyKey === "factory-lease:run-1:lease-a:claimed")).toHaveLength(1);
  });

  it("refuses a different worker session (restarted worker) even with the same lease ID", async () => {
    const { f, committedLease } = await committedButLost();
    f.tables.workspaceHostBindings[0].workerRuntime = { sessionId: "session-2", generation: 2, repositoryAccess: [] };
    f.tables.workspaceHostBindings[0].capacity = { maxConcurrentRuns: 2 };
    const before = f.writes.length;
    expect(await f.claim({ workerSessionId: "session-2" })).toEqual({ claimed: false, reason: "attempt-already-leased" });
    expect(f.writes.slice(before)).toEqual([]);
    expect(f.run().lease).toEqual(committedLease);
  });

  it.each([
    ["a renewal", (f: ReturnType<typeof fixture>) => { f.run().lease.heartbeatAt += 1; }],
    ["a worker event", (f: ReturnType<typeof fixture>) => { f.tables.runEvents.push({ _id: "event-worker", workflowRunId: "attempt-1",
      idempotencyKey: "factory:run-1:executor:1", _creationTime: Date.now() }); }],
    ["an artifact", (f: ReturnType<typeof fixture>) => { (f.tables.runArtifacts ??= []).push({ _id: "artifact-worker",
      workflowRunId: "attempt-1", idempotencyKey: "factory:run-1:lease-a:sandbox", _creationTime: Date.now() }); }],
  ])("refuses once %s shows the worker received the claim", async (_name, record) => {
    const { f } = await committedButLost();
    record(f);
    const lease = structuredClone(f.run().lease);
    const before = f.writes.length;
    expect(await f.claim()).toEqual({ claimed: false, reason: "attempt-already-leased" });
    expect(f.writes.slice(before)).toEqual([]);
    expect(f.run().lease).toEqual(lease);
  });

  it("refuses a capability-fenced Attempt before any reclaim decision", async () => {
    const { f, committedLease } = await committedButLost();
    Object.assign(f.tables.workOrders[0], { ownerMemberId: "member-1" });
    f.tables.capabilityEnrolledOwners = [{ _id: "enrolled-1", memberId: "member-1", projectId: "project-1", policyScopes: ["scope-1"] }];
    f.tables.capabilityWorkControls = [{ _id: "control-1", scope: "scope-1", capabilityId: "work", operation: "pause", version: 1 }];
    const before = f.writes.length;
    await expect(f.claim()).rejects.toThrow("CAPABILITY_LEGACY_AUTHORITY_PENDING_BACKEND");
    expect(f.writes.slice(before)).toEqual([]);
    expect(f.run().lease).toEqual(committedLease);
  });

  it("does not reclaim after the original lease expired: the Attempt closes as LOST", async () => {
    const { f } = await committedButLost();
    f.run().lease.expiresAt = Date.now() - 1;
    expect(await f.claim()).toMatchObject({ claimed: false, reason: "worker-lease-lost-new-attempt-required", disposition: "LOST" });
    expect(f.run()).toMatchObject({ status: "FAILED", runtimeDisposition: "LOST" });
    expect(f.run().lease).toBeUndefined();
  });
});

/**
 * Production runs claimInternal under the delegated service's Mission-scoped
 * database (serviceCommands.claimFactoryAttempt). The domain fixture omits that
 * view, so these cases install the real one around the same handler. Rows in a
 * second Mission/Work Order are invisible to that view; capacity and own-lease
 * reclaim evidence must still see them.
 */
function serviceScoped(f: ReturnType<typeof fixture>) {
  const scope = { tenantId: "tenant-1", projectId: "project-1" };
  f.tables.tenants = [{ _id: "tenant-1", active: true }];
  f.tables.projects = [{ _id: "project-1", tenantId: "tenant-1" }];
  f.tables.missions = ["mission-1", "mission-2"].map((_id) => ({ _id, ...scope, ownerOperatorId: "operator-1" }));
  Object.assign(f.run(), { missionId: "mission-1" });
  Object.assign(f.tables.workOrders[0], { missionId: "mission-1" });
  f.tables.workOrders.push({ _id: "work-order-2", ...scope, missionId: "mission-2", repositoryId: "repository-1",
    currentRevisionNumber: 1, currentExecutionRunId: "attempt-2" });
  const service = { ...scope, ownerOperatorId: "operator-1", missionId: "mission-1", workOrderId: "work-order-1",
    workflowRunId: "attempt-1", factoryDefinitionVersionId: "version-1",
    allowedEffects: serviceAttemptEffects["attempts.claim"], dependencyHandoffIds: [] };
  // One fresh scoped context per transaction, as in production.
  const scoped = () => missionScopedContext({ ...f.ctx, auth: { getUserIdentity: async () => null } } as any,
    "OWNER", service as any);
  const foreignAttempt = (lease?: Row) => ({ _id: "attempt-2", runId: "run-2", ...scope, missionId: "mission-2",
    workOrderId: "work-order-2", repositoryId: "repository-1", status: "RUNNING", lease });
  return { scoped, foreignAttempt, claim: (args = {}) => f.claim(args, scoped()) };
}

describe("claimInternal under the delegated service's Mission-scoped database", () => {
  it("claims through the scoped view when nothing else occupies the worker (control)", async () => {
    const f = fixture();
    const s = serviceScoped(f);
    expect(await s.claim()).toMatchObject({ claimed: true, lease: { leaseId: "lease-a", workerId: "worker-1" } });
    expect(capacityInputs).toEqual([0]);
  });

  it("counts a worker lease held by an Attempt in another Mission toward capacity", async () => {
    const f = fixture();
    const s = serviceScoped(f);
    const now = Date.now();
    f.tables.workflowRuns.push(s.foreignAttempt({ leaseId: "lease-other", ownerId: "service-1", workerId: "worker-1",
      workerSessionId: "session-1", workerGeneration: 1, claimedAt: now, heartbeatAt: now, expiresAt: now + LEASE_MS }));
    // Precondition: the service's filtered view hides the foreign Attempt.
    const visible = await s.scoped().db.query("workflowRuns")
      .withIndex("by_status", (q: any) => q.eq("status", "RUNNING")).collect();
    expect(visible.map((run: Row) => run._id)).not.toContain("attempt-2");
    const before = f.writes.length;
    expect(await s.claim()).toEqual({ claimed: false, reason: "worker-capacity-exhausted" });
    expect(capacityInputs).toEqual([1]);
    expect(f.writes.slice(before)).toEqual([]);
    expect(f.run().lease).toBeUndefined();
  });

  it.each([
    ["a run event linked to another Mission's verification", (f: ReturnType<typeof fixture>) => {
      (f.tables.verificationRuns ??= []).push({ _id: "verification-run-2", tenantId: "tenant-1", projectId: "project-1",
        workflowRunId: "attempt-2" });
      (f.tables.runEvents ??= []).push({ _id: "event-hidden", tenantId: "tenant-1", projectId: "project-1",
        workflowRunId: "attempt-1", verificationRunId: "verification-run-2", idempotencyKey: "factory:run-1:executor:1",
        _creationTime: Date.now() });
      return "runEvents";
    }],
    ["an artifact produced by another Mission's event", (f: ReturnType<typeof fixture>) => {
      (f.tables.runEvents ??= []).push({ _id: "event-2", tenantId: "tenant-1", projectId: "project-1",
        workflowRunId: "attempt-2", _creationTime: 0 });
      (f.tables.runArtifacts ??= []).push({ _id: "artifact-hidden", tenantId: "tenant-1", projectId: "project-1",
        workflowRunId: "attempt-1", producingEventId: "event-2", idempotencyKey: "factory:run-1:lease-a:sandbox",
        _creationTime: Date.now() });
      return "runArtifacts";
    }],
  ])("refuses own-lease reclaim when %s is hidden from the scoped view", async (_name, record) => {
    const f = fixture();
    const s = serviceScoped(f);
    expect(await s.claim()).toMatchObject({ claimed: true, lease: { leaseId: "lease-a" } });
    f.tables.workflowRuns.push(s.foreignAttempt());
    const table = record(f);
    // Precondition: the service's filtered view hides the execution evidence.
    const visible = await s.scoped().db.query(table)
      .withIndex("by_run", (q: any) => q.eq("workflowRunId", "attempt-1")).collect();
    expect(visible.map((row: Row) => row._id)).not.toContain(table === "runEvents" ? "event-hidden" : "artifact-hidden");
    const lease = structuredClone(f.run().lease);
    const before = f.writes.length;
    expect(await s.claim()).toEqual({ claimed: false, reason: "attempt-already-leased" });
    expect(f.writes.slice(before)).toEqual([]);
    expect(f.run().lease).toEqual(lease);
  });

  it("still resumes its own lease through the scoped view when nothing ran under it (control)", async () => {
    const f = fixture();
    const s = serviceScoped(f);
    const first = await s.claim();
    expect(first).toMatchObject({ claimed: true });
    const before = f.writes.length;
    expect(await s.claim()).toMatchObject({ claimed: true, reclaimed: false, lease: first.lease });
    expect(f.writes.slice(before)).toEqual([]);
  });
});
