import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConvexActions } from "../convexCalls.js";
import { ValidatorHandoffDispatcher } from "../validatorHandoffDispatcher.js";

// v4 regressions for the v3 dispatch-catch shadowing defect: a block-scoped `failure` declared later in the
// catch shadowed the backoff state read earlier in the same block (temporal dead zone), so a non-replay refusal
// threw before backoff, counter and history bookkeeping. Synthetic data only; no network or live services.

const scope = { projectId: "project-1", repositoryId: "repository-1" };
const T0 = Date.UTC(2026, 11, 16, 12, 0, 0);
const SHA = "b".repeat(40);
const handoff = (workOrderId = "wo-2") => ({
  workOrderId, missionId: "mission-1", predecessorWorkOrderId: "wo-1", expectedCandidateSha: SHA,
  candidateAttemptId: "source-1", validatorRevisionNumber: 2, verificationContractDigest: "sha256:v", factoryDefinitionVersionId: "ver-1",
});

beforeEach(() => {
  vi.stubEnv("MISSION_CONTROL_SERVICE_COMMAND_SECRET", "validator-dispatch-test-secret");
  vi.stubEnv("MISSION_CONTROL_SERVICE_ID", "orchestration-server");
  vi.stubEnv("FACTORY_IDLE_POLL_MAX_MS", "60000");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function harness(eligible: unknown[], adopt: (payload: any) => Promise<unknown>) {
  let now = T0;
  const client = { action: vi.fn(async (name: string, command: { envelope: any; payloadJson: string }) => {
    if (name === ConvexActions.serviceCommands.listValidatorHandoffs) return { eligible, skipped: [], scanned: eligible.length };
    if (name === ConvexActions.serviceCommands.verifyAcceptedCandidate) return adopt(JSON.parse(command.payloadJson));
    throw new Error("unexpected action " + name);
  }) };
  const dispatcher = new ValidatorHandoffDispatcher(client as any, true, scope, undefined, 15_000, () => now);
  const adoptCalls = () => client.action.mock.calls.filter(([name]) => name === ConvexActions.serviceCommands.verifyAcceptedCandidate);
  const at = (ms: number) => { now = T0 + ms; vi.setSystemTime(now); };
  return { client, dispatcher, adoptCalls, at };
}

describe("ValidatorHandoffDispatcher dispatch refusal bookkeeping (v4)", () => {
  it("records a non-replay refusal: counter, legacy lastError, coded history and exponential backoff", async () => {
    const refusal = "Candidate is ready, but no active Verification Factory is configured.";
    const { dispatcher, adoptCalls, at } = harness([handoff()], async () => { throw new Error(refusal); });

    expect(await dispatcher.tick()).toEqual({ dispatched: 0 });
    let status = dispatcher.status();
    expect(adoptCalls()).toHaveLength(1);
    expect(status).toMatchObject({ failedCount: 1, dispatchedCount: 0, duplicateCount: 0, lastError: refusal });
    expect(status.operationalErrors.dispatch).toEqual({ code: "DISPATCH_REFUSED", subjectId: "wo-2", at: T0, count: 1 });
    // A refusal is not a poll failure: discovery completed and was well formed.
    expect(status.poll).toMatchObject({ freshness: "FRESH", currentError: null, consecutiveFailures: 0, lastSucceededAt: T0 });
    expect(status.discovery).toEqual({ outcome: "ELIGIBLE", eligibleCount: 1, at: T0 });

    at(29_999); // first backoff is 30 s: not re-sent
    await dispatcher.tick();
    expect(adoptCalls()).toHaveLength(1);
    expect(dispatcher.status().failedCount).toBe(1);

    at(30_000); // due: re-sent, refused again, backoff doubles to 60 s
    await dispatcher.tick();
    expect(adoptCalls()).toHaveLength(2);
    status = dispatcher.status();
    expect(status.failedCount).toBe(2);
    expect(status.operationalErrors.dispatch).toEqual({ code: "DISPATCH_REFUSED", subjectId: "wo-2", at: T0 + 30_000, count: 2 });

    at(89_999);
    await dispatcher.tick();
    expect(adoptCalls()).toHaveLength(2);
    at(90_000);
    await dispatcher.tick();
    expect(adoptCalls()).toHaveLength(3);
    expect(dispatcher.status().failedCount).toBe(3);
  });

  it("records a classified denial with its code and still applies backoff", async () => {
    const { dispatcher, adoptCalls, at } = harness([handoff()], async () => { throw new Error("Service command denied (signature-invalid)."); });
    await dispatcher.tick();
    expect(dispatcher.status().operationalErrors.dispatch).toMatchObject({ code: "SERVICE_COMMAND_DENIED", subjectId: "wo-2", count: 1 });
    expect(dispatcher.status().failedCount).toBe(1);
    at(15_000);
    await dispatcher.tick();
    expect(adoptCalls()).toHaveLength(1);
  });

  it("treats a replayed command as a duplicate: no failure, no backoff, no history, same command ID in the window", async () => {
    const { dispatcher, adoptCalls, at } = harness([handoff()], async () => { throw new Error("Service command denied (command-replay-detected)."); });
    await dispatcher.tick();
    let status = dispatcher.status();
    expect(status).toMatchObject({ duplicateCount: 1, failedCount: 0, dispatchedCount: 0, lastError: null });
    expect(status.operationalErrors.dispatch).toBeNull();
    expect(status.poll).toMatchObject({ freshness: "FRESH", currentError: null });

    at(5_000); // no backoff entry: the next tick sends again, with the same windowed command ID
    await dispatcher.tick();
    status = dispatcher.status();
    expect(adoptCalls()).toHaveLength(2);
    expect(status).toMatchObject({ duplicateCount: 2, failedCount: 0 });
    const [first, second] = adoptCalls().map(([, command]: any) => command.envelope);
    expect(second.commandId).toBe(first.commandId);
    // Command expiry is unchanged: one minute from issue.
    expect(first.expiresAt - first.issuedAt).toBe(60_000);
    expect(second.expiresAt - second.issuedAt).toBe(60_000);
  });

  it("clears backoff after a later success and keeps the refusal as history", async () => {
    let refuse = true;
    const { dispatcher, adoptCalls, at } = harness([handoff()], async () => {
      if (refuse) throw new Error("Candidate is not yet adoptable.");
      return { adopted: true };
    });
    await dispatcher.tick();
    at(30_000);
    refuse = false;
    expect(await dispatcher.tick()).toEqual({ dispatched: 1 });
    const status = dispatcher.status();
    expect(adoptCalls()).toHaveLength(2);
    expect(status).toMatchObject({ dispatchedCount: 1, failedCount: 1, lastError: null });
    expect(status.operationalErrors.dispatch).toEqual({ code: "DISPATCH_REFUSED", subjectId: "wo-2", at: T0, count: 1 });
  });

  it("handles a refusal and a success in the same tick without aborting the poll", async () => {
    const { dispatcher, adoptCalls } = harness([handoff("wo-2"), handoff("wo-3")], async (payload) => {
      if (payload.workOrderId === "wo-2") throw new Error("Candidate is not yet adoptable.");
      return { adopted: true };
    });
    expect(await dispatcher.tick()).toEqual({ dispatched: 1 });
    const status = dispatcher.status();
    expect(adoptCalls()).toHaveLength(2);
    expect(status).toMatchObject({ dispatchedCount: 1, failedCount: 1 });
    expect(status.poll).toMatchObject({ freshness: "FRESH", currentError: null });
    expect(status.operationalErrors.dispatch).toMatchObject({ code: "DISPATCH_REFUSED", subjectId: "wo-2" });
  });

  it("declares the backoff-state binding once in dispatch (structure guard against re-shadowing)", async () => {
    const source = await readFile(fileURLToPath(new URL("../validatorHandoffDispatcher.ts", import.meta.url)), "utf8");
    expect(source.match(/\b(const|let|var)\s+failure\b/g)).toHaveLength(1);
  });
});
