import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { access, chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { describe, expect, it, vi } from "vitest";
import {
  CODEX_PINNED_NATIVE_DIGESTS,
  CODEX_WORKSPACE_PERMISSION_PROFILE,
  CodexV1ExecutorAdapter,
  codexChildEnvironment,
  codexHostRuntimeArtifact,
  codexNativeExecutable,
  codexOwnedProcessGroupExists,
  codexPinnedNativeDigest,
  commandArguments,
  executableDigest,
} from "../codexExecutorAdapter.js";
import {
  CODEX_V1_RUNTIME_ARTIFACT,
  harnessRuntimeArtifactDigest,
  type ExecutorRequest,
  type HarnessExecutionContext,
} from "@mission-control/workflow-engine";

const execFileAsync = promisify(execFile);
const resolvePinnedExecutableDigest = async () => CODEX_V1_RUNTIME_ARTIFACT.executableSha256;

const request = {
  executionId: "execution-1",
  repositoryRoot: "/tmp/repository",
  workingDirectory: "/tmp/repository/apps/ui",
  prompt: "Implement the approved UI change.",
  allowedPaths: ["apps/ui/**"],
  deniedPaths: [],
  timeoutMs: 60_000,
  isolation: "WORKSPACE_WRITE" as const,
  provider: "openai",
  model: "gpt-5.6-terra",
};

function completion(overrides: Record<string, unknown> = {}) {
  const startedAt = Date.now();
  return {
    exitCode: 0,
    signal: null,
    output: "Implemented and tested.",
    stdout: '{"type":"turn.completed","usage":{"input_tokens":12,"output_tokens":4}}\n',
    stderr: "",
    startedAt,
    finishedAt: startedAt + 10,
    timedOut: false,
    ...overrides,
  };
}

async function gitRepository() {
  const root = await mkdtemp(path.join(tmpdir(), "mc-codex-adapter-"));
  await execFileAsync("git", ["init", "-q", root]);
  await execFileAsync("git", ["-C", root, "config", "user.name", "Fixture"]);
  await execFileAsync("git", ["-C", root, "config", "user.email", "fixture@example.invalid"]);
  await writeFile(path.join(root, "README.md"), "fixture\n");
  await execFileAsync("git", ["-C", root, "add", "README.md"]);
  await execFileAsync("git", ["-C", root, "commit", "-qm", "fixture"]);
  return root;
}

async function processCanExecute(pid: number): Promise<boolean> {
  try {
    if (process.platform === "linux") {
      const stat = await readFile(`/proc/${pid}/stat`, "utf8");
      const stateOffset = stat.lastIndexOf(")") + 2;
      const state = stat[stateOffset];
      return state !== "Z" && state !== "X";
    }
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe("CodexV1ExecutorAdapter", () => {
  it("declares the frozen codex/v1 lifecycle and repository mutation capability", () => {
    const adapter = new CodexV1ExecutorAdapter("/tmp/codex", vi.fn() as any);
    expect(adapter.capabilities().capabilityManifest).toMatchObject({
      identity: { adapterId: "codex", adapterVersion: "v1", harnessVersion: "0.146.0" },
      cancellation: { support: "PARTIAL", idempotentCleanup: true },
      filesystem: { write: "SUPPORTED" },
    });
  });

  it("rejects paths that escape the explicit repository sandbox", () => {
    const adapter = new CodexV1ExecutorAdapter("/tmp/codex", vi.fn() as any);
    expect(adapter.validateConfiguration({
      ...request,
      workingDirectory: "/tmp/other",
      allowedPaths: ["../secrets/**"],
    })).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: "workingDirectory" }),
      expect.objectContaining({ field: "allowedPaths" }),
    ]));
  });

  it("translates an exact reasoning effort and echoes the complete frozen route in provenance", async () => {
    const repositoryRoot = await gitRepository();
    const runner = vi.fn().mockResolvedValue(completion());
    const adapter = new CodexV1ExecutorAdapter("/tmp/codex", runner as any, resolvePinnedExecutableDigest, DARWIN_ARM64);
    const exactRequest = {
      ...request,
      repositoryRoot,
      workingDirectory: repositoryRoot,
      modelRouteDigest: `sha256:${"a".repeat(64)}`,
      providerRoute: "openai",
      reasoningConfig: { effort: "high" },
    };

    try {
      const result = await executeAdapter(adapter, exactRequest, { emit: () => undefined });
      expect(runner.mock.calls[0]?.[0].argv).toEqual(expect.arrayContaining([
        "-c",
        'model_reasoning_effort="high"',
      ]));
      expect(result.normalizedResult?.provenance).toMatchObject({
        modelRouteDigest: exactRequest.modelRouteDigest,
        providerRoute: "openai",
        reasoningConfig: { effort: "high" },
      });
    } finally {
      await rm(repositoryRoot, { recursive: true, force: true });
    }
  });

  it("admits the ChatGPT-auth credential route on persistent Codex", () => {
    const adapter = new CodexV1ExecutorAdapter("/tmp/codex", vi.fn() as any);
    expect(adapter.validateConfiguration({
      ...request,
      modelRouteDigest: `sha256:${"a".repeat(64)}`,
      provider: "openai",
      providerRoute: "codex-chatgpt-auth",
      reasoningConfig: { effort: "high" },
    }).filter((issue) => issue.field === "providerRoute")).toEqual([]);
  });

  it("fails closed instead of silently ignoring unsupported exact route controls", () => {
    const adapter = new CodexV1ExecutorAdapter("/tmp/codex", vi.fn() as any);
    expect(adapter.validateConfiguration({
      ...request,
      modelRouteDigest: `sha256:${"a".repeat(64)}`,
      providerRoute: "openrouter",
      reasoningConfig: { temperature: 0.2 },
    })).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: "providerRoute" }),
      expect.objectContaining({ field: "reasoningConfig.temperature" }),
    ]));
  });

  it("rejects an unsupported hard token cap before starting the producing process", async () => {
    const repositoryRoot = await gitRepository();
    const runner = vi.fn().mockResolvedValue(completion());
    const adapter = new CodexV1ExecutorAdapter("/tmp/codex", runner as any, resolvePinnedExecutableDigest, DARWIN_ARM64);
    try {
      const result = await executeAdapter(adapter, {
        ...request,
        repositoryRoot,
        workingDirectory: repositoryRoot,
        allowedPaths: ["README.md"],
        modelRouteDigest: `sha256:${"a".repeat(64)}`,
        providerRoute: "openai",
        reasoningConfig: { maxTokens: 100 },
      }, { emit: () => undefined });
      expect(result.normalizedResult?.status).toBe("FAILED");
      expect(runner).not.toHaveBeenCalled();
    } finally {
      await rm(repositoryRoot, { recursive: true, force: true });
    }
  });

  it("emits structured events without putting diagnostics or secrets in successful metadata", async () => {
    const repositoryRoot = await gitRepository();
    const runner = vi.fn().mockResolvedValue(completion());
    const adapter = new CodexV1ExecutorAdapter("/tmp/codex", runner as any, resolvePinnedExecutableDigest, DARWIN_ARM64);
    const events: any[] = [];
    const result = await executeAdapter(adapter, {
      ...request,
      repositoryRoot,
      workingDirectory: repositoryRoot,
    }, { emit: (event) => { events.push(event); } });

    expect(result).toMatchObject({ status: "COMPLETED", output: "Implemented and tested." });
    expect(events.map((event) => event.type)).toEqual([
      "EXECUTION_STARTED",
      "COMMAND_STARTED",
      "COMMAND_COMPLETED",
      "ARTIFACT_PRODUCED",
      "EXECUTION_COMPLETED",
    ]);
    expect(JSON.stringify(events)).not.toContain("OPENAI_API_KEY");
  });

  it("supports cancellation of an active execution", async () => {
    const repositoryRoot = await gitRepository();
    const runner = vi.fn(({ signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    }));
    const adapter = new CodexV1ExecutorAdapter("/tmp/codex", runner as any, resolvePinnedExecutableDigest, DARWIN_ARM64);
    const prepared = await adapter.prepare({
      ...request,
      repositoryRoot,
      workingDirectory: repositoryRoot,
    }, { emit: () => undefined });
    const handle = await adapter.execute(prepared);
    const execution = adapter.collectResult(handle);
    await vi.waitFor(() => expect(runner).toHaveBeenCalled());
    expect(await adapter.cancel(handle)).toBe(true);
    await expect(execution).resolves.toMatchObject({ status: "CANCELED" });
    await adapter.cleanup(handle);
  });

  it("passes only an explicit non-control-plane environment to Codex", () => {
    const child = codexChildEnvironment({
      PATH: "/usr/bin",
      HOME: "/tmp/home",
      CODEX_HOME: "/tmp/codex-home",
      MISSION_CONTROL_SERVICE_COMMAND_SECRET: "service-secret",
      GITHUB_APP_PRIVATE_KEY: "github-secret", // secret-scan: allow-fixture
      CONVEX_SERVICE_AUTH_TOKEN: "convex-secret",
      OPENAI_API_KEY: "provider-secret",
    });
    expect(child).toMatchObject({ PATH: "/usr/bin", HOME: "/tmp/home", CODEX_HOME: "/tmp/codex-home", CI: "true" });
    expect(child).not.toHaveProperty("MISSION_CONTROL_SERVICE_COMMAND_SECRET");
    expect(child).not.toHaveProperty("GITHUB_APP_PRIVATE_KEY");
    expect(child).not.toHaveProperty("CONVEX_SERVICE_AUTH_TOKEN");
    expect(child).not.toHaveProperty("OPENAI_API_KEY");
  });

  it("uses a strict workspace permission profile for repository-contained planning", () => {
    const args = commandArguments({
      ...request,
      isolation: "READ_ONLY",
      filesystemReadScope: "WORKSPACE_ONLY",
      repositoryRoot: "/var/lib/mission-control/planning/repository",
      workingDirectory: "/var/lib/mission-control/planning/repository",
      allowedPaths: ["."],
      deniedPaths: [".env", ".env.*"],
    }, "/tmp/result.json", "/tmp/result.schema.json");
    const overrides = args.flatMap((argument, index) => argument === "-c" ? [args[index + 1]] : []);

    expect(args).toContain("--strict-config");
    expect(args).not.toContain("--sandbox");
    expect(overrides).toContain(`default_permissions="${CODEX_WORKSPACE_PERMISSION_PROFILE}"`);
    expect(overrides.join("\n")).toContain('":workspace_roots"');
    expect(overrides.join("\n")).toContain('":minimal"="read"');
    expect(overrides.join("\n")).toContain("network.enabled=false");
    expect(args).not.toContain("--dangerously-bypass-approvals-and-sandbox");
  });

  it("builds a bounded remote invocation without acquiring control-plane authority", () => {
    const adapter = new CodexV1ExecutorAdapter("/opt/codex", vi.fn() as any);
    const exactRemoteRequest = {
      ...request,
      modelRouteDigest: `sha256:${"a".repeat(64)}`,
      providerRoute: "openrouter",
      reasoningConfig: { effort: "high" },
    };
    const invocation = adapter.createRemoteInvocation(exactRemoteRequest, {
      repositoryRoot: "/var/lib/mission-control/attempt/repository",
      resultPath: "/var/lib/mission-control/attempt/executor-result.json",
    });

    expect(invocation).toMatchObject({
      command: "/opt/codex",
      resultPath: "/var/lib/mission-control/attempt/executor-result.json",
      outputSchemaPath: "/var/lib/mission-control/attempt/factory-result.schema.json",
      outputSchema: expect.objectContaining({
        type: "object",
        additionalProperties: false,
        required: expect.arrayContaining(["status", "summary", "verificationCommands"]),
      }),
      prompt: request.prompt,
      allowedPaths: request.allowedPaths,
      timeoutMs: request.timeoutMs,
      provider: "openai",
      modelRouteDigest: exactRemoteRequest.modelRouteDigest,
      providerRoute: "openrouter",
      reasoningConfig: { effort: "high" },
    });
    expect(invocation.args).toEqual(expect.arrayContaining([
      "-a",
      "never",
      "--sandbox",
      "danger-full-access",
      "-C",
      "/var/lib/mission-control/attempt/repository",
      "-o",
      "/var/lib/mission-control/attempt/executor-result.json",
      "--output-schema",
      "/var/lib/mission-control/attempt/factory-result.schema.json",
    ]));
    expect(invocation.args).not.toContain("--dangerously-bypass-approvals-and-sandbox");
    expect(invocation.args.flatMap((argument, index, args) => argument === "-c" ? [args[index + 1]] : []))
      .toEqual([
        'model_provider="mission-control-openrouter"',
        'model_providers.mission-control-openrouter.name="OpenRouter"',
        'model_providers.mission-control-openrouter.base_url="https://openrouter.ai/api/v1"',
        'model_providers.mission-control-openrouter.env_key="OPENAI_API_KEY"',
        'model_providers.mission-control-openrouter.wire_api="responses"',
        "model_providers.mission-control-openrouter.supports_websockets=false",
        'model_reasoning_effort="high"',
      ]);
    expect(adapter.capabilities().authority).toEqual({
      worker: "NONE",
      verification: "NONE",
      publication: "NONE",
      acceptance: "NONE",
      memory: "NONE",
      observability: "NONE",
      learning: "NONE",
    });
  });

  it("binds request-scoped structured output without changing the frozen harness identity", () => {
    const adapter = new CodexV1ExecutorAdapter("/opt/codex", vi.fn() as any);
    const jsonSchema = {
      type: "object",
      additionalProperties: false,
      required: ["schema", "findings"],
      properties: {
        schema: { type: "string", enum: ["repository-research-packet/v1"] },
        findings: { type: "array", items: { type: "string" } },
      },
    };
    const invocation = adapter.createRemoteInvocation({
      ...request,
      isolation: "READ_ONLY",
      allowedPaths: ["**/*"],
      structuredOutput: { schemaId: "repository-research-packet/v1", jsonSchema },
    }, {
      repositoryRoot: "/var/lib/mission-control/planning/repository",
      resultPath: "/var/lib/mission-control/planning/research.json",
    });

    expect(invocation.outputSchema).toEqual(jsonSchema);
    expect(invocation.outputSchemaPath).toBe("/var/lib/mission-control/planning/factory-result.schema.json");
    expect(invocation.args).toContain(invocation.outputSchemaPath);
    expect(adapter.capabilities().capabilityManifest!.identity).toMatchObject({ adapterId: "codex", adapterVersion: "v1" });
  });

  it("rejects a frozen non-OpenRouter route before building a remote invocation", () => {
    const adapter = new CodexV1ExecutorAdapter("/opt/codex", vi.fn() as any);
    expect(() => adapter.createRemoteInvocation({
      ...request,
      modelRouteDigest: `sha256:${"a".repeat(64)}`,
      providerRoute: "openai",
    }, {
      repositoryRoot: "/var/lib/mission-control/attempt/repository",
      resultPath: "/var/lib/mission-control/attempt/executor-result.json",
    })).toThrow(/providerRoute.*openrouter/);
  });

  it.skipIf(process.platform === "win32")("cancels the dedicated owned executor process group", async () => {
    const repositoryRoot = await gitRepository();
    const executable = path.join(repositoryRoot, "codex-tree-stub.sh");
    const childPidPath = path.join(repositoryRoot, "child.pid");
    await writeFile(executable, `#!/bin/sh
sleep 60 &
printf '%s' "$!" > "${childPidPath}"
wait
`);
    await chmod(executable, 0o700);

    try {
      const adapter = new CodexV1ExecutorAdapter(executable, undefined, resolvePinnedExecutableDigest, DARWIN_ARM64);
      const started = vi.fn();
      const terminated = vi.fn();
      const prepared = await adapter.prepare({
        ...request,
        repositoryRoot,
        workingDirectory: repositoryRoot,
      }, { emit: () => undefined, processObserver: { started, terminated } });
      const handle = await adapter.execute(prepared);
      const execution = adapter.collectResult(handle);
      await vi.waitFor(() => expect(access(childPidPath)).resolves.toBeUndefined());
      const childPid = Number(await readFile(childPidPath, "utf8"));
      expect(Number.isSafeInteger(childPid)).toBe(true);
      const processGroupId = started.mock.calls[0][0].pid;
      expect(codexOwnedProcessGroupExists(processGroupId)).toBe(true);
      expect(await processCanExecute(childPid)).toBe(true);
      expect(await adapter.cancel(handle)).toBe(true);
      await expect(execution).resolves.toMatchObject({ status: "CANCELED" });
      await adapter.cleanup(handle);
      expect(terminated).toHaveBeenCalledWith(expect.objectContaining({ pid: processGroupId }));
      await vi.waitFor(async () => {
        expect(await processCanExecute(processGroupId)).toBe(false);
        expect(await processCanExecute(childPid)).toBe(false);
      }, { timeout: 7_000 });
    } finally {
      await rm(repositoryRoot, { recursive: true, force: true });
    }
  }, 15_000);

  it("closes the Codex CLI stdin pipe so an explicit prompt can start", async () => {
    const repositoryRoot = await gitRepository();
    const executable = path.join(repositoryRoot, "codex-stub.sh");
    await writeFile(executable, `#!/bin/sh
output=""
while [ "$#" -gt 0 ]; do
  if [ "$1" = "-o" ]; then
    shift
    output="$1"
  fi
  shift
done
if IFS= read -r _line; then
  exit 41
fi
printf '%s' 'Codex started after EOF.' > "$output"
printf '%s\n' '{"type":"thread.started"}' '{"type":"turn.completed","usage":{"input_tokens":1,"output_tokens":1}}'
`);
    await chmod(executable, 0o700);

    try {
      const adapter = new CodexV1ExecutorAdapter(executable, undefined, resolvePinnedExecutableDigest, DARWIN_ARM64);
      const started = vi.fn();
      const terminated = vi.fn();
      const result = await executeAdapter(adapter, {
        ...request,
        repositoryRoot,
        workingDirectory: repositoryRoot,
        timeoutMs: 2_000,
      }, { emit: () => undefined, processObserver: { started, terminated } });

      expect(result).toMatchObject({
        status: "COMPLETED",
        output: "Codex started after EOF.",
      });
      expect(started).toHaveBeenCalledOnce();
      expect(terminated).toHaveBeenCalledOnce();
      expect(terminated.mock.calls[0][0].pid).toBe(started.mock.calls[0][0].pid);
      expect(terminated.mock.calls[0][0].exitCode).toBe(0);
    } finally {
      await rm(repositoryRoot, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === "win32").each([
    { exitCode: 0, ignoreTerm: false, closePipesOnTerm: false },
    { exitCode: 7, ignoreTerm: false, closePipesOnTerm: false },
    { exitCode: 7, ignoreTerm: true, closePipesOnTerm: false },
    { exitCode: 7, ignoreTerm: false, closePipesOnTerm: true },
  ])("preserves owned exit $exitCode with inherited pipes (ignore TERM: $ignoreTerm, close pipes: $closePipesOnTerm)", async ({ exitCode, ignoreTerm, closePipesOnTerm }) => {
    const repositoryRoot = await gitRepository();
    const executable = path.join(repositoryRoot, "codex-open-stdio-stub.sh");
    const descendantPidPath = path.join(repositoryRoot, "descendant.pid");
    const readyPath = path.join(repositoryRoot, "descendant.ready");
    await writeFile(executable, `#!/bin/sh
output=""
while [ "$#" -gt 0 ]; do
  if [ "$1" = "-o" ]; then
    shift
    output="$1"
  fi
  shift
done
${ignoreTerm ? "trap '' TERM" : ""}
${closePipesOnTerm
  ? `"${process.execPath}" -e 'const fs = require("node:fs"); process.on("SIGTERM", () => { fs.closeSync(1); fs.closeSync(2); }); fs.writeFileSync("${readyPath}", "ready"); setInterval(() => {}, 1000);' &`
  : "sleep 60 &"}
printf '%s' "$!" > "${descendantPidPath}"
${closePipesOnTerm ? `while [ ! -f "${readyPath}" ]; do sleep 0.01; done` : ""}
printf '%s' 'output captured before owned exit' > "$output"
printf '%s\n' '{"type":"thread.started"}' '{"type":"turn.completed","usage":{"input_tokens":1,"output_tokens":1}}'
printf '%s\n' 'stderr captured before owned exit' >&2
exit ${exitCode}
`);
    await chmod(executable, 0o700);

    try {
      const adapter = new CodexV1ExecutorAdapter(executable, undefined, resolvePinnedExecutableDigest, DARWIN_ARM64);
      const started = vi.fn();
      const terminated = vi.fn();
      const startedAt = Date.now();
      const result = await executeAdapter(adapter, {
        ...request,
        repositoryRoot,
        workingDirectory: repositoryRoot,
        timeoutMs: 12_000,
      }, { emit: () => undefined, processObserver: { started, terminated } });

      expect(Date.now() - startedAt).toBeLessThan(ignoreTerm ? 9_000 : 3_000);
      expect(result).toMatchObject({
        status: exitCode === 0 ? "COMPLETED" : "FAILED",
        output: "output captured before owned exit",
        error: exitCode === 0 ? undefined : "stderr captured before owned exit\n",
      });
      expect(started).toHaveBeenCalledOnce();
      expect(terminated).toHaveBeenCalledOnce();
      expect(terminated).toHaveBeenCalledWith(expect.objectContaining({ exitCode }));
      const descendantPid = Number(await readFile(descendantPidPath, "utf8"));
      await vi.waitFor(async () => {
        expect(await processCanExecute(descendantPid)).toBe(false);
      }, { timeout: 2_000 });
    } finally {
      const pid = Number(await readFile(descendantPidPath, "utf8").catch(() => ""));
      if (Number.isSafeInteger(pid) && pid > 0) {
        try { process.kill(pid, "SIGKILL"); } catch { /* already reaped */ }
      }
      await rm(repositoryRoot, { recursive: true, force: true });
    }
  }, 20_000);

  it.skipIf(process.platform === "win32").each(["timeout", "cancel", "output-limit"] as const)(
    "cleans real processes after %s", async (mode) => {
      const repositoryRoot = await gitRepository();
      const executable = path.join(repositoryRoot, "codex-lifecycle-stub.js");
      await writeFile(executable, `#!${process.execPath}
${mode === "output-limit" ? "process.stdout.write('x'.repeat(21 * 1024 * 1024));" : "process.on('SIGTERM', () => {});"}
setInterval(() => {}, 1000);
`);
      await chmod(executable, 0o700);
      const started = vi.fn();
      const terminated = vi.fn();
      const adapter = new CodexV1ExecutorAdapter(executable, undefined, resolvePinnedExecutableDigest, DARWIN_ARM64);
      const prepared = await adapter.prepare({ ...request, repositoryRoot, workingDirectory: repositoryRoot,
        timeoutMs: mode === "timeout" ? 1_000 : 15_000,
      }, { emit: () => undefined, processObserver: { started, terminated } });
      const handle = await adapter.execute(prepared);
      try {
        if (mode === "cancel") {
          await vi.waitFor(() => expect(started).toHaveBeenCalledOnce());
          await adapter.cancel(handle);
        }
        const result = await adapter.collectResult(handle);
        expect(result.normalizedResult?.status).toBe(mode === "timeout" ? "TIMED_OUT" : mode === "cancel" ? "CANCELED" : "FAILED");
        if (mode === "timeout") expect(result.error).toContain("timed out after 1000ms");
        if (mode === "output-limit") expect(result.error).toContain("20 MB runtime limit");
        expect(started).toHaveBeenCalledOnce();
        expect(terminated).toHaveBeenCalledOnce();
        await vi.waitFor(async () => expect(await processCanExecute(started.mock.calls[0][0].pid)).toBe(false));
      } finally {
        const pid = started.mock.calls[0]?.[0]?.pid;
        if (pid) { try { process.kill(-pid, "SIGKILL"); } catch { /* already reaped */ } }
        await adapter.cleanup(handle);
        await rm(repositoryRoot, { recursive: true, force: true });
      }
    }, 20_000,
  );

  it("rejects executable drift before invoking the harness runner", async () => {
    const repositoryRoot = await gitRepository();
    const executable = path.join(repositoryRoot, "unqualified-codex-stub.sh");
    const runner = vi.fn().mockResolvedValue(completion());
    await writeFile(executable, "#!/bin/sh\nexit 0\n");
    await chmod(executable, 0o700);

    try {
      const adapter = new CodexV1ExecutorAdapter(executable, runner as any);
      await expect(executeAdapter(adapter, {
        ...request,
        repositoryRoot,
        workingDirectory: repositoryRoot,
      }, { emit: () => undefined })).rejects.toThrow(/frozen runtime-artifact identity/);
      expect(runner).not.toHaveBeenCalled();
    } finally {
      await rm(repositoryRoot, { recursive: true, force: true });
    }
  });
});

async function executeAdapter(
  adapter: CodexV1ExecutorAdapter,
  input: ExecutorRequest,
  context: HarnessExecutionContext,
) {
  const prepared = await adapter.prepare(input, context);
  const handle = await adapter.execute(prepared);
  try {
    return await adapter.collectResult(handle);
  } finally {
    await adapter.cleanup(handle);
  }
}

// Native digest of @openai/codex@0.146.0-linux-x64 (vendor/x86_64-unknown-linux-musl/bin/codex),
// recorded by the remote-sandbox image qualification. Used here only as an
// identity that is NOT admitted for any persistent-worker host.
const LINUX_X64_CODEX_0_146_0_NATIVE_SHA256 = "2e863156ed35ecc5253b1e2f907a9143077b9f7cb51942070c61996471ff6e04";
const LINUX_ARM64_CODEX_0_146_0_NATIVE_SHA256 = "cb5e8cb8a333a408ce6adbe0d4fad1845c69772c2216af7c1f88c98a11460dc6";
// Qualified exe.dev remote-sandbox image (remote-sandbox-final-blocker-qualification-v1).
const REMOTE_IMAGE_DIGEST = "sha256:41a66f1d6f7b90618a6c58fb9a1a336ef69ab2794fc1322233e4a5d9788782b8";
const DARWIN_ARM64 = { platform: "darwin", arch: "arm64" } as const;
const LINUX_X64 = { platform: "linux", arch: "x64" } as const;
const LINUX_ARM64 = { platform: "linux", arch: "arm64" } as const;
const DARWIN_X64 = { platform: "darwin", arch: "x64" } as const;

async function npmCodexLayout() {
  const root = await mkdtemp(path.join(tmpdir(), "mc-codex-layout-"));
  const modules = path.join(root, "node_modules");
  const wrapper = path.join(modules, "@openai", "codex", "bin", "codex.js");
  await mkdir(path.dirname(wrapper), { recursive: true });
  await writeFile(wrapper, "#!/usr/bin/env node\n");
  const native = async (base: string, packageName: string, triple: string, content: string) => {
    const packageRoot = path.join(base, "@openai", packageName);
    const binary = path.join(packageRoot, "vendor", triple, "bin", "codex");
    await mkdir(path.dirname(binary), { recursive: true });
    await writeFile(path.join(packageRoot, "package.json"), "{}\n");
    await writeFile(binary, content);
    return binary;
  };
  const nestedModules = path.join(modules, "@openai", "codex", "node_modules");
  return {
    root,
    wrapper,
    hoistedLinuxX64: await native(modules, "codex-linux-x64", "x86_64-unknown-linux-musl", "linux-x64-native"),
    nestedLinuxArm64: await native(nestedModules, "codex-linux-arm64", "aarch64-unknown-linux-musl", "linux-arm64-native"),
    hoistedDarwinArm64: await native(modules, "codex-darwin-arm64", "aarch64-apple-darwin", "darwin-hoisted"),
    nestedDarwinArm64: await native(nestedModules, "codex-darwin-arm64", "aarch64-apple-darwin", "darwin-nested"),
  };
}

async function versionOnlyCodex() {
  const root = await mkdtemp(path.join(tmpdir(), "mc-codex-health-"));
  const executable = path.join(root, "codex");
  // Reports the evaluated version but fails every other command, so a host
  // that clears the digest gate is stopped by the containment probe, never READY.
  await writeFile(executable, '#!/bin/sh\nif [ "$1" = "--version" ]; then echo "codex-cli 0.146.0"; exit 0; fi\nexit 3\n');
  await chmod(executable, 0o700);
  return { root, executable };
}

describe("Codex native runtime platform binding", () => {
  it("keys evaluated native digests by Codex version and exact host platform", () => {
    expect(CODEX_PINNED_NATIVE_DIGESTS).toEqual({
      "0.146.0": { "darwin-arm64": CODEX_V1_RUNTIME_ARTIFACT.executableSha256 },
    });
    expect(codexPinnedNativeDigest("0.146.0", DARWIN_ARM64)).toBe(CODEX_V1_RUNTIME_ARTIFACT.executableSha256);
    for (const target of [LINUX_X64, LINUX_ARM64, DARWIN_X64, { platform: "win32", arch: "x64" }] as const) {
      expect(codexPinnedNativeDigest("0.146.0", target)).toBeUndefined();
    }
    expect(codexPinnedNativeDigest("0.163.0", DARWIN_ARM64)).toBeUndefined();
    expect(codexPinnedNativeDigest("toString", DARWIN_ARM64)).toBeUndefined();
  });

  it.skipIf(process.platform === "win32")("resolves the native binary the npm wrapper launches for each supported platform", async () => {
    const layout = await npmCodexLayout();
    try {
      expect(await codexNativeExecutable(layout.wrapper, LINUX_X64)).toBe(layout.hoistedLinuxX64);
      expect(await codexNativeExecutable(layout.wrapper, LINUX_ARM64)).toBe(layout.nestedLinuxArm64);
      // Node resolves the nested platform package before a hoisted one.
      expect(await codexNativeExecutable(layout.wrapper, DARWIN_ARM64)).toBe(layout.nestedDarwinArm64);
      // Unsupported platform: the wrapper itself is digested and can never match a pin.
      expect(await codexNativeExecutable(layout.wrapper, DARWIN_X64)).toBe(layout.wrapper);
      expect(await codexNativeExecutable(layout.wrapper, { platform: "linux", arch: "ia32" })).toBe(layout.wrapper);
      // No platform package installed: nothing to digest, so the gate fails closed.
      const bareRoot = await mkdtemp(path.join(tmpdir(), "mc-codex-bare-"));
      try {
        const bareWrapper = path.join(bareRoot, "node_modules", "@openai", "codex", "bin", "codex.js");
        await mkdir(path.dirname(bareWrapper), { recursive: true });
        await writeFile(bareWrapper, "#!/usr/bin/env node\n");
        expect(await codexNativeExecutable(bareWrapper, LINUX_X64)).toBeNull();
        expect(await executableDigest(bareWrapper, LINUX_X64)).toBeNull();
      } finally {
        await rm(bareRoot, { recursive: true, force: true });
      }
      const direct = layout.hoistedLinuxX64;
      expect(await codexNativeExecutable(direct, LINUX_X64)).toBe(direct);
      expect(await executableDigest(layout.wrapper, LINUX_X64))
        .toBe(createHash("sha256").update("linux-x64-native").digest("hex"));
    } finally {
      await rm(layout.root, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === "win32").each([LINUX_X64, LINUX_ARM64, DARWIN_X64])(
    "never reuses the darwin-arm64 evaluation for a %o host",
    async (target) => {
      const { root, executable } = await versionOnlyCodex();
      try {
        const macDigest = vi.fn(async () => CODEX_V1_RUNTIME_ARTIFACT.executableSha256);
        const health = await new CodexV1ExecutorAdapter(executable, vi.fn() as any, macDigest, target).health();
        expect(health).toMatchObject({ status: "UNAVAILABLE", details: expect.stringMatching(/evaluated platform digest/) });
        expect(macDigest).toHaveBeenCalledWith(executable, target);
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    },
  );

  it.skipIf(process.platform === "win32")("keeps a Linux host UNAVAILABLE without its own pinned digest", async () => {
    const { root, executable } = await versionOnlyCodex();
    try {
      const linuxDigest = async () => LINUX_X64_CODEX_0_146_0_NATIVE_SHA256;
      await expect(new CodexV1ExecutorAdapter(executable, vi.fn() as any, linuxDigest, LINUX_X64).health())
        .resolves.toMatchObject({ status: "UNAVAILABLE", details: expect.stringMatching(/evaluated platform digest/) });
      // Control: the admitted platform clears the digest gate and reaches the containment probe.
      await expect(new CodexV1ExecutorAdapter(executable, vi.fn() as any, resolvePinnedExecutableDigest, DARWIN_ARM64).health())
        .resolves.toMatchObject({ status: "UNAVAILABLE", details: expect.stringMatching(/containment probe/) });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("binds admission to the platform executable so a Linux artifact cannot satisfy a Mac-qualified profile", async () => {
    const linuxArtifact = { ...CODEX_V1_RUNTIME_ARTIFACT, executableSha256: LINUX_X64_CODEX_0_146_0_NATIVE_SHA256 };
    expect(harnessRuntimeArtifactDigest(linuxArtifact)).not.toBe(harnessRuntimeArtifactDigest(CODEX_V1_RUNTIME_ARTIFACT));
    const runner = vi.fn().mockResolvedValue(completion());
    const adapter = new CodexV1ExecutorAdapter("/tmp/codex", runner as any, async () => LINUX_X64_CODEX_0_146_0_NATIVE_SHA256, LINUX_X64);
    // The host's own binary matches its identity but is not admitted for local execution.
    expect(adapter.capabilities().runtimeArtifact).toEqual(linuxArtifact);
    await expect(adapter.prepare(request, { emit: () => undefined })).rejects.toThrow(/frozen runtime-artifact identity/);
    // Mac evidence on a Linux host is refused too.
    const reused = new CodexV1ExecutorAdapter("/tmp/codex", runner as any, resolvePinnedExecutableDigest, LINUX_X64);
    await expect(reused.prepare(request, { emit: () => undefined })).rejects.toThrow(/frozen runtime-artifact identity/);
    expect(runner).not.toHaveBeenCalled();
  });

  it("advertises the runtime identity of its own platform, never the darwin identity elsewhere", () => {
    const advertised = (target: { platform: string; arch: string }) =>
      new CodexV1ExecutorAdapter("/tmp/codex", vi.fn() as any, undefined, target).capabilities().runtimeArtifact;
    expect(advertised(DARWIN_ARM64)).toEqual(CODEX_V1_RUNTIME_ARTIFACT);
    expect(advertised(LINUX_X64)).toEqual({ ...CODEX_V1_RUNTIME_ARTIFACT, executableSha256: LINUX_X64_CODEX_0_146_0_NATIVE_SHA256 });
    expect(advertised(LINUX_ARM64)).toEqual({ ...CODEX_V1_RUNTIME_ARTIFACT, executableSha256: LINUX_ARM64_CODEX_0_146_0_NATIVE_SHA256 });
    for (const target of [LINUX_X64, LINUX_ARM64]) {
      expect(harnessRuntimeArtifactDigest(advertised(target))).not.toBe(harnessRuntimeArtifactDigest(CODEX_V1_RUNTIME_ARTIFACT));
    }
    expect(() => advertised(DARWIN_X64)).toThrow(/no codex\/v1 runtime identity for darwin-x64/);
    for (const [version, pins] of Object.entries(CODEX_PINNED_NATIVE_DIGESTS)) {
      for (const [platformKey, digest] of Object.entries(pins)) {
        const [platform, arch] = platformKey.split("-");
        expect(codexHostRuntimeArtifact({ platform, arch }, version).executableSha256).toBe(digest);
      }
    }
  });

  it("runs remote-only without a local runtime and refuses local execution", async () => {
    const runner = vi.fn().mockResolvedValue(completion());
    const resolver = vi.fn(async () => LINUX_X64_CODEX_0_146_0_NATIVE_SHA256);
    const adapter = new CodexV1ExecutorAdapter("codex", runner as any, resolver, LINUX_X64, { remoteOnlyImageDigest: REMOTE_IMAGE_DIGEST });
    const capabilities = adapter.capabilities();
    expect(capabilities.executionBackends).toEqual(["remote-sandbox"]);
    expect(capabilities.runtimeArtifact).toEqual({
      schemaVersion: "harness-runtime-artifact/v1",
      kind: "CONTAINER_IMAGE",
      name: "codex-image",
      version: "0.146.0",
      executableSha256: null,
      imageDigest: REMOTE_IMAGE_DIGEST,
    });
    await expect(adapter.prepare(request, { emit: () => undefined })).rejects.toThrow(/remote-only/);
    expect(resolver).not.toHaveBeenCalled();
    expect(runner).not.toHaveBeenCalled();
    expect(adapter.createRemoteInvocation(request,
      { repositoryRoot: "/var/lib/mission-control/attempt/repository", resultPath: "/var/lib/mission-control/attempt/executor-result.json" }).command)
      .toBe("codex");
    for (const invalid of ["", "sha256:abc", `sha256:${"A".repeat(64)}`, "a".repeat(64)]) {
      expect(() => new CodexV1ExecutorAdapter("codex", undefined, undefined, LINUX_X64, { remoteOnlyImageDigest: invalid }))
        .toThrow(/remote-only image digest/);
    }
  });
});
