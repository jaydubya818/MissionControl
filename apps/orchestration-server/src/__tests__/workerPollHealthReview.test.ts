import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { canonicalHash } from "@mission-control/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CodexV1ExecutorAdapter } from "../codexExecutorAdapter.js";
import { ConvexActions } from "../convexCalls.js";
import { FactoryAttemptWorker, type FactoryAttemptWorkerDependencies } from "../factoryAttemptWorker.js";
import { FakeSandboxProvider } from "../fakeSandboxProvider.js";
import { MissionPlanningWorker } from "../missionPlanningWorker.js";
import { FakeSandboxCredentialBroker } from "../sandboxCredentials.js";
import { createPatchDescriptor, createSandboxResultBundle, encodeSandboxResultBundle } from "../sandboxResultBundle.js";
import { sandboxProfileDigest } from "../sandboxProvider.js";
import { ValidatorHandoffDispatcher } from "../validatorHandoffDispatcher.js";
import {
  assertFactoryCandidateUnchanged, commitFactoryChanges, createFactorySourceBundle, ensureFactoryWorktree,
  ensureVerificationWorktree, inspectCandidateChange, listChangedFiles, materializeRemoteCandidate,
} from "../factoryGitRuntime.js";
import { executeIndependentVerification } from "../factoryVerification.js";
import { executionManifest, profile } from "./fixtures/remoteWorkerFixture.js";

// Regressions for the independent review of poll-health v2. Synthetic fixtures only; no network, no live services.
// SECRET is a synthetic marker, not a credential: it must never appear in the new health fields.

const SECRET = "SYNTHETIC-SECRET-7f3a9c-not-a-real-credential";
const scope = { projectId: "project-1", repositoryId: "repository-1" };
const T0 = Date.UTC(2026, 11, 16, 12, 0, 0);
const execFileAsync = promisify(execFile);
const cleanup: string[] = [];

beforeEach(() => {
  vi.stubEnv("MISSION_CONTROL_SERVICE_COMMAND_SECRET", "poll-health-review-test-secret");
  vi.stubEnv("MISSION_CONTROL_SERVICE_ID", "orchestration-server");
  vi.stubEnv("FACTORY_IDLE_POLL_MAX_MS", "60000");
});
afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await Promise.all(cleanup.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

/** Every JSON path whose string value contains the marker. */
function pathsContaining(value: unknown, marker: string, prefix = ""): string[] {
  if (typeof value === "string") return value.includes(marker) ? [prefix] : [];
  if (!value || typeof value !== "object") return [];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => pathsContaining(child, marker, prefix ? `${prefix}.${key}` : key));
}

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
function newFactoryWorker(client: any, deps = factoryDeps()) {
  return new FactoryAttemptWorker(client, new CodexV1ExecutorAdapter(), true, 15_000, deps, scope,
    { workerId: "worker-1", sessionId: "session-1", maxConcurrentRuns: 1 });
}
const reconcileCalls = (client: any) => client.action.mock.calls
  .filter(([name]: [string]) => name === ConvexActions.serviceCommands.listFactorySandboxReconcileCandidates).length;

// ------------------------------------------------------------------ factory reconciliation dependency
describe("FactoryAttemptWorker reconciliation dependency", () => {
  it("does not report recovery while a failed reconciliation is inside its 60 s throttle, and keeps the throttle", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    let reconcile: "reject" | "ok" = "reject";
    const client = {
      query: vi.fn(async () => []),
      action: vi.fn(async (name: string) => {
        if (name !== ConvexActions.serviceCommands.listFactorySandboxReconcileCandidates) throw new Error("unexpected action " + name);
        if (reconcile === "reject") throw new Error(`socket hang up ${SECRET}`);
        return [];
      }),
    };
    const worker = newFactoryWorker(client);
    await worker.tick();
    expect(worker.status().poll).toMatchObject({ freshness: "FAILING", currentError: { stage: "RECONCILIATION", code: "TRANSPORT_FAILED" } });

    for (const offset of [15_000, 30_000, 59_000]) {
      vi.setSystemTime(T0 + offset);
      reconcile = "ok"; // would succeed, but the unchanged throttle does not retry it yet
      await worker.tick();
      const status = worker.status();
      expect(reconcileCalls(client)).toBe(1);
      expect(status.poll).toMatchObject({ freshness: "FAILING", lastSucceededAt: null, lastCommunicatedAt: T0 + offset,
        currentDegradation: "RECONCILIATION_UNRESOLVED", consecutiveFailures: 1, currentError: { stage: "RECONCILIATION" } });
      expect(status.reconciliation).toMatchObject({ enabled: true, state: "FAILED", lastFailedAt: T0, nextEligibleAt: T0 + 60_000,
        lastFailure: { code: "TRANSPORT_FAILED", denialCode: null } });
    }

    vi.setSystemTime(T0 + 60_000);
    await worker.tick();
    const status = worker.status();
    expect(reconcileCalls(client)).toBe(2);
    expect(status.poll).toMatchObject({ freshness: "FRESH", lastSucceededAt: T0 + 60_000, currentError: null, currentDegradation: null,
      lastFailure: { at: T0, stage: "RECONCILIATION", code: "TRANSPORT_FAILED" } });
    expect(status.reconciliation).toMatchObject({ state: "SUCCEEDED", lastSucceededAt: T0 + 60_000, nextEligibleAt: T0 + 120_000 });
    expect(JSON.stringify(status.poll) + JSON.stringify(status.reconciliation)).not.toContain(SECRET);
  });

  it("never labels incomplete cleanup as recovery, inside or outside the throttle, until a full reconciliation", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    let candidates: unknown[] = [orphanCandidate()];
    const client = {
      query: vi.fn(async () => []),
      action: vi.fn(async (name: string) => {
        if (name === ConvexActions.serviceCommands.listFactorySandboxReconcileCandidates) return candidates;
        throw new Error("unexpected action " + name);
      }),
    };
    const worker = newFactoryWorker(client);
    await worker.tick();
    let status = worker.status();
    expect(status.cleanupHealth).toMatchObject({ failed: 1 });
    expect(status.poll).toMatchObject({ freshness: "DEGRADED", currentDegradation: "CLEANUP_INCOMPLETE", lastSucceededAt: null, lastCommunicatedAt: T0 });
    expect(status.reconciliation).toMatchObject({ state: "INCOMPLETE", failedResources: 1 });

    vi.setSystemTime(T0 + 30_000); // throttled: the incomplete outcome still stands
    await worker.tick();
    status = worker.status();
    expect(reconcileCalls(client)).toBe(1);
    expect(status.poll).toMatchObject({ freshness: "DEGRADED", lastSucceededAt: null, lastCommunicatedAt: T0 + 30_000 });

    vi.setSystemTime(T0 + 61_000); // a later reconciliation that is still mixed stays degraded
    await worker.tick();
    expect(worker.status().poll).toMatchObject({ freshness: "DEGRADED", lastSucceededAt: null });
    expect(worker.status().operationalErrors.cleanup).toMatchObject({ code: "CLEANUP_RESOURCES_FAILED", count: 2 });

    vi.setSystemTime(T0 + 122_000);
    candidates = [];
    await worker.tick();
    status = worker.status();
    expect(status.poll).toMatchObject({ freshness: "FRESH", lastSucceededAt: T0 + 122_000, currentDegradation: null });
    expect(status.reconciliation).toMatchObject({ state: "SUCCEEDED", failedResources: 0, lastIncompleteAt: T0 + 61_000 });
    expect(status.operationalErrors.cleanup).toMatchObject({ code: "CLEANUP_RESOURCES_FAILED", count: 2 }); // history retained
  });

  it("keeps a prior poll failure current when the next reconciliation returns mixed results", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    let reject = true;
    const client = {
      query: vi.fn(async () => []),
      action: vi.fn(async () => {
        if (reject) throw new Error("Service command denied (signature-invalid).");
        return [orphanCandidate()];
      }),
    };
    const worker = newFactoryWorker(client);
    await worker.tick();
    vi.setSystemTime(T0 + 60_000);
    reject = false;
    await worker.tick();
    const status = worker.status();
    expect(status.poll).toMatchObject({ freshness: "FAILING", consecutiveFailures: 1, lastSucceededAt: null,
      currentError: { stage: "RECONCILIATION", code: "SERVICE_COMMAND_DENIED", denialCode: "signature-invalid" },
      currentDegradation: "CLEANUP_INCOMPLETE" });
    expect(status.reconciliation.state).toBe("INCOMPLETE");
  });
});

// ------------------------------------------------------------------ terminal Attempt failure branches
describe("FactoryAttemptWorker terminal failure attribution", () => {
  it("records every returned terminal failure through one helper (structure guard)", async () => {
    const source = await readFile(fileURLToPath(new URL("../factoryAttemptWorker.ts", import.meta.url)), "utf8");
    const increments = source.split("\n").filter((line) => line.includes("this.failedCount += 1"));
    // One in the thrown-Attempt catch (which records its own run code) and one inside recordRunFailure.
    expect(increments).toHaveLength(2);
    expect(source.match(/this\.recordRunFailure\(run\._id, "[A-Z_]+"\)/g)).toHaveLength(9);
  });

  it("records a returned remote-sandbox failure as a run code with the run id, reporting unchanged", async () => {
    vi.stubEnv("MISSION_CONTROL_SERVICE_COMMAND_SECRET", "remote-factory-worker-test-secret");
    const checkoutRoot = await mkdtemp(path.join(tmpdir(), "mc-review-remote-"));
    cleanup.push(checkoutRoot);
    const git = (args: string[]) => execFileAsync("git", args, { cwd: checkoutRoot });
    await git(["init", "-b", "main"]);
    await git(["config", "user.name", "Mission Control Test"]);
    await git(["config", "user.email", "factory@example.test"]);
    await mkdir(path.join(checkoutRoot, "src"), { recursive: true });
    await writeFile(path.join(checkoutRoot, "src", "remote.ts"), "export const remote = false;\n");
    await git(["add", "."]);
    await git(["commit", "-m", "Initial fixture"]);
    const sourceSha = (await git(["rev-parse", "HEAD"])).stdout.trim();
    const selectedProfile = profile();
    const worktree = path.join(checkoutRoot, ".mission-control", "worktrees", "remote-attempt");
    const manifest = executionManifest(selectedProfile, sourceSha, worktree);
    const manifestDigest = `sha256:${canonicalHash(manifest)}`;
    const failureSummary = `Supervisor failed: ${SECRET}`;
    const bundle = createSandboxResultBundle({
      schema: "factory-sandbox-result/v1",
      attemptId: "factory-run-remote", workOrderId: "work-order-1", workOrderRevisionNumber: 1, workflowRunId: "factory-run-remote",
      manifestDigest, profileDigest: sandboxProfileDigest(selectedProfile), sourceSha, supervisorVersion: "mission-control-supervisor/v1",
      harness: { adapter: "codex", version: "v1", harnessId: "codex-cli", harnessVersion: "0.146.0", provider: "openai", model: "gpt-5" },
      environment: { provider: selectedProfile.provider, image: selectedProfile.machine.image },
      startedAt: 1, finishedAt: 2, status: "FAILED",
      failure: { class: "NON_RETRYABLE_RESULT", code: "SYNTHETIC_FAILURE", stage: "EXECUTION", retryable: false, summary: failureSummary },
      resultProvenance: {
        source: "OUTPUT_FILE", outputFile: { state: "VALID", byteLength: 100 },
        jsonl: { byteLength: 0, lineCount: 0, malformedLineCount: 0, terminalCompletedCount: 0, terminalFailureCount: 0, validCandidateCount: 0 },
        context: { attemptId: "factory-run-remote", manifestDigest, sourceSha },
      },
      structuredResult: {
        schema: "factory-result/v1", status: "FAILED", summary: "Synthetic failed run",
        completedAcceptanceCriterionIds: [], incompleteAcceptanceCriterionIds: ["ac-remote"], unknownAcceptanceCriterionIds: [],
        verificationCommands: [], knownRisks: [], nextAction: "Investigate.",
      },
      changedFiles: [], diff: { filesChanged: 0, linesAdded: 0, linesDeleted: 0 },
      commandResults: [{ commandClass: "EXECUTOR", exitCode: 1, durationMs: 1, timedOut: false }],
      verificationInputs: { reportedCommands: [] }, artifacts: [], events: [{ type: "RESULT_WRITTEN", occurredAt: 2 }],
      patch: createPatchDescriptor(Buffer.alloc(0)),
      executor: { exitCode: 1, stdoutDigest: "sha256:stdout", stderrDigest: "sha256:stderr", stdoutTail: "", stderrTail: "" },
      usage: { providerCostUsd: 0, inferenceCostUsd: 0, inputTokens: 0, outputTokens: 0, providerRuntimeMs: 1, observedAt: 2, enforcement: "PROVIDER_REPORTED" },
    } as any);
    const provider = new FakeSandboxProvider({ result: encodeSandboxResultBundle(bundle) });
    const run = {
      _id: "workflow-run-remote", runId: "factory-run-remote", projectId: scope.projectId, repositoryId: scope.repositoryId,
      factoryDefinitionVersionId: "factory-version-1", executionManifestDigest: manifestDigest, executionManifest: manifest,
      executorAdapter: "codex", executorVersion: "v1", status: "PENDING",
    };
    const reports: any[] = [];
    let done = false;
    const client = {
      query: vi.fn(async (_q: unknown, args: any) => (args.status === "PENDING" && !done ? [run] : [])),
      action: vi.fn(async (action: string, command: { payloadJson: string }) => {
        const payload = JSON.parse(command.payloadJson);
        if (action === "serviceCommands:listFactorySandboxReconcileCandidates") return [];
        if (action === "serviceCommands:claimFactoryAttempt") {
          return {
            claimed: true, ...run, workflowRunId: run._id, workOrderId: "work-order-1", checkoutRoot, worktree,
            branch: "mc/review-fixture", defaultBranch: "main", repository: "example/review-fixture", providerRepositoryId: "101",
            installation: { appId: "202", installationId: "303" }, executionManifest: manifest,
            lease: { leaseId: payload.leaseId, ownerId: "factory-execution-worker", workerId: "worker-1", workerSessionId: "session-1",
              workerGeneration: 1, claimedAt: Date.now(), heartbeatAt: Date.now(), expiresAt: Date.now() + 60_000 },
          };
        }
        if (action === "serviceCommands:renewFactoryAttempt") return { renewed: true };
        reports.push(payload.packet);
        if (payload.packet?.terminal) done = true;
        return { accepted: true };
      }),
    } as any;
    const dependencies: FactoryAttemptWorkerDependencies = {
      ensureFactoryWorktree, ensureVerificationWorktree, listChangedFiles, commitFactoryChanges, inspectCandidateChange,
      assertFactoryCandidateUnchanged, executeIndependentVerification, createFactorySourceBundle, materializeRemoteCandidate,
      loadGithubAppPrivateKey: () => "test-private-key", getGithubAppId: () => "202",
      mintInstallationToken: async () => { throw new Error("publication must not be reached"); },
      pushFactoryBranch: (async () => { throw new Error("publication must not be reached"); }) as any,
      createOrReusePullRequest: vi.fn(async () => { throw new Error("publication must not be reached"); }) as any,
      createSandboxProvider: () => provider,
      createSandboxCredentialBroker: () => new FakeSandboxCredentialBroker(),
    };
    const worker = new FactoryAttemptWorker(client, new CodexV1ExecutorAdapter(), true, 60_000, dependencies, scope,
      { workerId: "worker-1", sessionId: "session-1", maxConcurrentRuns: 1 });
    await worker.tick();
    await vi.waitFor(() => expect(worker.status().failedCount).toBe(1), { timeout: 5_000 });
    const status = worker.status();
    expect(status.completedCount).toBe(0);
    expect(status.operationalErrors.run).toMatchObject({ code: "REMOTE_SANDBOX_NOT_COMPLETED", subjectId: "workflow-run-remote", count: 1 });
    // Reporting to Mission Control is unchanged: the terminal packet still carries the supervisor's typed failure.
    const terminal = reports.find((packet) => packet?.terminal)?.terminal;
    expect(terminal).toMatchObject({ status: "FAILED", failureReason: failureSummary });
    const { lastError: _legacy, ...newFields } = status;
    expect(JSON.stringify(newFields)).not.toContain(SECRET);
  });
});

// ------------------------------------------------------------------ planning: communication vs readiness
const identity = { workerId: "planning-worker-1", sessionId: "session-1" };
function planningWorker(answer: () => unknown) {
  const client = { action: vi.fn(async (name: string) => {
    if (name !== ConvexActions.serviceCommands.claimMissionPlanningRun) throw new Error("unexpected action " + name);
    return answer();
  }) };
  return { client, worker: new MissionPlanningWorker(client as any, {} as any, true, scope, identity, 15_000) };
}

describe("MissionPlanningWorker claim answers", () => {
  it.each([
    ["absent", undefined], ["null", null], ["empty object", {}], ["claimed without a run", { claimed: true }],
    ["empty run", { claimed: true, run: {} }],
    ["missing host", { claimed: true, run: { _id: "r" } }],
    ["contradictory idle", { claimed: false, reason: "NO_CLAIMABLE_PLANNING_RUN", run: {} }],
    ["truthy claim", { claimed: "yes", run: { _id: "r" }, host: { checkoutRoot: "/invalid" } }],
    ["refusal without a reason", { claimed: false }], ["non-boolean claimed", { claimed: "yes" }],
  ])("treats a malformed claim answer (%s) as a failed poll, never a healthy idle", async (_label, answer) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    const { client, worker } = planningWorker(() => answer);
    await worker.tick();
    const status = worker.status();
    expect(status.poll).toMatchObject({ freshness: "FAILING", lastSucceededAt: null, currentError: { stage: "CLAIM", code: "MALFORMED_RESPONSE" } });
    expect(status.readiness).toEqual({ state: "UNKNOWN", blockerCode: null, at: null });
    expect(status).toMatchObject({ activeRunId: null, completedCount: 0, failedCount: 0 });
    expect(client.action).toHaveBeenCalledTimes(1); // control flow unchanged: nothing executed
  });

  it("reports a blocked claim as fresh communication but BLOCKED readiness, distinct from idle", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    let answer: unknown = { claimed: false, reason: "PLANNING_HOST_BINDING_STALE" };
    const { worker } = planningWorker(() => answer);
    await worker.tick();
    expect(worker.status().poll.freshness).toBe("FRESH");
    expect(worker.status().readiness).toEqual({ state: "BLOCKED", blockerCode: "PLANNING_HOST_BINDING_STALE", at: T0 });

    vi.setSystemTime(T0 + 60_000);
    answer = { claimed: false, reason: "NO_CLAIMABLE_PLANNING_RUN" };
    await worker.tick();
    expect(worker.status().readiness).toEqual({ state: "IDLE", blockerCode: null, at: T0 + 60_000 });
  });

  it("clears a previous idle answer on malformed input", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    let answer: unknown = { claimed: false, reason: "NO_CLAIMABLE_PLANNING_RUN" };
    const { worker } = planningWorker(() => answer);
    await worker.tick();
    expect(worker.status().readiness.state).toBe("IDLE");
    vi.setSystemTime(T0 + 60_000);
    answer = {};
    await worker.tick();
    expect(worker.status().readiness).toEqual({ state: "UNKNOWN", blockerCode: null, at: null });
  });

  it("never exposes a free-text blocker", async () => {
    const { worker } = planningWorker(() => ({ claimed: false, reason: `Profile blocked: ${SECRET}` }));
    await worker.tick();
    expect(worker.status().readiness).toMatchObject({ state: "BLOCKED", blockerCode: "UNRECOGNIZED_BLOCKER" });
    expect(JSON.stringify(worker.status())).not.toContain(SECRET);
  });
});

// ------------------------------------------------------------------ validator: malformed vs empty discovery
describe("ValidatorHandoffDispatcher discovery answers", () => {
  it.each([
    ["partial row", { eligible: [{ workOrderId: "partial" }] }], ["null row", { eligible: [null] }],
    ["absent", undefined], ["null", null], ["empty object", {}], ["string eligible", { eligible: "x" }], ["object eligible", { eligible: {} }],
  ])("treats a malformed discovery (%s) as a failed poll and still dispatches nothing", async (_label, answer) => {
    const client = { action: vi.fn(async () => answer) };
    const dispatcher = new ValidatorHandoffDispatcher(client as any, true, scope, undefined, 15_000, () => T0);
    expect(await dispatcher.tick()).toEqual({ dispatched: 0 });
    const status = dispatcher.status();
    expect(status.poll).toMatchObject({ freshness: "FAILING", currentError: { stage: "DISCOVERY", code: "MALFORMED_RESPONSE" } });
    expect(status.discovery).toEqual({ outcome: "MALFORMED", eligibleCount: null, at: T0 });
    expect(status).toMatchObject({ dispatchedCount: 0, failedCount: 0 });
    expect(client.action).toHaveBeenCalledTimes(1);
  });

  it("treats a legitimately empty discovery as a complete, fresh poll", async () => {
    const client = { action: vi.fn(async () => ({ eligible: [], skipped: [], scanned: 3 })) };
    const dispatcher = new ValidatorHandoffDispatcher(client as any, true, scope, undefined, 15_000, () => T0);
    await dispatcher.tick();
    expect(dispatcher.status().poll.freshness).toBe("FRESH");
    expect(dispatcher.status().discovery).toEqual({ outcome: "EMPTY", eligibleCount: 0, at: T0 });
  });
});

// ------------------------------------------------------------------ /health serialization
describe("/health serialization of the new health fields", () => {
  it("carries synthetic secrets only in the pre-existing legacy lastError fields", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    const factory = newFactoryWorker({
      query: vi.fn(async () => { throw new Error(`discovery exploded ${SECRET}`); }),
      action: vi.fn(async () => { throw new Error(`Service command denied (${SECRET}).`); }),
    });
    await factory.tick();
    vi.setSystemTime(T0 + 61_000);
    const { worker: planning } = planningWorker(() => ({ claimed: false, reason: `blocked ${SECRET}` }));
    await planning.tick();
    const failingPlanning = new MissionPlanningWorker({ action: vi.fn(async () => { throw new Error(`fetch failed ${SECRET}`); }) } as any,
      {} as any, true, scope, identity, 15_000);
    await failingPlanning.tick();
    const validator = new ValidatorHandoffDispatcher({ action: vi.fn(async (name: string) => {
      if (name === ConvexActions.serviceCommands.listValidatorHandoffs) {
        return { eligible: [{ workOrderId: "wo-2", predecessorWorkOrderId: "wo-1", expectedCandidateSha: "b".repeat(40),
          validatorRevisionNumber: 2, factoryDefinitionVersionId: "ver-1" }] };
      }
      throw new Error(`refused ${SECRET}`);
    }) } as any, true, scope, undefined, 15_000, () => T0);
    await validator.tick();

    // The same worker status objects the public /health route serializes (apps/orchestration-server/src/index.ts).
    const body = JSON.parse(JSON.stringify({
      factoryAttemptWorker: factory.status(),
      missionPlanningWorker: failingPlanning.status(),
      blockedPlanningWorker: planning.status(),
      validatorHandoffDispatcher: validator.status(),
    }));
    for (const worker of Object.values(body) as any[]) {
      expect(worker.poll).toBeDefined();
      expect(worker.operationalErrors).toBeDefined();
    }
    const exposed = pathsContaining(body, SECRET);
    expect(exposed.every((jsonPath) => jsonPath.endsWith(".lastError"))).toBe(true);
    expect(exposed.length).toBeGreaterThan(0); // documents the pre-existing legacy exposure this change does not alter
  });
});
