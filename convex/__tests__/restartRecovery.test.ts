import "./support/domainFunctions.fixture";
import { describe, expect, it, vi } from "vitest";
import {
  claimInternal, continueInterruptedAttemptInternal, renewInternal, reportInternal, sweepLeaseInternal,
} from "../factory/attempts";
import {
  evaluateAutomaticContinuation, interruptedPortionAccounting, parseInterruptionPacket,
} from "../lib/factoryAttemptRecovery";
import { buildAttemptTables, LEASE_MS, type Row } from "./helpers/attemptClaimTables";
import { OccStore } from "./helpers/occStore";

/**
 * Issue #254: a graceful worker restart must not silently lose a running Attempt.
 *
 * The real claim / renew / report / sweep / continuation handlers run against the optimistic-concurrency model
 * (helpers/occStore.ts). Convex's scheduler and the WorkOrder dispatch mutation are stubbed at the ctx boundary:
 * what is asserted about them is exactly which calls the handlers make and with what arguments.
 */
vi.mock("../lib/factoryWorkerRuntime", async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    factoryWorkerEligibility: (input: any) => {
      const runtime = input.worker.workerRuntime;
      if (input.activeWorkerLeaseCount >= input.worker.capacity.maxConcurrentRuns) return { eligible: false, reason: "worker-capacity-exhausted" };
      return { eligible: true, workerId: input.worker.workerId, sessionId: runtime.sessionId, generation: runtime.generation };
    },
  };
});

const CANDIDATE = "c".repeat(40);
const BUDGET = { maxCostUsd: 10, maxRuntimeMinutes: 60, maxAttempts: 3 };

function store() {
  const tables = buildAttemptTables();
  tables.workspaceHostBindings[0].capacity = { maxConcurrentRuns: 8 };
  tables.workflowRuns[0].startedAt = Date.now() - 10 * 60_000;
  tables.factoryDefinitionVersions[0].budget = { ...BUDGET };
  return new OccStore(tables);
}

interface Calls { armed: any[]; scheduled: any[]; dispatches: any[]; rebinds: any[] }
function harness(s: OccStore) {
  const calls: Calls = { armed: [], scheduled: [], dispatches: [], rebinds: [] };
  // OCC retries re-run the handler; only the invocation that commits may count as a call.
  const run = async <T>(handler: (ctx: any) => Promise<T>) => {
    let local: Calls = { armed: [], scheduled: [], dispatches: [], rebinds: [] };
    const result = await s.transaction<T>((base) => {
      local = { armed: [], scheduled: [], dispatches: [], rebinds: [] };
      return handler({
        ...base,
        scheduler: {
          runAfter: async (delay: number, ref: unknown, args: any) => { local.scheduled.push({ delay, args }); await base.scheduler.runAfter(delay, ref, args); },
          runAt: async (at: number, _ref: unknown, args: any) => { local.armed.push({ at, args }); },
        },
        runMutation: async (_ref: unknown, args: any) => {
          if ("priorAttemptId" in args) {
            local.rebinds.push(args);
            const id = await base.db.insert("workflowRuns", { runId: "run-verify-2", workOrderId: "work-order-1", status: "PENDING",
              attemptPurpose: "VERIFICATION", startedAt: Date.now(), metadata: { retryOfWorkflowRunId: args.priorAttemptId } });
            return { created: true, workflowRun: await base.db.get(id) };
          }
          local.dispatches.push(args);
          const id = await base.db.insert("workflowRuns", { runId: "run-2", workOrderId: args.workOrderId, status: "PENDING",
            attemptPurpose: "IMPLEMENTATION", startedAt: Date.now(), metadata: { retryOfWorkflowRunId: args.retryOfWorkflowRunId } });
          return { created: true, run: await base.db.get(id) };
        },
      });
    });
    for (const key of Object.keys(calls) as Array<keyof Calls>) calls[key].push(...local[key]);
    return result;
  };
  const worker = { workerId: "worker-1", workerSessionId: "session-1" };
  const claim = (overrides: Record<string, unknown> = {}) => run((ctx) => (claimInternal as any)._handler(ctx, {
    workflowRunId: "attempt-1", ownerId: "service-1", leaseDurationMs: LEASE_MS, requiredAttemptPurpose: "IMPLEMENTATION",
    leaseId: "lease-a", ...worker, ...overrides }));
  const renew = (overrides: Record<string, unknown> = {}) => run((ctx) => (renewInternal as any)._handler(ctx, {
    workflowRunId: "attempt-1", ownerId: "service-1", leaseDurationMs: LEASE_MS, requiredAttemptPurpose: "IMPLEMENTATION",
    leaseId: "lease-a", ...worker, workerGeneration: 1, ...overrides }));
  const report = (packet: unknown, overrides: Record<string, unknown> = {}) => run((ctx) => (reportInternal as any)._handler(ctx, {
    workflowRunId: "attempt-1", ownerId: "service-1", leaseId: "lease-a", ...worker, workerGeneration: 1, packet, ...overrides }));
  const sweep = (leaseId = "lease-a", workflowRunId = "attempt-1") => run((ctx) => (sweepLeaseInternal as any)._handler(ctx, { workflowRunId, leaseId }));
  const proceed = (workflowRunId = "attempt-1", deferrals?: number) =>
    run((ctx) => (continueInterruptedAttemptInternal as any)._handler(ctx, { workflowRunId, deferrals }));
  return { calls, run, claim, renew, report, sweep, proceed };
}

const attempt = (s: OccStore, id = "attempt-1") => s.find(id)!;
const eventsWith = (s: OccStore, prefix: string) => s.rows("runEvents").filter((event: Row) => String(event.idempotencyKey).startsWith(prefix));
const INTERRUPT = { interruption: { kind: "GRACEFUL_SHUTDOWN", reason: "SIGTERM" } };

/** A claimed, heartbeating Attempt whose lease has since expired. */
async function crashed(s: OccStore, h: ReturnType<typeof harness>, ago = { claimed: 90_000, heartbeat: 30_000 }) {
  await h.claim();
  await h.renew();
  const lease = attempt(s).lease;
  lease.claimedAt = Date.now() - ago.claimed;
  lease.heartbeatAt = Date.now() - ago.heartbeat;
  lease.expiresAt = Date.now() - 1;
}
/** The WorkOrder state the queued outcome sync leaves behind: slot cleared, blocked. */
function afterOutcomeSync(s: OccStore) {
  Object.assign(s.find("work-order-1")!, { currentExecutionRunId: undefined, state: "BLOCKED" });
}

describe("graceful interruption (SIGTERM)", () => {
  it("the lease holder records INTERRUPTED with its identity, last checkpoint and preserved workspace, once", async () => {
    const s = store(); const h = harness(s);
    await h.claim(); await h.renew();
    const response = await h.report(INTERRUPT);

    expect(response).toMatchObject({ accepted: true, interrupted: true, disposition: "INTERRUPTED" });
    expect(attempt(s)).toMatchObject({ status: "FAILED", runtimeDisposition: "INTERRUPTED", executionPhase: "TERMINAL" });
    expect(attempt(s).lease).toBeUndefined();
    const record = attempt(s).metadata.interruption;
    expect(record).toMatchObject({
      schema: "factory-attempt-interruption/v1", kind: "GRACEFUL_SHUTDOWN", disposition: "INTERRUPTED", workspace: "PRESERVED_FOR_RECOVERY",
      holder: { leaseId: "lease-a", ownerId: "service-1", workerId: "worker-1", workerSessionId: "session-1", workerGeneration: 1 },
    });
    expect(record.lastCheckpoint.lastEvent).toMatchObject({ idempotencyKey: "factory-lease:run-1:lease-a:claimed", eventType: "CHECKPOINT_CREATED" });
    const [event] = eventsWith(s, "factory-worker-interrupted:run-1:");
    expect(event.metadata).toMatchObject({ disposition: "INTERRUPTED", interruptionKind: "GRACEFUL_SHUTDOWN", workspaceCleanup: "PRESERVE_FOR_OPERATOR_INSPECTION" });
    expect(eventsWith(s, "factory-worker-lost:")).toHaveLength(0);
    expect(h.calls.scheduled.map((call) => Object.keys(call.args).sort().join())).toEqual(["eventType,summary,workflowRunId", "workflowRunId"]);
  });

  it("the interrupted holder is fenced: it cannot renew, report completion, or reclaim; no other claimant gets the Attempt", async () => {
    const s = store(); const h = harness(s);
    await h.claim();
    await h.report(INTERRUPT);

    expect(await h.renew()).toEqual({ renewed: false, reason: "attempt-not-running" });
    await expect(h.report({ terminal: { status: "COMPLETED" } })).rejects.toThrow(/active matching lease/);
    expect(await h.claim()).toEqual({ claimed: false, reason: "attempt-not-claimable" });
    expect(await h.claim({ leaseId: "lease-b" })).toEqual({ claimed: false, reason: "attempt-not-claimable" });
    expect(attempt(s)).toMatchObject({ status: "FAILED", runtimeDisposition: "INTERRUPTED" });
  });

  it("only the active lease holder can announce an interruption, and only in the typed shape", async () => {
    const s = store(); const h = harness(s);
    await h.claim();
    await expect(h.report(INTERRUPT, { leaseId: "lease-zombie" })).rejects.toThrow(/active matching lease/);
    await expect(h.report(INTERRUPT, { workerSessionId: "session-9" })).rejects.toThrow(/active matching lease/);
    await expect(h.report({ interruption: { kind: "CANCELED", reason: "x" } })).rejects.toThrow(/GRACEFUL_SHUTDOWN/);
    await expect(h.report({ ...INTERRUPT, terminal: { status: "COMPLETED" } })).rejects.toThrow(/GRACEFUL_SHUTDOWN/);
    expect(attempt(s)).toMatchObject({ status: "RUNNING" });
    expect(() => parseInterruptionPacket({ interruption: { kind: "GRACEFUL_SHUTDOWN", reason: " stop " } })).not.toThrow();
  });

  it("a recoverable publication checkpoint is never closed as interrupted (a provider write may be in flight)", async () => {
    const s = store(); const h = harness(s);
    await h.claim();
    attempt(s).factoryContinuation = { status: "PUBLICATION_AUTHORIZED" };
    expect(await h.report(INTERRUPT)).toMatchObject({ accepted: true, interrupted: false, reason: "recoverable-checkpoint-left-to-lease-expiry" });
    expect(attempt(s)).toMatchObject({ status: "RUNNING" });
    expect(attempt(s).lease.leaseId).toBe("lease-a");
    expect(h.calls.scheduled).toHaveLength(0);
  });
});

describe("crash and the lost-lease sweeper", () => {
  it("every claim arms exactly one expiry check and renewals do not arm more (no polling)", async () => {
    const s = store(); const h = harness(s);
    const first = await h.claim();
    await h.renew(); await h.renew();
    expect(h.calls.armed).toHaveLength(1);
    expect(h.calls.armed[0]).toMatchObject({ at: first.lease.expiresAt + 5_000, args: { workflowRunId: "attempt-1", leaseId: "lease-a" } });
    await h.claim(); // an identical retried claim resumes the same lease and arms nothing new
    expect(h.calls.armed).toHaveLength(1);
  });

  it("closes an expired lease without any claim: LOST, last heartbeat as the end of the interrupted portion, workspace preserved", async () => {
    const s = store(); const h = harness(s);
    attempt(s).reservedCostUsd = 5;
    await crashed(s, h);
    const { heartbeatAt, claimedAt } = attempt(s).lease;

    expect(await h.sweep()).toEqual({ swept: true, disposition: "LOST" });
    expect(attempt(s)).toMatchObject({ status: "FAILED", runtimeDisposition: "LOST" });
    expect(attempt(s).lease).toBeUndefined();
    const record = attempt(s).metadata.interruption;
    expect(record).toMatchObject({ kind: "LEASE_EXPIRED", disposition: "LOST", holder: { workerId: "worker-1", workerSessionId: "session-1", leaseId: "lease-a" } });
    expect(record.accounting).toEqual({ wallClockMs: heartbeatAt - claimedAt, costUsd: 5, costBasis: "RESERVATION_CEILING" });
    expect(record.lastCheckpoint.leaseHeartbeatAt).toBe(heartbeatAt);
    expect(eventsWith(s, "factory-worker-lost:run-1:")).toHaveLength(1);
  });

  it("is idempotent and race-safe: sweeper, claim and a second sweep close the Attempt exactly once and charge it once", async () => {
    const s = store(); const h = harness(s);
    await crashed(s, h);
    const results = await Promise.all([h.sweep(), h.claim({ leaseId: "lease-b" }), h.sweep()]);

    expect(s.conflicts).toBeGreaterThan(0);
    expect(results.filter((result: any) => result.swept === true || result.disposition === "LOST" && result.terminal === true)).not.toHaveLength(0);
    expect(eventsWith(s, "factory-worker-lost:run-1:")).toHaveLength(1);
    expect(h.calls.scheduled.filter((call) => "eventType" in call.args)).toHaveLength(1); // one outcome sync
    expect(h.calls.scheduled.filter((call) => !("eventType" in call.args))).toHaveLength(1); // one continuation decision
    const recorded = structuredClone(attempt(s).metadata.interruption);
    await h.sweep();
    expect(attempt(s).metadata.interruption).toEqual(recorded);
  });

  it("does nothing for a renewed, superseded or already-closed lease, and re-arms for the new expiry", async () => {
    const s = store(); const h = harness(s);
    await h.claim();
    expect(await h.sweep()).toEqual({ swept: false, reason: "lease-renewed" });
    expect(h.calls.armed).toHaveLength(2);
    expect(h.calls.armed[1].at).toBe(attempt(s).lease.expiresAt + 5_000);
    expect(await h.sweep("lease-other")).toEqual({ swept: false, reason: "lease-superseded" });
    attempt(s).lease.expiresAt = Date.now() - 1;
    await h.sweep();
    expect(await h.sweep()).toEqual({ swept: false, reason: "attempt-not-running" });
  });

  it("leaves a recoverable publication checkpoint to the claim path", async () => {
    const s = store(); const h = harness(s);
    await crashed(s, h);
    attempt(s).factoryContinuation = { status: "READY_TO_PUBLISH" };
    expect(await h.sweep()).toEqual({ swept: false, reason: "recoverable-checkpoint" });
    expect(attempt(s).status).toBe("RUNNING");
  });

  it("a closed verifier stops shadowing its subject so a fresh Verification Attempt can bind to it", async () => {
    const s = store(); const h = harness(s);
    await crashed(s, h);
    attempt(s).attemptPurpose = "VERIFICATION";
    await h.sweep();
    expect(attempt(s).metadata.verificationSupersededAt).toEqual(expect.any(Number));
  });

  it("the zombie that comes back after the sweep is fenced", async () => {
    const s = store(); const h = harness(s);
    await crashed(s, h);
    await h.sweep();
    expect(await h.renew()).toEqual({ renewed: false, reason: "attempt-not-running" });
    await expect(h.report({ terminal: { status: "COMPLETED" } })).rejects.toThrow(/active matching lease/);
    await expect(h.report(INTERRUPT)).rejects.toThrow(/active matching lease/);
  });
});

describe("accounting", () => {
  const lease: any = { leaseId: "l", ownerId: "o", claimedAt: 1_000, heartbeatAt: 31_000, expiresAt: 151_000 };
  it("charges a crash to the last heartbeat and a graceful stop to the stop", () => {
    expect(interruptedPortionAccounting({ kind: "LEASE_EXPIRED", lease, now: 200_000 }).wallClockMs).toBe(30_000);
    expect(interruptedPortionAccounting({ kind: "GRACEFUL_SHUTDOWN", lease, now: 61_000 }).wallClockMs).toBe(60_000);
  });
  it("prefers measured spend, falls back to the reservation ceiling, never invents a number", () => {
    const measured = interruptedPortionAccounting({ kind: "LEASE_EXPIRED", lease, now: 2, costAuthorization: { reservedCostUsd: 5, actualCost: { status: "MEASURED", usd: 1.25 } } });
    expect(measured).toMatchObject({ costUsd: 1.25, costBasis: "MEASURED" });
    expect(interruptedPortionAccounting({ kind: "LEASE_EXPIRED", lease, now: 2, costAuthorization: { reservedCostUsd: 5, actualCost: { status: "UNAVAILABLE" } } }))
      .toMatchObject({ costUsd: 5, costBasis: "RESERVATION_CEILING" });
    expect(interruptedPortionAccounting({ kind: "LEASE_EXPIRED", lease, now: 2 })).toMatchObject({ costUsd: null, costBasis: "UNAVAILABLE" });
  });
});

describe("automatic continuation after restart (policy-governed, at most once)", () => {
  it("dispatches one replacement Attempt for the same WorkOrder revision, as the system, with no human approval and no reused branch", async () => {
    const s = store(); const h = harness(s);
    await crashed(s, h); await h.sweep(); afterOutcomeSync(s);

    expect(await h.proceed()).toMatchObject({ continued: true, kind: "IMPLEMENTATION_RETRY" });
    expect(h.calls.dispatches).toHaveLength(1);
    expect(h.calls.dispatches[0]).toMatchObject({
      workOrderId: "work-order-1", actorType: "SYSTEM", actorId: "service:factory-restart-recovery",
      retryOfWorkflowRunId: "attempt-1", idempotencyKey: "restart-continuation:attempt-1", factoryDefinitionVersionId: "version-1",
    });
    expect(h.calls.dispatches[0]).not.toHaveProperty("branch");
    expect(h.calls.dispatches[0]).not.toHaveProperty("worktree");
    expect(h.calls.dispatches[0].retryReason.length).toBeGreaterThanOrEqual(10);
    expect(s.find("attempt-1")!.metadata.interruption.workspace).toBe("PRESERVED_FOR_RECOVERY");
    const replacement = s.rows("workflowRuns").find((row: Row) => row.runId === "run-2")!;
    expect(replacement.metadata.restartContinuation).toMatchObject({ ofAttemptId: "attempt-1", disposition: "LOST", kind: "IMPLEMENTATION_RETRY", attemptsUsedBefore: 1 });
    expect(replacement).not.toHaveProperty("verificationSubject"); // a recovered candidate is verified by a fresh Verification Attempt
    expect(eventsWith(s, "restart-continuation:")).toHaveLength(1);
  });

  it("is exactly once under replay and under a forced double delivery", async () => {
    const s = store(); const h = harness(s);
    await crashed(s, h); await h.sweep(); afterOutcomeSync(s);
    const results = await Promise.all([h.proceed(), h.proceed(), h.proceed()]);
    await h.proceed();

    expect(h.calls.dispatches).toHaveLength(1);
    expect(results.filter((result: any) => result.continued === true && result.replacementAttemptId)).toHaveLength(1);
    expect(s.rows("workflowRuns").filter((row: Row) => row.metadata?.restartContinuation)).toHaveLength(1);
  });

  it("waits for the WorkOrder outcome sync instead of racing it", async () => {
    const s = store(); const h = harness(s);
    await crashed(s, h); await h.sweep(); // slot still names the closed Attempt
    expect(await h.proceed()).toEqual({ continued: false, reason: "awaiting-work-order-sync" });
    expect(h.calls.scheduled.at(-1)).toMatchObject({ delay: 2_000, args: { workflowRunId: "attempt-1", deferrals: 1 } });
    expect(h.calls.dispatches).toHaveLength(0);
  });

  it("never resumes on a changed WorkOrder revision, and hands the decision to a human", async () => {
    const s = store(); const h = harness(s);
    await crashed(s, h); await h.sweep(); afterOutcomeSync(s);
    s.find("work-order-1")!.currentRevisionNumber = 2;

    expect(await h.proceed()).toEqual({ continued: false, reason: "WORK_ORDER_REVISION_CHANGED" });
    expect(h.calls.dispatches).toHaveLength(0);
    expect(eventsWith(s, "restart-continuation-denied:")[0]).toMatchObject({ eventType: "HUMAN_INTERVENTION_REQUESTED" });
    expect(s.find("work-order-1")!.requiredHumanAction).toMatch(/denied \(WORK_ORDER_REVISION_CHANGED\)/);
    expect(await h.proceed()).toMatchObject({ continued: false, reason: "decision-already-recorded" });
  });

  it("never exceeds the frozen budget: attempts, runtime and cost each stop it", async () => {
    for (const [mutate, reason] of [
      [(s: OccStore) => { s.find("version-1")!.budget.maxAttempts = 1; }, "MAX_ATTEMPTS_EXHAUSTED"],
      [(s: OccStore) => { s.find("version-1")!.budget.maxRuntimeMinutes = 0.01; }, "MAX_RUNTIME_EXHAUSTED"],
      [(s: OccStore) => { attempt(s).executionCostAuthorization = { reservedCostUsd: 10, actualCost: { status: "UNAVAILABLE" } }; }, "MAX_COST_EXHAUSTED"],
      [(s: OccStore) => { delete s.find("version-1")!.budget; }, "BUDGET_UNAVAILABLE"],
    ] as const) {
      const s = store(); const h = harness(s);
      await crashed(s, h); await h.sweep(); afterOutcomeSync(s);
      mutate(s);
      expect(await h.proceed()).toEqual({ continued: false, reason });
      expect(h.calls.dispatches).toHaveLength(0);
    }
  });

  it("never re-runs an Attempt that already produced a candidate or started publication", async () => {
    for (const mutate of [
      (s: OccStore) => { attempt(s).headSha = CANDIDATE; },
      (s: OccStore) => { attempt(s).pullRequestUrl = "https://github.com/o/r/pull/1"; },
    ]) {
      const s = store(); const h = harness(s);
      await crashed(s, h); await h.sweep(); afterOutcomeSync(s);
      mutate(s);
      expect((await h.proceed()).continued).toBe(false);
      expect(h.calls.dispatches).toHaveLength(0);
    }
  });

  it("a graceful interruption is continued the same way, and an operator cancellation never is", async () => {
    const graceful = store(); const g = harness(graceful);
    await g.claim(); await g.report(INTERRUPT); afterOutcomeSync(graceful);
    expect(await g.proceed()).toMatchObject({ continued: true });
    expect(graceful.rows("workflowRuns").find((row: Row) => row.runId === "run-2")!.metadata.restartContinuation)
      .toMatchObject({ disposition: "INTERRUPTED", interruptionKind: "GRACEFUL_SHUTDOWN" });

    const canceled = store(); const c = harness(canceled);
    await crashed(canceled, c); await c.sweep(); afterOutcomeSync(canceled);
    attempt(canceled).cancellationRequestedAt = Date.now();
    expect(await c.proceed()).toEqual({ continued: false, reason: "CANCELLATION_REQUESTED" });
  });
});

describe("evaluateAutomaticContinuation", () => {
  const interrupted = (extra: Record<string, unknown> = {}) => ({
    _id: "a1", status: "FAILED", runtimeDisposition: "LOST", attemptPurpose: "IMPLEMENTATION", workOrderRevisionNumber: 1, startedAt: 1,
    metadata: { interruption: { accounting: { wallClockMs: 60_000, costUsd: 1, costBasis: "RESERVATION_CEILING" } } }, ...extra });
  const workOrder = { currentRevisionNumber: 1, state: "BLOCKED", currentExecutionRunId: undefined, verificationContractDigest: "sha256:x" };
  const base = (extra: Record<string, unknown> = {}) => ({ prior: interrupted(), workOrder, attempts: [interrupted()], budget: BUDGET, now: 10, ...extra }) as any;

  it("allows one continuation and refuses a second automatic one in the same lineage", () => {
    expect(evaluateAutomaticContinuation(base())).toMatchObject({ allowed: true, kind: "IMPLEMENTATION_RETRY", attemptsUsed: 1 });
    const replacement = interrupted({ _id: "a2", startedAt: 2, metadata: { retryOfWorkflowRunId: "a1", restartContinuation: { ofAttemptId: "a1" } } });
    const secondInterruption = interrupted({ _id: "a2", startedAt: 2, metadata: { retryOfWorkflowRunId: "a1", restartContinuation: { ofAttemptId: "a1" }, interruption: { accounting: { wallClockMs: 1, costUsd: 0 } } } });
    expect(evaluateAutomaticContinuation(base({ attempts: [interrupted(), replacement] })))
      .toEqual({ allowed: false, reason: "ALREADY_CONTINUED" });
    expect(evaluateAutomaticContinuation(base({ prior: secondInterruption, attempts: [interrupted(), secondInterruption] })))
      .toEqual({ allowed: false, reason: "AUTOMATIC_CONTINUATION_LIMIT" });
  });

  it("counts each Attempt's time and spend once, from the interruption record", () => {
    const earlier = (minutes: number) => interrupted({ _id: "a0", startedAt: 0, metadata: { interruption: { accounting: { wallClockMs: minutes * 60_000, costUsd: 0 } } } });
    expect(evaluateAutomaticContinuation(base({ attempts: [earlier(30), interrupted()] })))
      .toEqual({ allowed: true, kind: "IMPLEMENTATION_RETRY", attemptsUsed: 2, consumedRuntimeMs: 31 * 60_000, consumedCostUsd: 0 });
    expect(evaluateAutomaticContinuation(base({ attempts: [earlier(59), interrupted()] })))
      .toEqual({ allowed: false, reason: "MAX_RUNTIME_EXHAUSTED" });
  });

  describe("verification re-bind", () => {
    const binding = { sourceAttemptId: "src", verificationSubjectDigest: "d1", verificationSubject: { candidateSha: CANDIDATE } };
    const verifier = interrupted({ _id: "v1", attemptPurpose: "VERIFICATION", verificationAttemptBinding: binding });
    const source = { _id: "src", status: "COMPLETED", attemptPurpose: "IMPLEMENTATION", workOrderRevisionNumber: 1, headSha: CANDIDATE,
      verificationContractDigest: "sha256:x", verificationSubject: { digest: "d1", candidateSha: CANDIDATE }, candidateReadyAt: 5, startedAt: 1 };
    const verification = (extra: Record<string, unknown> = {}) => base({ prior: verifier, attempts: [verifier, source], verificationSource: source, currentCandidateSourceId: "src", ...extra });

    it("re-binds to the exact same candidate", () => {
      expect(evaluateAutomaticContinuation(verification())).toMatchObject({ allowed: true, kind: "VERIFICATION_REBIND" });
    });
    it("refuses a candidate that changed, was superseded by a newer candidate, or whose contract or revision changed", () => {
      expect(evaluateAutomaticContinuation(verification({ verificationSource: { ...source, headSha: "d".repeat(40) } })))
        .toEqual({ allowed: false, reason: "VERIFICATION_CANDIDATE_STALE" });
      expect(evaluateAutomaticContinuation(verification({ verificationSource: { ...source, verificationSubject: { digest: "d2", candidateSha: CANDIDATE } } })))
        .toEqual({ allowed: false, reason: "VERIFICATION_CANDIDATE_STALE" });
      expect(evaluateAutomaticContinuation(verification({ currentCandidateSourceId: "newer" })))
        .toEqual({ allowed: false, reason: "VERIFICATION_SOURCE_NOT_CURRENT" });
      expect(evaluateAutomaticContinuation(verification({ verificationSource: { ...source, verificationContractDigest: "sha256:other" } })))
        .toEqual({ allowed: false, reason: "VERIFICATION_SOURCE_NOT_CURRENT" });
      expect(evaluateAutomaticContinuation(verification({ workOrder: { ...workOrder, currentRevisionNumber: 2 } })))
        .toEqual({ allowed: false, reason: "WORK_ORDER_REVISION_CHANGED" });
      expect(evaluateAutomaticContinuation(verification({ prior: interrupted({ ...verifier, verificationAttemptBinding: undefined }) })))
        .toEqual({ allowed: false, reason: "VERIFICATION_BINDING_MISSING" });
    });
    it("a verifier whose own producer is paused awaiting verification is still current", () => {
      const paused = { ...source, status: "PAUSED" };
      expect(evaluateAutomaticContinuation(verification({ attempts: [verifier, paused], verificationSource: paused }))).toMatchObject({ allowed: true });
    });
  });

  describe("continuation through the real handler for a verifier", () => {
    function verifierStore() {
      const s = store();
      const subject = { digest: "d1", candidateSha: CANDIDATE };
      s.tables.workflowRuns.push(
        { _id: "src", runId: "run-src", tenantId: "tenant-1", projectId: "project-1", workOrderId: "work-order-1", status: "COMPLETED", attemptPurpose: "IMPLEMENTATION",
          workOrderRevisionNumber: 1, headSha: CANDIDATE, verificationContractDigest: "sha256:x", verificationSubject: subject, candidateReadyAt: 5, startedAt: 1, steps: [] },
        { _id: "ver", runId: "run-ver", tenantId: "tenant-1", projectId: "project-1", workOrderId: "work-order-1", status: "FAILED", attemptPurpose: "VERIFICATION",
          runtimeDisposition: "LOST", workOrderRevisionNumber: 1, factoryDefinitionVersionId: "version-1", startedAt: 20, steps: [],
          verificationAttemptBinding: { sourceAttemptId: "src", verificationSubjectDigest: "d1", verificationSubject: subject },
          metadata: { interruption: { accounting: { wallClockMs: 1000, costUsd: 0, costBasis: "UNAVAILABLE" } } } },
      );
      s.tables.workflowRuns[0].status = "COMPLETED"; s.tables.workflowRuns[0].startedAt = 0;
      Object.assign(s.find("work-order-1")!, { currentExecutionRunId: undefined, state: "BLOCKED", verificationContractDigest: "sha256:x" });
      return s;
    }
    it("re-binds exactly once to the same candidate, and not at all when the candidate moved", async () => {
      const s = verifierStore(); const h = harness(s);
      expect(await h.proceed("ver")).toMatchObject({ continued: true, kind: "VERIFICATION_REBIND" });
      expect(await h.proceed("ver")).toMatchObject({ reason: "decision-already-recorded" });
      expect(h.calls.rebinds).toEqual([expect.objectContaining({ priorAttemptId: "ver" })]);
      expect(h.calls.dispatches).toHaveLength(0); // the candidate is never rebuilt, only re-verified

      const moved = verifierStore(); const m = harness(moved);
      moved.find("src")!.headSha = "e".repeat(40);
      expect(await m.proceed("ver")).toEqual({ continued: false, reason: "VERIFICATION_CANDIDATE_STALE" });
      expect(m.calls.rebinds).toHaveLength(0);
    });
  });
});
