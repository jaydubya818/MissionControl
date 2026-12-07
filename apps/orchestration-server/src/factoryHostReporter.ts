import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { ConvexHttpClient } from "convex/browser";
import { ConvexActions } from "./convexCalls.js";
import { createSignedServiceCommand } from "./serviceCommandClient.js";
import { canonicalGithubRepositoryFromRemote } from "./factoryRepositoryIdentity.js";
import { attestLocalQualificationRepository, type LocalQualificationRepositoryBinding } from "./localQualificationRepository.js";
import type { HarnessCapabilityManifest, HarnessRuntimeArtifactIdentity } from "@mission-control/workflow-engine";

const execFileAsync = promisify(execFile);

export interface FactoryHostReporterConfig {
  projectId: string;
  repositoryId: string;
  hostId: string;
  sessionId: string;
  checkoutRoot: string;
  localQualificationRepository?: LocalQualificationRepositoryBinding;
  maxConcurrentRuns: number;
  getCurrentRuns: () => number;
  approvedModelIds?: string[];
  networkPolicyStatus?: "READY" | "BLOCKED" | "UNKNOWN";
  secretPolicyStatus?: "READY" | "BLOCKED" | "UNKNOWN";
  hostRuntimeType: string;
  executionBackends: string[];
  supportedExecutors: Array<{
    adapter: string;
    version: string;
    capabilityManifestSha256: string;
    effectiveConfigSha256: string;
    runtimeArtifact: HarnessRuntimeArtifactIdentity;
    runtimeArtifactSha256: string;
    capabilityManifest: HarnessCapabilityManifest;
    supportsCancel: boolean;
    supportsResume: boolean;
    isolationModes: Array<"READ_ONLY" | "WORKSPACE_WRITE">;
  }>;
  sandboxCapabilities: string[];
  factoryVersionBindings?: Array<{
    factoryDefinitionVersionId: string;
    factoryConfigurationDigest: string;
    adapter: string;
    version: string;
    capabilityManifestSha256: string;
    effectiveConfigSha256: string;
    runtimeArtifactSha256?: string;
    executionBackend: string;
    sandboxProfileDigest?: string;
    repositoryId: string;
  } & (
    | { provider: string; model: string; modelRouteDigest: string; inferenceConstraint?: never }
    | { executionBackend: "isolated-container"; provider?: never; model?: never; modelRouteDigest?: never;
        inferenceConstraint: { schema: "factory-inference-constraint/v1"; mode: "DENIED" }; runtimeArtifactSha256: string; sandboxProfileDigest: string }
  )>;
  readiness?: "STARTING" | "READY" | "DRAINING" | "BLOCKED";
  draining?: boolean;
  intervalMs?: number;
  onError?: (error: unknown) => void;
}

export interface FactoryCheckoutObservation {
  repository: string;
  checkoutRoot: string;
  observedBranch?: string;
  observedCommit: string;
  baseBranch: string;
  baseCommit: string;
  dirty: boolean;
}

export function factorySandboxCapabilities(options: {
  githubAppPublicationReady: boolean;
  remoteSandboxBackendReady: boolean;
}) {
  return [
    "git-worktree",
    "workspace-write",
    "read-only",
    ...(options.githubAppPublicationReady ? ["github-app-publication"] : []),
    ...(options.remoteSandboxBackendReady ? ["remote-sandbox", "sandbox-provider:exe-dev"] : []),
  ];
}

const ROUTE_HEALTH_REPORT_MS = 30 * 60_000;

export class FactoryHostReporter {
  private timer: ReturnType<typeof setInterval> | null = null;
  private reporting = false;
  private lastRouteHealthAt = 0;

  constructor(
    private readonly client: ConvexHttpClient,
    private readonly config: FactoryHostReporterConfig,
  ) {}

  async start() {
    if (this.timer) return;
    const intervalMs = Math.max(30_000, this.config.intervalMs ?? 300_000);
    const report = () => void this.report().catch((error) => this.config.onError?.(error));
    this.timer = setInterval(report, intervalMs);
    try {
      await this.report();
    } catch (error) {
      this.config.onError?.(error);
      throw error;
    }
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async report() {
    if (this.reporting) return;
    this.reporting = true;
    try {
      const localObservation = this.config.localQualificationRepository
        ? await attestLocalQualificationRepository(this.config.localQualificationRepository) : undefined;
      const observation = localObservation ? {
        repository: `local-qualification/${this.config.localQualificationRepository!.fixtureId}`,
        checkoutRoot: localObservation.root, observedBranch: "main", observedCommit: localObservation.baselineCommit,
        baseBranch: "main", baseCommit: localObservation.baselineCommit, dirty: false,
      } : await inspectFactoryCheckout(this.config.checkoutRoot);
      const now = Date.now();
      const payload = {
        projectId: this.config.projectId,
        repositoryId: this.config.repositoryId,
        hostId: this.config.hostId,
        repository: observation.repository,
        checkoutRoot: observation.checkoutRoot,
        localQualificationObservation: localObservation,
        observedBranch: observation.observedBranch,
        observedCommit: observation.observedCommit,
        baseBranch: observation.baseBranch,
        baseCommit: observation.baseCommit,
        dirty: observation.dirty,
        runtime: `node ${process.version} ${process.platform}/${process.arch}`,
        approvedModelIds: this.config.approvedModelIds,
        networkPolicyStatus: this.config.networkPolicyStatus,
        secretPolicyStatus: this.config.secretPolicyStatus,
        maxConcurrentRuns: this.config.maxConcurrentRuns,
        currentRuns: this.config.getCurrentRuns(),
        workerRuntime: {
          sessionId: this.config.sessionId,
          hostRuntimeType: this.config.hostRuntimeType,
          executionBackends: this.config.executionBackends,
          supportedExecutors: this.config.supportedExecutors.map((executor) => ({
            adapter: executor.adapter,
            version: executor.version,
            capabilityManifestSha256: executor.capabilityManifestSha256,
            effectiveConfigSha256: executor.effectiveConfigSha256,
            runtimeArtifact: executor.runtimeArtifact,
            runtimeArtifactSha256: executor.runtimeArtifactSha256,
            capabilityManifest: executor.capabilityManifest,
            supportsCancel: executor.supportsCancel,
            supportsResume: executor.supportsResume,
            isolationModes: executor.isolationModes,
          })),
          sandboxCapabilities: this.config.sandboxCapabilities,
          repositoryAccess: [{ repositoryId: this.config.repositoryId, access: "READ_WRITE" }],
          ...(this.config.factoryVersionBindings
            ? { factoryVersionBindings: this.config.factoryVersionBindings }
            : {}),
          readiness: this.config.readiness ?? "READY",
          draining: this.config.draining ?? false,
        },
        attestedAt: now,
        status: observation.dirty ? "DIRTY" : "READY",
        checkedAt: now,
      };
      const hostCommand = createSignedServiceCommand({
        capability: "hosts.report",
        projectId: this.config.projectId,
        repositoryId: this.config.repositoryId,
        payload,
      });
      await this.client.action(
        ConvexActions.serviceCommands.reportFactoryHost as any,
        hostCommand,
      );
      // The route report is a constant HEALTHY attestation of an unchanged binding, so it is repeated
      // rarely (30 minutes) instead of on every host report: four bindings cost about 20 Convex calls each time.
      const reportRoutes = now - this.lastRouteHealthAt >= ROUTE_HEALTH_REPORT_MS;
      if (reportRoutes) this.lastRouteHealthAt = now;
      for (const binding of reportRoutes ? this.config.factoryVersionBindings ?? [] : []) {
        if (binding.executionBackend === "isolated-container") continue;
        const command = createSignedServiceCommand({
          capability: "models.report-exact-route-health",
          projectId: this.config.projectId,
          repositoryId: this.config.repositoryId,
          payload: {
            factoryDefinitionVersionId: binding.factoryDefinitionVersionId,
            expectedRouteDigest: binding.modelRouteDigest,
            availability: "HEALTHY",
          },
        });
        await this.client.action(
          ConvexActions.serviceCommands.reportExactModelRouteHealth as any,
          command,
        );
      }
    } finally {
      this.reporting = false;
    }
  }
}

export async function inspectFactoryCheckout(cwd: string): Promise<FactoryCheckoutObservation> {
  const [checkoutRoot, remoteUrl, branch, commit, status, remoteHead] = await Promise.all([
    git(cwd, ["rev-parse", "--show-toplevel"]),
    git(cwd, ["remote", "get-url", "origin"]),
    git(cwd, ["branch", "--show-current"]),
    git(cwd, ["rev-parse", "HEAD"]),
    // Attempt worktrees and worker journals are host-owned runtime state. They
    // live beneath the checkout for bounded path ownership but are not source
    // changes and must not make an otherwise clean source checkout ineligible.
    git(cwd, ["status", "--porcelain=v1", "--untracked-files=all", "--", ".", ":(exclude).mission-control/**"]),
    gitOptional(cwd, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]),
  ]);
  const baseBranch = remoteHead?.replace(/^origin\//, "") || branch;
  if (!baseBranch) throw new Error("Factory checkout cannot resolve its default branch");
  const baseCommit = remoteHead
    ? await git(cwd, ["rev-parse", `refs/remotes/${remoteHead}`])
    : commit;
  return {
    repository: canonicalRepositoryFromRemote(remoteUrl),
    checkoutRoot,
    observedBranch: branch || undefined,
    observedCommit: commit,
    baseBranch,
    baseCommit,
    dirty: Boolean(status),
  };
}

async function gitOptional(cwd: string, args: string[]) {
  try {
    return await git(cwd, args);
  } catch {
    return undefined;
  }
}

export const canonicalRepositoryFromRemote = canonicalGithubRepositoryFromRemote;

async function git(cwd: string, args: string[]) {
  const result = await execFileAsync("git", args, {
    cwd,
    env: process.env,
    maxBuffer: 2 * 1024 * 1024,
  });
  return result.stdout.trim();
}
