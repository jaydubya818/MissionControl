import { canonicalHash } from "@mission-control/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CodexV1ExecutorAdapter } from "../codexExecutorAdapter.js";
import { ConvexActions } from "../convexCalls.js";
import { FactoryAttemptWorker } from "../factoryAttemptWorker.js";
import { MissionPlanningWorker } from "../missionPlanningWorker.js";
import { FakeSandboxCredentialBroker } from "../sandboxCredentials.js";
import { ValidatorHandoffDispatcher } from "../validatorHandoffDispatcher.js";
import { executionManifest, profile } from "./fixtures/remoteWorkerFixture.js";

// Regression tests for the sticky poll-error observability defect: a failed poll followed by a
// complete idle success must clear only the CURRENT poll error, keep its history, and leave run,
// cleanup, dispatch and delivery failures (and all counters) untouched. Synthetic data only.

const scope = { projectId: "project-1", repositoryId: "repository-1" };
const T0 = Date.UTC(2026, 11, 16, 12, 0, 0);

beforeEach(() => {
  vi.stubEnv("MISSION_CONTROL_SERVICE_COMMAND_SECRET", "poll-health-test-secret");
  vi.stubEnv("MISSION_CONTROL_SERVICE_ID", "orchestration-server");
  vi.stubEnv("FACTORY_IDLE_POLL_MAX_MS", "60000");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function assertNoSensitiveFields(status: unknown) {
  const json = JSON.stringify(status);
  for (const key of ["payloadJson", "signature", "envelope", "poll-health-test-secret"]) expect(json).not.toContain(key);
}

// ---------------------------------------------------------------- validator handoff dispatcher
const SHA = "b".repeat(40);
const handoff = {
  workOrderId: "wo-2", missionId: "mission-1", predecessorWorkOrderId: "wo-1", expectedCandidateSha: SHA,
  candidateAttemptId: "source-1", validatorRevisionNumber: 2, verificationContractDigest: "sha256:v",
  factoryDefinitionVersionId: "ver-1",
};

describe("ValidatorHandoffDispatcher poll health", () => {
  it("recovers the current poll error after a failed discovery followed by an idle (empty) success, keeping history", async () => {
    let now = T0;
    let fail = true;
    const client = { action: vi.fn(async (name: string) => {
      if (name !== ConvexActions.serviceCommands.listValidatorHandoffs) throw new Error("unexpected action");
      if (fail) throw new Error("fetch failed");
      return { eligible: [], skipped: [], scanned: 0 };
    }) };
    const dispatcher = new ValidatorHandoffDispatcher(client as any, true, scope, undefined, 15_000, () => now);

    await dispatcher.tick();
    let status = dispatcher.status();
    expect(status.poll).toMatchObject({ lastStartedAt: T0, lastFailedAt: T0, lastSucceededAt: null, consecutiveFailures: 1,
      currentError: { stage: "DISCOVERY", code: "TRANSPORT_FAILED" }, freshness: "FAILING" });
    expect(status.poll.lastFailure).toEqual({ at: T0, stage: "DISCOVERY", code: "TRANSPORT_FAILED", denialCode: null });
    expect(status.failedCount).toBe(0); // a discovery failure is not a dispatch failure (unchanged)

    now += 30_000;
    await dispatcher.tick();
    status = dispatcher.status();
    expect(status.poll).toMatchObject({ consecutiveFailures: 2, currentError: { code: "TRANSPORT_FAILED" }, lastFailedAt: T0 + 30_000 });

    now += 60_000;
    fail = false;
    expect(await dispatcher.tick()).toEqual({ dispatched: 0 });
    status = dispatcher.status();
    expect(status.poll).toMatchObject({
      lastSucceededAt: T0 + 90_000, consecutiveFailures: 0, currentError: null, freshness: "FRESH",
      lastFailedAt: T0 + 30_000, lastFailure: { at: T0 + 30_000, stage: "DISCOVERY", code: "TRANSPORT_FAILED", denialCode: null }, totalFailures: 2,
    });
    expect(status).toMatchObject({ dispatchedCount: 0, duplicateCount: 0, failedCount: 0 });
    assertNoSensitiveFields(status);
  });

  it("keeps a refused dispatch as a separate dispatch error while the discovery poll itself succeeds", async () => {
    const now = T0;
    const client = { action: vi.fn(async (name: string) => {
      if (name === ConvexActions.serviceCommands.listValidatorHandoffs) return { eligible: [handoff], skipped: [], scanned: 1 };
      throw new Error("Candidate is ready, but no active Verification Factory is configured.");
    }) };
    const dispatcher = new ValidatorHandoffDispatcher(client as any, true, scope, undefined, 15_000, () => now);
    await dispatcher.tick();
    const status = dispatcher.status();
    expect(status.poll).toMatchObject({ lastSucceededAt: T0, currentError: null, consecutiveFailures: 0, freshness: "FRESH" });
    expect(status.operationalErrors.dispatch).toEqual({ code: "DISPATCH_REFUSED", subjectId: "wo-2", at: T0, count: 1 });
    expect(status.discovery).toEqual({ outcome: "ELIGIBLE", eligibleCount: 1, at: T0 });
    expect(status.failedCount).toBe(1);
    expect(status.lastError).toMatch(/no active Verification Factory/); // legacy field unchanged
  });

  it("reports STALE when the last successful poll is older than the idle ceiling plus request budget", async () => {
    let now = T0;
    const client = { action: vi.fn(async () => ({ eligible: [], skipped: [], scanned: 0 })) };
    const dispatcher = new ValidatorHandoffDispatcher(client as any, true, scope, undefined, 15_000, () => now);
    expect(dispatcher.status().poll.freshness).toBe("NEVER_SUCCEEDED");
    await dispatcher.tick();
    const staleAfterMs = dispatcher.status().poll.staleAfterMs;
    expect(staleAfterMs).toBe(60_000 + 15_000 + 60_000);
    now += staleAfterMs;
    expect(dispatcher.status().poll.freshness).toBe("FRESH");
    now += 1;
    expect(dispatcher.status().poll.freshness).toBe("STALE");
  });

  it("keeps no failure text in poll history, only a bounded code", async () => {
    const client = { action: vi.fn(async () => { throw new Error("x".repeat(5_000)); }) };
    const dispatcher = new ValidatorHandoffDispatcher(client as any, true, scope, undefined, 15_000, () => T0);
    await dispatcher.tick();
    const poll = dispatcher.status().poll;
    expect(poll.currentError).toEqual({ at: T0, stage: "DISCOVERY", code: "UNCLASSIFIED", denialCode: null });
    expect(JSON.stringify(poll)).not.toContain("xxxx");
  });
});

// ---------------------------------------------------------------- mission planning worker
const identity = { workerId: "planning-worker-1", sessionId: "session-1" };

describe("MissionPlanningWorker poll health", () => {
  it("clears the current poll error after a failed claim followed by an idle (nothing claimed) success", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    let fail = true;
    const client = { action: vi.fn(async (name: string) => {
      if (name !== ConvexActions.serviceCommands.claimMissionPlanningRun) throw new Error("unexpected action");
      if (fail) throw new Error("Service command denied (signature-invalid).");
      return { claimed: false, reason: "NO_CLAIMABLE_PLANNING_RUN" };
    }) };
    const worker = new MissionPlanningWorker(client as any, {} as any, true, scope, identity, 15_000);
    await worker.tick();
    expect(worker.status().poll).toMatchObject({ consecutiveFailures: 1, currentError: { stage: "CLAIM", ...{ code: "SERVICE_COMMAND_DENIED", denialCode: "signature-invalid" } }, freshness: "FAILING" });

    vi.setSystemTime(T0 + 60_000);
    fail = false;
    await worker.tick();
    const status = worker.status();
    expect(status.poll).toMatchObject({
      lastSucceededAt: T0 + 60_000, consecutiveFailures: 0, currentError: null, freshness: "FRESH",
      lastFailure: { at: T0, stage: "CLAIM", ...{ code: "SERVICE_COMMAND_DENIED", denialCode: "signature-invalid" } },
    });
    expect(status.readiness).toEqual({ state: "IDLE", blockerCode: null, at: T0 + 60_000 });
    expect(status).toMatchObject({ completedCount: 0, failedCount: 0 });
    assertNoSensitiveFields(status);
  });

  it("does not count a skipped poll (shared slot unavailable) as success and leaves the current error in place", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    let slotAvailable = true;
    const client = { action: vi.fn(async () => { throw new Error("fetch failed"); }) };
    const worker = new MissionPlanningWorker(client as any, {} as any, true, scope, identity, 15_000,
      () => (slotAvailable ? () => undefined : null));
    await worker.tick();
    expect(worker.status().poll.currentError).toMatchObject({ stage: "CLAIM", code: "TRANSPORT_FAILED" });

    vi.setSystemTime(T0 + 60_000);
    slotAvailable = false;
    await worker.tick();
    const status = worker.status();
    expect(client.action).toHaveBeenCalledTimes(1); // the skipped poll made no request
    expect(status.poll).toMatchObject({
      lastSkippedAt: T0 + 60_000, lastSkipCode: "SHARED_SLOT_UNAVAILABLE",
      lastSucceededAt: null, currentError: { code: "TRANSPORT_FAILED" }, consecutiveFailures: 1, freshness: "FAILING",
    });
  });

  it("keeps a failed planning run as a separate run error and counter; a later idle poll does not erase it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    let claimed = false;
    const client = { action: vi.fn(async (name: string) => {
      if (name === ConvexActions.serviceCommands.claimMissionPlanningRun) {
        if (claimed) return { claimed: false, reason: "NO_CLAIMABLE_PLANNING_RUN" };
        claimed = true;
        // Incomplete synthetic run: fails the frozen execution-profile check before any filesystem work.
        return { claimed: true, run: { _id: "planning-run-1" }, host: { checkoutRoot: "/nonexistent-isolated-checkout" } };
      }
      if (name === ConvexActions.serviceCommands.reportMissionPlanningRun) return { accepted: true };
      throw new Error("unexpected action " + name);
    }) };
    const worker = new MissionPlanningWorker(client as any, {} as any, true, scope, identity, 15_000);
    await worker.tick();
    await vi.waitFor(() => expect(worker.status().failedCount).toBe(1));
    const afterRun = worker.status();
    expect(afterRun.poll).toMatchObject({ lastSucceededAt: T0, currentError: null });
    expect(afterRun.operationalErrors.run).toMatchObject({ count: 1 });
    const runError = afterRun.lastError;
    expect(afterRun.operationalErrors.run).toMatchObject({ code: "UNCLASSIFIED", subjectId: "planning-run-1" });
    const runAt = afterRun.operationalErrors.run!.at; // vi.waitFor advances the faked clock in small steps
    expect(runAt).toBeGreaterThanOrEqual(T0);
    expect(runAt).toBeLessThan(T0 + 60_000);

    vi.setSystemTime(T0 + 60_000);
    await worker.tick();
    const status = worker.status();
    expect(status.poll).toMatchObject({ lastSucceededAt: T0 + 60_000, currentError: null });
    expect(status.operationalErrors.run).toEqual({ code: "UNCLASSIFIED", subjectId: "planning-run-1", at: runAt, count: 1 });
    expect(status.lastError).toBe(runError); // legacy field unchanged
    expect(status).toMatchObject({ completedCount: 0, failedCount: 1 });
  });
});

// ---------------------------------------------------------------- factory attempt worker
function factoryDeps() {
  return {
    loadGithubAppPrivateKey: () => "",
    getGithubAppId: () => "",
    createSandboxCredentialBroker: () => new FakeSandboxCredentialBroker(),
  } as any;
}
function orphanCandidate() {
  return {
    attemptLeaseCurrent: false,
    allocation: { provider: "unregistered-provider", resourceName: "sbx-orphan-1", state: "RUNNING", createdAt: 1, workflowRunId: "wf-orphan" },
  };
}
function remoteRun() {
  const selected = profile();
  const manifest = executionManifest(selected, "a".repeat(40), "/nonexistent-isolated-checkout/.mission-control/worktrees/x");
  return {
    _id: "workflow-run-remote", runId: "factory-run-remote", projectId: scope.projectId, repositoryId: scope.repositoryId,
    factoryDefinitionVersionId: "factory-version-1", executionManifestDigest: `sha256:${canonicalHash(manifest)}`,
    executionManifest: manifest, executorAdapter: "codex", executorVersion: "v1", status: "PENDING",
  };
}
function newFactoryWorker(client: any) {
  return new FactoryAttemptWorker(client, new CodexV1ExecutorAdapter(), true, 15_000, factoryDeps(), scope,
    { workerId: "worker-1", sessionId: "session-1", maxConcurrentRuns: 1 });
}

describe("FactoryAttemptWorker poll health", () => {
  it("fails the poll before discovery when reconciliation is rejected, then recovers on an idle success with history", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    let rejectReconcile = true;
    const client = {
      query: vi.fn(async () => []),
      action: vi.fn(async (name: string) => {
        if (name === ConvexActions.serviceCommands.listFactorySandboxReconcileCandidates) {
          if (rejectReconcile) throw new Error("Service command denied (signature-invalid).");
          return [];
        }
        throw new Error("unexpected action " + name);
      }),
    };
    const worker = newFactoryWorker(client);
    await worker.tick();
    expect(client.query).not.toHaveBeenCalled(); // no discovery after failed reconciliation
    expect(worker.status().poll).toMatchObject({ consecutiveFailures: 1, currentError: { stage: "RECONCILIATION", ...{ code: "SERVICE_COMMAND_DENIED", denialCode: "signature-invalid" } }, freshness: "FAILING" });

    // Next poll inside the existing 60 s reconcile throttle: discovery only. Reconciliation is still unresolved,
    // so this is NOT recovery: the poll error stays current and the degradation is reported.
    vi.setSystemTime(T0 + 30_000);
    rejectReconcile = false;
    await worker.tick();
    expect(client.query).toHaveBeenCalledTimes(2);
    let status = worker.status();
    expect(status.poll).toMatchObject({ lastSucceededAt: null, lastCommunicatedAt: T0 + 30_000, consecutiveFailures: 1,
      currentError: { stage: "RECONCILIATION", ...{ code: "SERVICE_COMMAND_DENIED", denialCode: "signature-invalid" } }, currentDegradation: "RECONCILIATION_UNRESOLVED", freshness: "FAILING" });
    expect(status.reconciliation).toMatchObject({ state: "FAILED", lastAttemptAt: T0, nextEligibleAt: T0 + 60_000 });
    expect(status).toMatchObject({ completedCount: 0, failedCount: 0, activeRunIds: [] });

    // After the throttle, reconciliation is retried and succeeds; still a complete poll.
    vi.setSystemTime(T0 + 91_000);
    await worker.tick();
    status = worker.status();
    expect(client.action).toHaveBeenCalledTimes(2);
    expect(status.poll).toMatchObject({ lastSucceededAt: T0 + 91_000, currentError: null, currentDegradation: null, freshness: "FRESH", totalFailures: 1,
      lastFailure: { at: T0, stage: "RECONCILIATION", ...{ code: "SERVICE_COMMAND_DENIED", denialCode: "signature-invalid" } } });
    expect(status.reconciliation).toMatchObject({ state: "SUCCEEDED", lastSucceededAt: T0 + 91_000, lastFailedAt: T0 });
    assertNoSensitiveFields(status);
  });

  it("keeps cleanup and remote-dispatch-block errors separate from a successful discovery poll", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    const run = remoteRun();
    const client = {
      query: vi.fn(async (_q: unknown, args: any) => (args.status === "PENDING" ? [run] : [])),
      action: vi.fn(async (name: string) => {
        if (name === ConvexActions.serviceCommands.listFactorySandboxReconcileCandidates) return [orphanCandidate()];
        throw new Error("unexpected action " + name);
      }),
    };
    const worker = newFactoryWorker(client);
    await worker.tick();
    const status = worker.status();
    expect(status.cleanupHealth).toMatchObject({ failed: 1 });
    // Discovery completed but cleanup is incomplete: communication is fresh, the poll is DEGRADED, not succeeded.
    expect(status.poll).toMatchObject({ lastSucceededAt: null, lastCommunicatedAt: T0, currentError: null,
      currentDegradation: "CLEANUP_INCOMPLETE", freshness: "DEGRADED" });
    expect(status.reconciliation).toMatchObject({ state: "INCOMPLETE", failedResources: 1, lastIncompleteAt: T0 });
    expect(status.operationalErrors.cleanup).toEqual({ code: "CLEANUP_RESOURCES_FAILED", subjectId: null, at: T0, count: 1 });
    expect(status.operationalErrors.dispatch).toEqual({ code: "REMOTE_DISPATCH_BLOCKED_CLEANUP_UNHEALTHY", subjectId: "workflow-run-remote", at: T0, count: 1 });
    expect(status.lastError).toBe("Remote sandbox dispatch is blocked while orphan cleanup is unhealthy."); // legacy field unchanged
    expect(status.activeRunIds).toEqual([]); // the control still blocks dispatch
    expect(status).toMatchObject({ completedCount: 0, failedCount: 0 });
  });

  it("keeps a failed Attempt as a run error and counter; a later idle poll clears only the poll error", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    const run = remoteRun();
    let listed = false;
    const client = {
      query: vi.fn(async (_q: unknown, args: any) => {
        if (args.status !== "PENDING" || listed) return [];
        listed = true;
        return [run];
      }),
      action: vi.fn(async (name: string) => {
        if (name === ConvexActions.serviceCommands.listFactorySandboxReconcileCandidates) return [];
        if (name === ConvexActions.serviceCommands.claimFactoryAttempt) throw new Error("socket hang up");
        throw new Error("unexpected action " + name);
      }),
    };
    const worker = newFactoryWorker(client);
    await worker.tick();
    await vi.waitFor(() => expect(worker.status().failedCount).toBe(1));
    const recorded = worker.status().operationalErrors.run!;
    expect(recorded).toMatchObject({ code: "TRANSPORT_FAILED", subjectId: "workflow-run-remote", count: 1 });
    expect(recorded.at).toBeGreaterThanOrEqual(T0);
    expect(recorded.at).toBeLessThan(T0 + 30_000);

    vi.setSystemTime(T0 + 30_000);
    await worker.tick();
    const status = worker.status();
    expect(status.poll).toMatchObject({ lastSucceededAt: T0 + 30_000, currentError: null });
    expect(status.operationalErrors.run).toEqual({ code: "TRANSPORT_FAILED", subjectId: "workflow-run-remote", at: recorded.at, count: 1 });
    expect(status.lastError).toBe("socket hang up"); // legacy field unchanged
    expect(status).toMatchObject({ completedCount: 0, failedCount: 1 });
  });
});
