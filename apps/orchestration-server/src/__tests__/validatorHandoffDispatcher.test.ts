import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ValidatorHandoffDispatcher } from "../validatorHandoffDispatcher.js";
import { ConvexActions } from "../convexCalls.js";

const scope = { projectId: "project-1", repositoryId: "repo-1" };
const SHA = "b".repeat(40);
const handoff = {
  workOrderId: "wo-2", missionId: "mission-1", predecessorWorkOrderId: "wo-1", expectedCandidateSha: SHA,
  candidateAttemptId: "source-1", validatorRevisionNumber: 2, verificationContractDigest: "sha256:v",
  factoryDefinitionVersionId: "ver-1",
};

function decode(call: any[]) {
  const command = call[1] as { envelope: any; payloadJson: string };
  return { action: call[0] as string, envelope: command.envelope, payload: JSON.parse(command.payloadJson) };
}

function fakeClient(eligible: unknown[], verify?: (command: any) => Promise<unknown>) {
  return {
    action: vi.fn(async (name: string, command: any) => {
      if (name === ConvexActions.serviceCommands.listValidatorHandoffs) return { eligible, skipped: [], scanned: eligible.length };
      if (name === ConvexActions.serviceCommands.verifyAcceptedCandidate) return verify ? await verify(command) : { created: true };
      throw new Error(`unexpected action ${name}`);
    }),
  };
}

beforeEach(() => {
  vi.stubEnv("MISSION_CONTROL_SERVICE_COMMAND_SECRET", "test-secret");
  vi.stubEnv("MISSION_CONTROL_SERVICE_ID", "orchestration-server");
});
afterEach(() => vi.unstubAllEnvs());

describe("ValidatorHandoffDispatcher", () => {
  it("dispatches an eligible handoff exactly once as the service identity", async () => {
    const client = fakeClient([handoff]);
    const woken = vi.fn();
    const dispatcher = new ValidatorHandoffDispatcher(client as any, true, scope, woken);
    expect(await dispatcher.tick()).toEqual({ dispatched: 1 });
    const calls = client.action.mock.calls.map(decode);
    expect(calls.map((call) => call.action)).toEqual([
      ConvexActions.serviceCommands.listValidatorHandoffs,
      ConvexActions.serviceCommands.verifyAcceptedCandidate,
    ]);
    expect(calls[0].envelope).toMatchObject({ capability: "verification.list-handoffs", serviceId: "orchestration-server", ...scope });
    expect(calls[1].envelope).toMatchObject({ capability: "verification.adopt-candidate", serviceId: "orchestration-server", ...scope });
    expect(calls[1].payload).toMatchObject({
      workOrderId: "wo-2", predecessorWorkOrderId: "wo-1", expectedCandidateSha: SHA, factoryDefinitionVersionId: "ver-1",
    });
    expect(calls[1].payload.reason.length).toBeGreaterThanOrEqual(10);
    expect(woken).toHaveBeenCalledTimes(1);
    expect(dispatcher.status()).toMatchObject({ dispatchedCount: 1, failedCount: 0 });
  });

  it("dispatches nothing when no validator is eligible (predecessor not DONE, no contract, existing run)", async () => {
    const client = fakeClient([]);
    const woken = vi.fn();
    const dispatcher = new ValidatorHandoffDispatcher(client as any, true, scope, woken);
    expect(await dispatcher.tick()).toEqual({ dispatched: 0 });
    expect(client.action).toHaveBeenCalledTimes(1);
    expect(woken).not.toHaveBeenCalled();
  });

  it("makes one dispatch for concurrent ticks", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const client = fakeClient([handoff], async () => { await gate; return { created: true }; });
    const dispatcher = new ValidatorHandoffDispatcher(client as any, true, scope);
    const ticks = Promise.all([dispatcher.tick(), dispatcher.tick(), dispatcher.tick()]);
    release();
    const results = await ticks;
    expect(results.map((result) => result.dispatched).sort()).toEqual([0, 0, 1]);
    const verifies = client.action.mock.calls.filter((call) => call[0] === ConvexActions.serviceCommands.verifyAcceptedCandidate);
    expect(verifies).toHaveLength(1);
  });

  it("uses one deterministic commandId per handoff and window so racing servers collide on the receipt", async () => {
    const ids: string[] = [];
    const clientFor = () => fakeClient([handoff], async (command) => { ids.push(command.envelope.commandId); return {}; });
    const t = 1_700_000_000_000;
    await new ValidatorHandoffDispatcher(clientFor() as any, true, scope, undefined, 15_000, () => t).tick();
    await new ValidatorHandoffDispatcher(clientFor() as any, true, scope, undefined, 15_000, () => t + 1_000).tick();
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
    expect(ids[0]).toContain(`validator-handoff:wo-2:${SHA}:2:`);
  });

  it("treats a replayed command as a benign duplicate", async () => {
    const client = fakeClient([handoff], async () => { throw new Error("Service command denied (command-replay-detected)."); });
    const dispatcher = new ValidatorHandoffDispatcher(client as any, true, scope);
    expect(await dispatcher.tick()).toEqual({ dispatched: 0 });
    expect(dispatcher.status()).toMatchObject({ duplicateCount: 1, failedCount: 0, lastError: null });
  });

  it("backs off a refused dispatch instead of re-sending it every tick", async () => {
    let now = 1_700_000_000_000;
    const client = fakeClient([handoff], async () => { throw new Error("Candidate is ready, but no active Verification Factory is configured."); });
    const dispatcher = new ValidatorHandoffDispatcher(client as any, true, scope, undefined, 15_000, () => now);
    await dispatcher.tick();
    now += 5_000;
    await dispatcher.tick();
    const verifies = () => client.action.mock.calls.filter((call) => call[0] === ConvexActions.serviceCommands.verifyAcceptedCandidate).length;
    expect(verifies()).toBe(1);
    now += 60_000;
    await dispatcher.tick();
    expect(verifies()).toBe(2);
    expect(dispatcher.status().failedCount).toBe(2);
  });

  it("does nothing when disabled or unscoped", async () => {
    const client = fakeClient([handoff]);
    expect(await new ValidatorHandoffDispatcher(client as any, false, scope).tick()).toEqual({ dispatched: 0 });
    expect(await new ValidatorHandoffDispatcher(client as any, true, undefined).tick()).toEqual({ dispatched: 0 });
    expect(client.action).not.toHaveBeenCalled();
  });

  it("survives a failed discovery poll without dispatching", async () => {
    const client = { action: vi.fn(async () => { throw new Error("convex unavailable"); }) };
    const dispatcher = new ValidatorHandoffDispatcher(client as any, true, scope);
    expect(await dispatcher.tick()).toEqual({ dispatched: 0 });
    expect(dispatcher.status().lastError).toMatch(/convex unavailable/);
  });
});
