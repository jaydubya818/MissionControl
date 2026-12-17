import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Offline response delivery records its failure from operation-local values. The shared legacy lastError may be
// replaced or cleared by concurrent Attempts while the journal write awaits; the new delivery record must not
// depend on it. The workspace journal is mocked: no filesystem, network or live service.
const journal = vi.hoisted(() => ({
  pendingFactoryOfflineResponses: vi.fn(),
  recordFactoryOfflineDeliveryFailure: vi.fn(),
  markFactoryOfflineResponseDelivered: vi.fn(),
}));
vi.mock("../factoryWorkspaceOwnership.js", async (importOriginal) => ({ ...(await importOriginal<object>()), ...journal }));

import { CodexV1ExecutorAdapter } from "../codexExecutorAdapter.js";
import { ConvexActions } from "../convexCalls.js";
import { FactoryAttemptWorker } from "../factoryAttemptWorker.js";
import { FakeSandboxCredentialBroker } from "../sandboxCredentials.js";

const SECRET = "SYNTHETIC-SECRET-7f3a9c-not-a-real-credential";
const scope = { projectId: "project-1", repositoryId: "repository-1" };
const owner = {
  workflowRunId: "wf-offline-1", leaseId: "lease-1", workerId: "worker-1", workerSessionId: "session-1", workerGeneration: 1,
  offlineResponse: { packet: { request: { workload: { reference: "synthetic/v1" } } }, packetSha256: "sha256:packet" },
};

beforeEach(() => {
  vi.stubEnv("MISSION_CONTROL_SERVICE_COMMAND_SECRET", "poll-health-delivery-test-secret");
  vi.stubEnv("MISSION_CONTROL_SERVICE_ID", "orchestration-server");
  vi.stubEnv("CODEX_WORKER_CHECKOUT_ROOT", "/nonexistent-isolated-checkout");
  journal.pendingFactoryOfflineResponses.mockReset().mockResolvedValue([owner]);
  journal.recordFactoryOfflineDeliveryFailure.mockReset();
  journal.markFactoryOfflineResponseDelivered.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

function offlineWorker() {
  const client = {
    query: vi.fn(async () => []),
    action: vi.fn(async (name: string) => {
      if (name === ConvexActions.serviceCommands.listFactorySandboxReconcileCandidates) return [];
      if (name === ConvexActions.serviceCommands.reportFactoryAttempt) throw new Error("socket hang up");
      throw new Error("unexpected action " + name);
    }),
  };
  const worker = new FactoryAttemptWorker(client as any, new CodexV1ExecutorAdapter(), true, 15_000, {
    loadGithubAppPrivateKey: () => "", getGithubAppId: () => "", createSandboxCredentialBroker: () => new FakeSandboxCredentialBroker(),
  } as any, scope, { workerId: "worker-1", sessionId: "session-1", maxConcurrentRuns: 1 });
  // Offline replay only runs for a registry that advertises the isolated-container backend.
  const registry = (worker as any).adapters;
  const registrations = registry.registrations();
  vi.spyOn(registry, "registrations").mockReturnValue(registrations.map((item: any) => ({
    ...item, capabilities: { ...item.capabilities, executionBackends: [...item.capabilities.executionBackends, "isolated-container"] },
  })));
  return worker;
}

describe("FactoryAttemptWorker offline delivery attribution", () => {
  it("keeps delivery and journal failure attribution when a concurrent Attempt clears lastError mid-await", async () => {
    const worker = offlineWorker();
    journal.recordFactoryOfflineDeliveryFailure.mockImplementation(async () => {
      (worker as any).lastError = null; // a concurrent Attempt completing while the journal write awaits
      throw new Error("journal unavailable");
    });
    await worker.tick();
    const status = worker.status();
    expect(journal.recordFactoryOfflineDeliveryFailure).toHaveBeenCalledWith(owner, "sha256:packet", "Offline response delivery failed: socket hang up");
    expect(status.operationalErrors.delivery).toMatchObject({ code: "OFFLINE_DELIVERY_AND_JOURNAL_FAILED", subjectId: "wf-offline-1", count: 1 });
    expect(status.lastError).toBe("Offline response delivery failed: socket hang up; delivery failure persistence failed: journal unavailable");
    expect(status.poll).toMatchObject({ freshness: "FRESH", currentError: null }); // delivery is not a poll failure
  });

  it("does not adopt another operation's error written to lastError while the journal write awaits", async () => {
    const worker = offlineWorker();
    journal.recordFactoryOfflineDeliveryFailure.mockImplementation(async () => {
      (worker as any).lastError = `Attempt factory-run-9 failed: ${SECRET}`; // concurrent, unrelated failure
    });
    await worker.tick();
    const status = worker.status();
    expect(status.operationalErrors.delivery).toEqual(expect.objectContaining({ code: "OFFLINE_DELIVERY_FAILED", subjectId: "wf-offline-1", count: 1 }));
    expect(JSON.stringify(status.operationalErrors)).not.toContain(SECRET);
    expect(JSON.stringify(status.poll)).not.toContain(SECRET);
  });
});
