import { describe, expect, it, vi } from "vitest";
import { CodexV1ExecutorAdapter } from "../codexExecutorAdapter.js";
import { DeepSeekHarnessExecutorAdapter } from "../deepseekHarnessExecutorAdapter.js";
import {
  configuredFactoryHarnessAdapters,
  type FactoryHarnessEnablement,
} from "../factoryHarnessComposition.js";
import { HarnessAdapterRegistry } from "../harnessAdapterRegistry.js";

interface CompositionCase {
  name: string;
  enablement: FactoryHarnessEnablement;
  expected: string[];
  codexCalls: number;
  deepseekCalls: number;
}

describe("Factory harness startup composition", () => {
  it.each<CompositionCase>([
    {
      name: "no adapters",
      enablement: { codexEnabled: false, deepseekEnabled: false, legacyFactoryWorkerEnabled: false },
      expected: [],
      codexCalls: 0,
      deepseekCalls: 0,
    },
    {
      name: "Codex only",
      enablement: { codexEnabled: true, deepseekEnabled: false, legacyFactoryWorkerEnabled: false },
      expected: ["codex/v1"],
      codexCalls: 1,
      deepseekCalls: 0,
    },
    {
      name: "DeepSeek only",
      enablement: { codexEnabled: false, deepseekEnabled: true, legacyFactoryWorkerEnabled: false },
      expected: ["deepseek-harness/0.2.0"],
      codexCalls: 0,
      deepseekCalls: 1,
    },
    {
      name: "Codex and DeepSeek",
      enablement: { codexEnabled: true, deepseekEnabled: true, legacyFactoryWorkerEnabled: false },
      expected: ["codex/v1", "deepseek-harness/0.2.0"],
      codexCalls: 1,
      deepseekCalls: 1,
    },
  ])("composes exactly $name from explicit enablement", ({
    enablement,
    expected,
    codexCalls,
    deepseekCalls,
  }) => {
    const createCodex = vi.fn(() => new CodexV1ExecutorAdapter());
    const createDeepSeek = vi.fn(() => new DeepSeekHarnessExecutorAdapter({ enabled: true }));
    const registry = new HarnessAdapterRegistry(configuredFactoryHarnessAdapters(
      enablement,
      { createCodex, createDeepSeek },
    ));

    expect(registry.registrations().map(({ capabilities }) =>
      `${capabilities.adapter}/${capabilities.version}`
    )).toEqual(expected);
    expect(createCodex).toHaveBeenCalledTimes(codexCalls);
    expect(createDeepSeek).toHaveBeenCalledTimes(deepseekCalls);
  });

  it("composes a remote-only Codex adapter only when a remote image digest is configured", () => {
    const remoteOnlyImageDigest = "sha256:41a66f1d6f7b90618a6c58fb9a1a336ef69ab2794fc1322233e4a5d9788782b8";
    const createDeepSeek = vi.fn(() => new DeepSeekHarnessExecutorAdapter({ enabled: true }));
    const createCodex = vi.fn(() => new CodexV1ExecutorAdapter());
    configuredFactoryHarnessAdapters({ codexEnabled: true, deepseekEnabled: false, legacyFactoryWorkerEnabled: false }, { createCodex, createDeepSeek });
    expect(createCodex).toHaveBeenCalledWith(undefined);
    configuredFactoryHarnessAdapters({
      codexEnabled: true, codexRemoteOnlyImageDigest: remoteOnlyImageDigest, deepseekEnabled: false, legacyFactoryWorkerEnabled: false,
    }, { createCodex, createDeepSeek });
    expect(createCodex).toHaveBeenLastCalledWith({ remoteOnlyImageDigest });
    const [adapter] = configuredFactoryHarnessAdapters({
      codexEnabled: true, codexRemoteOnlyImageDigest: remoteOnlyImageDigest, deepseekEnabled: false, legacyFactoryWorkerEnabled: false,
    });
    expect(adapter.capabilities()).toMatchObject({
      executionBackends: ["remote-sandbox"],
      runtimeArtifact: { kind: "CONTAINER_IMAGE", imageDigest: remoteOnlyImageDigest, executableSha256: null },
    });
  });

  it("fails startup when a Factory worker mode is enabled without an explicit adapter", () => {
    const createCodex = vi.fn(() => new CodexV1ExecutorAdapter());
    const createDeepSeek = vi.fn(() => new DeepSeekHarnessExecutorAdapter({ enabled: true }));

    expect(() => configuredFactoryHarnessAdapters({
      codexEnabled: false,
      deepseekEnabled: false,
      legacyFactoryWorkerEnabled: true,
    }, { createCodex, createDeepSeek })).toThrow(
      "Factory execution is enabled, but no harness adapters were explicitly configured.",
    );
    expect(createCodex).not.toHaveBeenCalled();
    expect(createDeepSeek).not.toHaveBeenCalled();
  });

  it("marks the default Bedrock adapter ready only with an admitted route", async () => {
    const [blocked] = configuredFactoryHarnessAdapters({
      codexEnabled: false,
      codexBedrockEnabled: true,
      deepseekEnabled: false,
      legacyFactoryWorkerEnabled: false,
    });
    const [ready] = configuredFactoryHarnessAdapters({
      codexEnabled: false,
      codexBedrockEnabled: true,
      codexBedrockRouteAdmitted: true,
      deepseekEnabled: false,
      legacyFactoryWorkerEnabled: false,
    });
    await expect(blocked.health()).resolves.toMatchObject({ status: "DEGRADED" });
    await expect(ready.health()).resolves.toMatchObject({ status: "READY" });
  });
});
