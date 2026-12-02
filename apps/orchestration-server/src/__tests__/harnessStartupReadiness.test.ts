import { describe, expect, it, vi } from "vitest";
import { CodexV1ExecutorAdapter } from "../codexExecutorAdapter.js";
import { HarnessAdapterRegistry } from "../harnessAdapterRegistry.js";
import { harnessStartupReadinessIssues, isRemoteOnlyRegistration } from "../harnessStartupReadiness.js";

const LINUX_X64 = { platform: "linux", arch: "x64" } as const;
const REMOTE_IMAGE_DIGEST = "sha256:41a66f1d6f7b90618a6c58fb9a1a336ef69ab2794fc1322233e4a5d9788782b8";
const unavailable = { status: "UNAVAILABLE" as const, checkedAt: 1, adapter: "codex", version: "v1", details: "no local runtime" };
const ready = { status: "READY" as const, checkedAt: 1, adapter: "codex", version: "v1" };

function registry(adapter: CodexV1ExecutorAdapter) {
  return new HarnessAdapterRegistry([adapter]).registrations();
}

describe("harness startup readiness", () => {
  it("does not require a local native runtime for a remote-only adapter on a remote-sandbox worker", async () => {
    const adapter = new CodexV1ExecutorAdapter("codex", undefined, undefined, LINUX_X64, { remoteOnlyImageDigest: REMOTE_IMAGE_DIGEST });
    const health = vi.spyOn(adapter, "health").mockResolvedValue(unavailable);
    const registrations = registry(adapter);
    expect(isRemoteOnlyRegistration(registrations[0])).toBe(true);
    await expect(harnessStartupReadinessIssues(registrations, ["remote-sandbox"])).resolves.toEqual([]);
    expect(health).not.toHaveBeenCalled();
  });

  it("rejects a remote-only adapter when the worker has no remote-sandbox backend", async () => {
    const adapter = new CodexV1ExecutorAdapter("codex", undefined, undefined, LINUX_X64, { remoteOnlyImageDigest: REMOTE_IMAGE_DIGEST });
    await expect(harnessStartupReadinessIssues(registry(adapter), ["persistent-worker"]))
      .resolves.toEqual([expect.stringMatching(/^codex\/v1: remote-only adapter requires the remote-sandbox worker backend/)]);
  });

  it("stays strict for any adapter that can execute locally", async () => {
    const local = new CodexV1ExecutorAdapter("codex", undefined, undefined, LINUX_X64);
    const health = vi.spyOn(local, "health").mockResolvedValue(unavailable);
    const registrations = registry(local);
    expect(isRemoteOnlyRegistration(registrations[0])).toBe(false);
    await expect(harnessStartupReadinessIssues(registrations, ["persistent-worker", "remote-sandbox"]))
      .resolves.toEqual(["codex/v1: no local runtime"]);
    // Even a remote-sandbox-only worker cannot skip health for a locally capable adapter.
    await expect(harnessStartupReadinessIssues(registrations, ["remote-sandbox"]))
      .resolves.toEqual(["codex/v1: no local runtime"]);
    health.mockResolvedValue(ready);
    await expect(harnessStartupReadinessIssues(registrations, ["persistent-worker"])).resolves.toEqual([]);
    expect(health).toHaveBeenCalledTimes(3);
  });

  it("treats a remote-sandbox-only declaration with a local executable identity as local", async () => {
    const adapter = new CodexV1ExecutorAdapter("codex", undefined, undefined, LINUX_X64);
    const health = vi.spyOn(adapter, "health").mockResolvedValue(unavailable);
    const [registration] = registry(adapter);
    const spoofed = { ...registration, capabilities: { ...registration.capabilities, executionBackends: ["remote-sandbox" as const] } };
    expect(isRemoteOnlyRegistration(spoofed)).toBe(false);
    await expect(harnessStartupReadinessIssues([spoofed], ["remote-sandbox"])).resolves.toEqual(["codex/v1: no local runtime"]);
    expect(health).toHaveBeenCalledTimes(1);
  });
});
