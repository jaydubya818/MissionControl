import { describe, expect, it, vi } from "vitest";
import {
  CODEX_V1_RUNTIME_ARTIFACT,
  GENERIC_HARNESS_CONTRACT_VERSION,
  NO_HARNESS_AUTHORITY,
  type HarnessAuthorityProfile,
  type HarnessExecutorAdapter,
} from "@mission-control/workflow-engine";
import { CodexV1ExecutorAdapter } from "../codexExecutorAdapter.js";
import { HarnessAdapterRegistry } from "../harnessAdapterRegistry.js";
import { findKnownIsolatedHarness } from "@mission-control/workflow-engine/harness-contract";

describe("HarnessAdapterRegistry", () => {
  it.each(["2", "3"])("requires the exact offline backend v%s and denies expanded capabilities", version => {
    const { manifest: ISOLATED_INVOCATION_MANIFEST, adapter: ISOLATED_INVOCATION_ADAPTER_ARTIFACT } = findKnownIsolatedHarness(version)!;
    const adapter = fixtureAdapter("isolated-invocation", ISOLATED_INVOCATION_MANIFEST.identity.adapterVersion);
    const caps: any = { ...adapter.capabilities(), provider: undefined, supportsRepositoryMutation: false,
      isolationModes: [...ISOLATED_INVOCATION_MANIFEST.sandbox.isolationModes], executionBackends: ["isolated-container"],
      runtimeArtifact: structuredClone(ISOLATED_INVOCATION_ADAPTER_ARTIFACT), capabilityManifest: structuredClone(ISOLATED_INVOCATION_MANIFEST) };
    adapter.capabilities = () => caps;
    expect(new HarnessAdapterRegistry([adapter]).supports({
      adapter: "isolated-invocation",
      version: ISOLATED_INVOCATION_MANIFEST.identity.adapterVersion,
    }, "isolated-container")).toBe(true);
    const pristine = structuredClone(caps);
    const substitutions: Array<(value: any) => void> = [
      v => { v.provider = "provider"; }, v => { v.supportsRepositoryMutation = true; },
      v => { v.supportsResume = true; }, v => { v.executionBackends.push("persistent-worker"); },
      v => { v.runtimeArtifact.executableSha256 = "0".repeat(64); },
      v => { v.capabilityManifest.effectiveConfigSha256 = "0".repeat(64); },
      v => { v.version = version === "3" ? "2" : "3"; },
    ];
    for (const substitute of substitutions) {
      const changed = structuredClone(pristine); substitute(changed); adapter.capabilities = () => changed;
      expect(() => new HarnessAdapterRegistry([adapter])).toThrow("exact offline backend");
    }
  });
  it("represents an intentionally empty execution-disabled runtime without fallback", () => {
    const registry = new HarnessAdapterRegistry([]);
    const missing = { adapter: "deepagents", version: "v1" };

    expect(registry.capabilities()).toEqual([]);
    expect(registry.registrations()).toEqual([]);
    expect(registry.resolve(missing)).toBeUndefined();
    expect(registry.supports(missing)).toBe(false);
    expect(() => registry.require(missing)).toThrow(
      "Worker does not provide harness adapter deepagents/v1.",
    );
    expect(() => registry.requireCapabilities(missing)).toThrow(
      "Worker does not provide harness adapter deepagents/v1.",
    );
    expect(() => registry.requireRegistration(missing)).toThrow(
      "Worker does not provide harness adapter deepagents/v1.",
    );
  });

  it("resolves independently implemented adapters only by their exact frozen identity", () => {
    const deepseek = fixtureAdapter("deepseek-harness", "v1");
    const loom = fixtureAdapter("loom", "v1");
    const registry = new HarnessAdapterRegistry([deepseek, loom]);

    expect(registry.resolve({ adapter: "deepseek-harness", version: "v1" })).toBe(deepseek);
    expect(registry.resolve({ adapter: "loom", version: "v1" })).toBe(loom);
    expect(registry.resolve({ adapter: "loom", version: "v2" })).toBeUndefined();
    expect(registry.capabilities().map(({ adapter, version }) => `${adapter}/${version}`)).toEqual([
      "deepseek-harness/v1",
      "loom/v1",
    ]);
  });

  it("rejects duplicate identities instead of silently choosing an adapter", () => {
    expect(() => new HarnessAdapterRegistry([
      fixtureAdapter("loom", "v1"),
      fixtureAdapter("loom", "v1"),
    ])).toThrow(/duplicate/i);
  });

  it("rejects any harness that claims canonical authority", () => {
    const authority = {
      ...NO_HARNESS_AUTHORITY,
      verification: "AUTHORITATIVE",
    } as unknown as HarnessAuthorityProfile;
    expect(() => new HarnessAdapterRegistry([
      fixtureAdapter("unsafe", "v1", { authority }),
    ])).toThrow(/authority/i);
  });

  it("rejects an incomplete zero-authority declaration", () => {
    expect(() => new HarnessAdapterRegistry([
      fixtureAdapter("unsafe", "v1", { authority: {} as HarnessAuthorityProfile }),
    ])).toThrow(/authority/i);
  });

  it("snapshots registered identity and capabilities", () => {
    const adapter = fixtureAdapter("deepseek-harness", "v1");
    const capabilities = {
      ...adapter.capabilities(),
      authority: { ...NO_HARNESS_AUTHORITY },
    };
    adapter.capabilities = () => capabilities;
    const registry = new HarnessAdapterRegistry([adapter]);

    capabilities.adapter = "mutated";
    capabilities.executionBackends.push("remote-sandbox");
    (capabilities.authority as Record<string, string>).verification = "AUTHORITATIVE";

    expect(registry.resolve({ adapter: "deepseek-harness", version: "v1" })).toBe(adapter);
    expect(registry.resolve({ adapter: "mutated", version: "v1" })).toBeUndefined();
    expect(registry.supports({ adapter: "deepseek-harness", version: "v1" }, "remote-sandbox")).toBe(false);
    expect(registry.requireCapabilities({ adapter: "deepseek-harness", version: "v1" }).authority)
      .toEqual(NO_HARNESS_AUTHORITY);
  });

  it("allows narrowing a manifest only to remote-sandbox with a container-image identity", () => {
    const remoteOnly = new CodexV1ExecutorAdapter("codex", undefined, undefined, { platform: "linux", arch: "x64" },
      { remoteOnlyImageDigest: `sha256:${"b".repeat(64)}` });
    const registry = new HarnessAdapterRegistry([remoteOnly]);
    expect(registry.supports({ adapter: "codex", version: "v1" }, "remote-sandbox")).toBe(true);
    expect(registry.supports({ adapter: "codex", version: "v1" }, "persistent-worker")).toBe(false);
    const narrowed = (executionBackends: Array<"persistent-worker" | "remote-sandbox">, runtimeArtifact = remoteOnly.capabilities().runtimeArtifact) => {
      const local = new CodexV1ExecutorAdapter("codex", undefined, undefined, { platform: "darwin", arch: "arm64" });
      return Object.assign(Object.create(Object.getPrototypeOf(local)), local, {
        capabilities: () => ({ ...local.capabilities(), executionBackends, runtimeArtifact }),
      });
    };
    expect(() => new HarnessAdapterRegistry([narrowed(["persistent-worker"])])).toThrow(/execution backends do not match/);
    expect(() => new HarnessAdapterRegistry([narrowed(["remote-sandbox"], CODEX_V1_RUNTIME_ARTIFACT)])).toThrow(/execution backends do not match/);
  });

  it("requires every adapter to support the worker's advertised backends", () => {
    expect(() => new HarnessAdapterRegistry(
      [fixtureAdapter("local-only", "v1")],
      { requiredExecutionBackends: ["persistent-worker", "remote-sandbox"] },
    )).toThrow(/remote-sandbox/i);
  });
});

function fixtureAdapter(
  adapter: string,
  version: string,
  overrides: { authority?: HarnessAuthorityProfile } = {},
): HarnessExecutorAdapter {
  return {
    capabilities: () => ({
      contractVersion: GENERIC_HARNESS_CONTRACT_VERSION,
      adapter,
      version,
      displayName: `${adapter} fixture`,
      provider: "fixture",
      runtimeArtifact: CODEX_V1_RUNTIME_ARTIFACT,
      executionBackends: ["persistent-worker"],
      authority: overrides.authority ?? NO_HARNESS_AUTHORITY,
      supportsCancel: true,
      supportsResume: false,
      supportsRepositoryMutation: true,
      isolationModes: ["READ_ONLY", "WORKSPACE_WRITE"],
      emittedEvents: ["EXECUTION_STARTED", "EXECUTION_COMPLETED"],
    }),
    validateConfiguration: () => [],
    estimate: async () => ({ estimatedCostUsd: 0, estimatedRuntimeMinutes: 1, confidence: "LOW" }),
    prepare: vi.fn(async () => ({})),
    execute: vi.fn(async () => ({})),
    collectResult: vi.fn(async () => ({ executionId: "fixture", status: "COMPLETED" as const })),
    cancel: vi.fn(async () => true),
    cleanup: vi.fn(async () => undefined),
    health: async () => ({ status: "READY", checkedAt: Date.now(), adapter, version }),
  };
}
