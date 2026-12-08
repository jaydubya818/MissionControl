import { describe, expect, it } from "vitest";
import {
  DRILL_STEPS, drillRefusal, evaluateDrill, interventionEntry, parseDrillArguments, pickExecutionLogs, planDrill, projectRow, summarizeInterventions,
} from "./lib/reliability-drill.mjs";
import { runDrill } from "./reliability-drill.mjs";

const T0 = 1_000_000;
const EXPIRY = T0 + 100_000;
const target = { attemptId: "run-doc-1", runId: "factory-attempt-1", leaseId: "lease-a", leaseExpiresAt: EXPIRY };

/** A complete, correct recovery as the control plane records it. */
function passingBundle() {
  const before = {
    workflowRuns: [{ _id: "run-doc-1", runId: "factory-attempt-1", status: "RUNNING", workOrderId: "wo-1",
      lease: { leaseId: "lease-a", workerId: "worker-1", workerSessionId: "s1", workerGeneration: 1, heartbeatAt: T0 - 5_000, expiresAt: EXPIRY } }],
    runArtifacts: [{ _id: "art-1", workflowRunId: "run-doc-1", contentHash: "sha256:aa", _creationTime: T0 - 10_000 }],
    runEvents: [], serviceCommandReceipts: [], workOrderEvents: [],
  };
  const after = {
    workflowRuns: [
      { _id: "run-doc-1", runId: "factory-attempt-1", status: "FAILED", runtimeDisposition: "LOST", workOrderId: "wo-1", completedAt: EXPIRY + 4_000 },
      { _id: "run-doc-2", runId: "factory-attempt-2", status: "COMPLETED", attemptPurpose: "IMPLEMENTATION", workOrderId: "wo-1",
        _creationTime: EXPIRY + 9_000, metadata: { retryOfWorkflowRunId: "run-doc-1" } },
      { _id: "run-doc-3", runId: "factory-verify-1", status: "COMPLETED", attemptPurpose: "VERIFICATION", _creationTime: EXPIRY + 60_000,
        verificationAttemptBinding: { sourceAttemptId: "run-doc-2", verificationSubjectDigest: "sha256:new" } },
    ],
    runArtifacts: [{ _id: "art-1", workflowRunId: "run-doc-1", contentHash: "sha256:aa", _creationTime: T0 - 10_000 }],
    runEvents: [
      { _id: "ev-claim-1", workflowRunId: "run-doc-1", idempotencyKey: "factory-lease:factory-attempt-1:lease-a:claimed", actor: "service:factory-control-plane", _creationTime: T0 - 20_000 },
      { _id: "ev-lost", workflowRunId: "run-doc-1", idempotencyKey: "factory-worker-lost:factory-attempt-1:lease-a", eventType: "RUN_FAILED",
        errorCategory: "FACTORY_WORKER_LOST", actor: "service:factory-control-plane", _creationTime: EXPIRY + 4_000,
        metadata: { priorLeaseId: "lease-a", workspaceCleanup: "PRESERVE_FOR_OPERATOR_INSPECTION" } },
      { _id: "ev-claim-2", workflowRunId: "run-doc-2", idempotencyKey: "factory-lease:factory-attempt-2:lease-b:claimed", _creationTime: EXPIRY + 10_000 },
    ],
    serviceCommandReceipts: [
      { _id: "rc-1", workflowRunId: "run-doc-1", capability: "attempts.renew", status: "SUCCEEDED", receivedAt: T0 - 1_000 },
      { _id: "rc-2", workflowRunId: "run-doc-1", capability: "attempts.report", status: "DENIED", receivedAt: EXPIRY + 5_000 },
    ],
    workOrderEvents: [{ _id: "woe-1", eventType: "RUN_RETRIED", actorType: "SYSTEM", actorId: "factory", metadata: { retryOfWorkflowRunId: "run-doc-1" } }],
  };
  return { target, injectedAt: T0, before, after, interventions: [] };
}

describe("evaluateDrill", () => {
  it("passes a complete recovery and reports execution IDs and a zero intervention counter", () => {
    const result = evaluateDrill(passingBundle());
    expect(result.failed).toEqual([]);
    expect(result.verdict).toBe("PASS");
    expect(result.interventions.humanInterventions).toBe(0);
    expect(result.executionIds).toMatchObject({ attemptId: "run-doc-1", leaseId: "lease-a", retryRunId: "factory-attempt-2", verificationAttemptId: "run-doc-3" });
    expect(result.detectionLatencyMs).toBe(4_000);
  });

  it("an empty capture can never pass", () => {
    const result = evaluateDrill({ target, injectedAt: T0, before: {}, after: {} });
    expect(result.verdict).toBe("FAIL");
    expect(result.failed).toEqual(expect.arrayContaining(["baseline", "detect", "recover", "retry", "fresh-verification"]));
  });

  it.each([
    ["premature steal (closed before the lease could expire)", (b) => { b.after.workflowRuns[0].completedAt = EXPIRY - 1; }, "detect"],
    ["Attempt handed to a new executor (second claim event on the target)", (b) => {
      b.after.runEvents.push({ _id: "ev-claim-x", workflowRunId: "run-doc-1", idempotencyKey: "factory-lease:factory-attempt-1:lease-z:claimed", _creationTime: EXPIRY + 1 });
    }, "duplicate-protection"],
    ["a late report accepted after expiry", (b) => { b.after.serviceCommandReceipts[1].status = "SUCCEEDED"; }, "duplicate-protection"],
    ["worker-authored event after expiry", (b) => {
      b.after.runEvents.push({ _id: "ev-late", workflowRunId: "run-doc-1", idempotencyKey: "factory:x:1", actor: "worker", _creationTime: EXPIRY + 2 });
    }, "duplicate-protection"],
    ["artifact written after expiry", (b) => { b.after.runArtifacts.push({ _id: "art-late", workflowRunId: "run-doc-1", _creationTime: EXPIRY + 3 }); }, "duplicate-protection"],
    ["not closed as LOST", (b) => { b.after.workflowRuns[0].runtimeDisposition = "CANCELED"; }, "recover"],
    ["lease still held after recovery", (b) => { b.after.workflowRuns[0].lease = { leaseId: "lease-a" }; }, "recover"],
    ["no retry Attempt", (b) => { b.after.workflowRuns.splice(1, 1); }, "retry"],
    ["retry reuses the old lease", (b) => { b.after.runEvents[2].idempotencyKey = "factory-lease:factory-attempt-1:lease-a:claimed"; }, "retry"],
    ["artifact removed", (b) => { b.after.runArtifacts = []; }, "artifact-preservation"],
    ["artifact content changed", (b) => { b.after.runArtifacts[0].contentHash = "sha256:bb"; }, "artifact-preservation"],
    ["workspace not preserved", (b) => { b.after.runEvents[1].metadata.workspaceCleanup = "DELETE"; }, "artifact-preservation"],
    ["verification predates the drill (stale)", (b) => { b.before.workflowRuns.push({ _id: "run-doc-3", status: "COMPLETED" }); }, "fresh-verification"],
    ["verification not complete", (b) => { b.after.workflowRuns[2].status = "RUNNING"; }, "fresh-verification"],
    ["worker kept renewing after the signal", (b) => { b.after.workflowRuns[0].lease = { leaseId: "lease-a", heartbeatAt: T0 + 60_000 }; }, "interrupt"],
  ])("fails when %s", (_name, mutate, expected) => {
    const bundle = passingBundle();
    mutate(bundle);
    const result = evaluateDrill(bundle);
    expect(result.verdict).toBe("FAIL");
    expect(result.failed).toContain(expected);
  });

  it("passes a graceful SIGTERM recovery closed before lease expiry, with an automatic (SYSTEM) continuation and zero interventions", () => {
    const bundle = passingBundle();
    const closedAt = T0 + 3_000; // long before EXPIRY
    Object.assign(bundle.after.workflowRuns[0], { runtimeDisposition: "INTERRUPTED", completedAt: closedAt,
      metadata: { interruption: { kind: "GRACEFUL_SHUTDOWN", holder: { leaseId: "lease-a" }, lastCheckpoint: { eventsObserved: 3 }, workspace: "PRESERVED_FOR_RECOVERY" } } });
    Object.assign(bundle.after.runEvents[1], { idempotencyKey: "factory-worker-interrupted:factory-attempt-1:lease-a", _creationTime: closedAt });
    bundle.after.workflowRuns[1]._creationTime = closedAt + 1_000;
    bundle.after.runEvents.push({ _id: "ev-cont", workflowRunId: "run-doc-1", idempotencyKey: "restart-continuation:run-doc-1",
      actor: "service:factory-restart-recovery", _creationTime: closedAt + 500 });
    const result = evaluateDrill(bundle);
    expect(result.failed).toEqual([]);
    expect(result.interventions.humanInterventions).toBe(0);
    // ...and a worker report accepted after the closure is still a duplicate-execution failure.
    bundle.after.serviceCommandReceipts[1] = { _id: "rc-3", workflowRunId: "run-doc-1", capability: "attempts.report", status: "SUCCEEDED", receivedAt: closedAt + 10 };
    expect(evaluateDrill(bundle).failed).toContain("duplicate-protection");
  });

  it("a graceful interruption without its holder and last-checkpoint record does not pass recovery", () => {
    const bundle = passingBundle();
    Object.assign(bundle.after.workflowRuns[0], { runtimeDisposition: "INTERRUPTED", completedAt: T0 + 3_000, metadata: { interruption: { holder: { leaseId: "other" } } } });
    bundle.after.runEvents[1].idempotencyKey = "factory-worker-interrupted:factory-attempt-1:lease-a";
    expect(evaluateDrill(bundle).failed).toContain("recover");
  });

  it("derives a human intervention from a HUMAN-initiated retry even when the ledger is empty, and does not double count", () => {
    const bundle = passingBundle();
    bundle.after.workOrderEvents[0].actorType = "HUMAN";
    bundle.after.workOrderEvents[0].actorId = "operator-1";
    const derived = evaluateDrill(bundle);
    expect(derived.interventions).toMatchObject({ humanInterventions: 1, derivedFromRecords: 1 });
    bundle.interventions = [interventionEntry({ kind: "MANUAL_RETRY", reason: "clicked retry" })];
    expect(evaluateDrill(bundle).interventions).toMatchObject({ humanInterventions: 1, derivedFromRecords: 0 });
  });

  it("counts human interventions separately from planned approval gates and supervisor restarts", () => {
    const bundle = passingBundle();
    bundle.interventions = [
      interventionEntry({ kind: "MANUAL_WORKER_RESTART", reason: "relaunched worker" }),
      interventionEntry({ kind: "APPROVAL_GATE", reason: "plan approval" }),
      interventionEntry({ kind: "SUPERVISOR_RESTART", reason: "launchd KeepAlive" }),
      interventionEntry({ kind: "OBSERVATION", reason: "read the run inspector" }),
    ];
    expect(evaluateDrill(bundle).interventions).toMatchObject({ humanInterventions: 1, requiredApprovals: 1, supervisorRestarts: 1, observations: 1 });
    expect(() => interventionEntry({ kind: "WHATEVER", reason: "x" })).toThrow(/Unknown intervention kind/);
    expect(() => interventionEntry({ kind: "DATA_FIX", reason: "  " })).toThrow(/needs a reason/);
    expect(summarizeInterventions(undefined).humanInterventions).toBe(0);
  });
});

describe("plan and refusals", () => {
  it("documents a proof for every step and defaults to a dry run that names the read-only capture", () => {
    const options = parseDrillArguments(["plan", "--deployment", "local", "--scenario", "kill-worker-mid-attempt"]);
    expect(drillRefusal(options)).toBeNull();
    const plan = planDrill(options);
    expect(plan.mode).toBe("DRY_RUN");
    expect(plan.note).toMatch(/nothing was sent/);
    expect(plan.steps.map((step) => step.id)).toEqual(DRILL_STEPS.map((step) => step.id));
    expect(plan.steps.every((step) => step.proof.length > 0)).toBe(true);
    expect(plan.readOnlyCapture.every((command) => command.startsWith("npx convex data "))).toBe(true);
    expect(plan.timing.observeAtLeastMs).toBeGreaterThan(120_000);
  });

  it.each([
    [["run", "--deployment", "gallant-cassowary-27", "--scenario", "kill-worker-mid-attempt"], /outside this workload's authority/],
    [["run", "--scenario", "kill-worker-mid-attempt"], /--deployment is required/],
    [["run", "--deployment", "local", "--scenario", "operator-cancel-running"], /--scenario must be one of/],
    [["run", "--deployment", "adept-goldfish-756", "--scenario", "kill-worker-mid-attempt", "--execute", "--worker-pid", "4242", "--target-run", "r", "--out-dir", "/tmp/x"], /live qualification control plane/],
    [["run", "--deployment", "local", "--scenario", "kill-worker-mid-attempt", "--execute"], /--worker-pid/],
    [["run", "--deployment", "local", "--scenario", "kill-worker-mid-attempt", "--execute", "--worker-pid", "4242"], /--target-run/],
    [["plan", "--deployment", "local", "--scenario", "kill-worker-mid-attempt", "--execute"], /only valid with the run command/],
  ])("refuses %j", (argv, message) => {
    expect(drillRefusal(parseDrillArguments(argv))).toMatch(message);
  });

  it("rejects unknown arguments and commands", () => {
    expect(() => parseDrillArguments(["--nope"])).toThrow(/Unknown argument/);
    expect(() => parseDrillArguments(["explode"])).toThrow(/Unknown command/);
  });

  it("projects only allow-listed fields and never copies manifests or snapshots", () => {
    const row = projectRow("workflowRuns", { _id: "a", runId: "r", status: "RUNNING", executionManifest: { secret: "x" }, workflowSnapshot: { big: 1 },
      metadata: { retryOfWorkflowRunId: "p", apiKey: "nope" }, lease: { leaseId: "l" } });
    expect(row).toEqual({ _id: "a", runId: "r", status: "RUNNING", lease: { leaseId: "l" }, metadata: { retryOfWorkflowRunId: "p" } });
    expect(() => projectRow("users", {})).toThrow(/not an allowed capture table/);
  });

  it("selects only claim/renew/report executions inside the window", () => {
    const lines = [
      { identifier: "serviceCommands:claim", executionId: "e1", requestId: "q1", timestamp: 1005, success: null, udfType: "Mutation" },
      { identifier: "workflowRuns:list", executionId: "e2", timestamp: 1005 },
      { identifier: "factory/attempts:renewInternal", executionId: "e3", requestId: "q3", timestamp: 5000 },
    ];
    expect(pickExecutionLogs(lines, { fromMs: 1_000_000, toMs: 2_000_000 }).map((line) => line.executionId)).toEqual(["e1"]);
  });
});

describe("runDrill with fakes (no process or deployment is touched)", () => {
  function fakeWorld({ commandLine = "node apps/orchestration-server/dist/index.js", targetStatus = "RUNNING" } = {}) {
    const clock = { t: T0 };
    const signals = [];
    const written = [];
    const bundle = passingBundle();
    // The world "recovers" once enough time has passed after the injection.
    const recovered = () => clock.t >= EXPIRY + 70_000;
    const deps = {
      commandLine: () => commandLine,
      now: () => clock.t,
      sleep: async (ms) => { clock.t += ms; },
      signal: (pid, signal) => { signals.push({ pid, signal }); },
      fetchTable: (table) => {
        const snapshot = recovered() ? bundle.after : bundle.before;
        const rows = structuredClone(snapshot[table] ?? []);
        if (table === "workflowRuns" && !recovered()) rows[0].status = targetStatus;
        if (table === "workflowRuns" && !recovered()) rows[0].lease.expiresAt = clock.t + 100_000;
        return rows;
      },
      readLogs: () => [{ identifier: "serviceCommands:claim", executionId: "exec-1", requestId: "req-1", timestamp: (T0 + 1) / 1000 }],
      readLedger: () => [interventionEntry({ kind: "SUPERVISOR_RESTART", reason: "launchd" })],
      writeBundle: (b, e) => written.push({ b, e }),
    };
    return { deps, signals, written, clock };
  }
  const run = (extra = {}) => ({ ...parseDrillArguments(["run", "--deployment", "local", "--scenario", "kill-worker-mid-attempt", "--execute",
    "--worker-pid", "4242", "--target-run", "run-doc-1", "--out-dir", "/tmp/never-written", "--poll-ms", "1000"]), ...extra });

  it("dry run sends nothing and reads nothing", async () => {
    const world = fakeWorld();
    const result = await runDrill({ ...run(), execute: false }, world.deps);
    expect(result.executed).toBe(false);
    expect(world.signals).toEqual([]);
    expect(world.written).toEqual([]);
  });

  it("execute sends exactly the scenario signal to the verified PID, observes to completion and evaluates PASS", async () => {
    const world = fakeWorld();
    const result = await runDrill(run(), world.deps);
    expect(world.signals).toEqual([{ pid: 4242, signal: "SIGKILL" }]);
    expect(result.evaluation.failed).toEqual([]);
    expect(result.bundle.logs.map((log) => log.executionId)).toEqual(["exec-1"]);
    expect(result.evaluation.interventions.supervisorRestarts).toBe(1);
    expect(world.written).toHaveLength(1);
  });

  it("partition scenario freezes then resumes the worker, ending thawed", async () => {
    const world = fakeWorld();
    await runDrill(run({ scenario: "partition-worker-past-lease" }), world.deps);
    expect(world.signals.map((entry) => entry.signal)).toEqual(["SIGSTOP", "SIGCONT"]);
  });

  it("thaws a frozen worker if the injection sequence is interrupted", async () => {
    const world = fakeWorld();
    world.deps.sleep = async () => { throw new Error("interrupted"); };
    await expect(runDrill(run({ scenario: "partition-worker-past-lease" }), world.deps)).rejects.toThrow("interrupted");
    expect(world.signals.map((entry) => entry.signal)).toEqual(["SIGSTOP", "SIGCONT"]);
  });

  it("refuses an unrecognized PID before any signal", async () => {
    const world = fakeWorld({ commandLine: "/usr/bin/vim notes.txt" });
    await expect(runDrill(run(), world.deps)).rejects.toThrow(/not a recognized factory worker/);
    expect(world.signals).toEqual([]);
  });

  it("refuses a target that is not a RUNNING Attempt with a live lease, before any signal", async () => {
    const world = fakeWorld({ targetStatus: "PENDING" });
    await expect(runDrill(run(), world.deps)).rejects.toThrow(/not a RUNNING Attempt/);
    expect(world.signals).toEqual([]);
  });
});
