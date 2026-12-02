import "./support/domainFunctions.fixture";
import { createHash, createHmac } from "node:crypto";
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CODEX_V1_HARNESS_MANIFEST,
  CODEX_V1_RUNTIME_ARTIFACT,
  harnessCapabilityManifestDigest,
  harnessRuntimeArtifactDigest,
} from "@mission-control/workflow-engine";
import {
  claimFactoryAttempt,
  renewFactoryAttempt,
  reportFactoryAttempt,
  resolveWorkOrderScope,
} from "../serviceCommands";
import { reportServiceInternal } from "../workspaceHostBindings";
import { requireRepositoryDispatchAdmission } from "../factory/incidentControls";
import { setMode } from "../operatorControls";
import { getEffectiveOperatorControl } from "../lib/operatorControls";
import { FACTORY_PERMISSIONS, requireWorkspacePermission } from "../lib/companyAccess";
import { canonicalServiceCommand } from "../lib/serviceCommandAuth";
import {
  factoryWorkerEligibility,
  type FactoryWorkerCandidate,
  type FactoryWorkerRequirements,
} from "../lib/factoryWorkerRuntime";
import { handler, memoryDb, operatorCtx, type Row } from "./helpers/memoryDb.fixture";

/**
 * Portfolio isolation: two projects in one tenant (A1, A2) and a second tenant (B).
 * Every case exercises the real registered handler or library boundary against an
 * indexed in-memory database (helpers/memoryDb.fixture). This proves scope enforcement, not Convex's
 * transaction scheduler, a live worker, or a deployed authorization configuration.
 */

const TENANT_A = "tenant-a";
const TENANT_B = "tenant-b";

function portfolioSeed(): Record<string, Row[]> {
  return {
    tenants: [
      { _id: TENANT_A, name: "Qualification A", slug: "qual-a", active: true },
      { _id: TENANT_B, name: "Qualification B", slug: "qual-b", active: true },
    ],
    projects: [
      { _id: "project-a1", tenantId: TENANT_A, name: "A1", slug: "a1", githubRepo: "qual/a1" },
      { _id: "project-a2", tenantId: TENANT_A, name: "A2", slug: "a2", githubRepo: "qual/a2" },
      { _id: "project-b", tenantId: TENANT_B, name: "B", slug: "b", githubRepo: "qual/b" },
    ],
    workspaceRepositories: [
      { _id: "repo-a1", tenantId: TENANT_A, projectId: "project-a1", repository: "qual/a1", defaultBranch: "main", status: "READY" },
      { _id: "repo-a2", tenantId: TENANT_A, projectId: "project-a2", repository: "qual/a2", defaultBranch: "main", status: "READY" },
      { _id: "repo-b", tenantId: TENANT_B, projectId: "project-b", repository: "qual/b", defaultBranch: "main", status: "READY" },
    ],
    operators: [
      { _id: "op-owner-a", tenantId: TENANT_A, authId: "auth-owner-a", email: "a@example.invalid", name: "Owner A", active: true },
      { _id: "op-dev-a1", tenantId: TENANT_A, authId: "auth-dev-a1", email: "d@example.invalid", name: "Dev A1", active: true },
      { _id: "op-owner-b", tenantId: TENANT_B, authId: "auth-owner-b", email: "b@example.invalid", name: "Owner B", active: true },
    ],
    roles: [
      { _id: "role-owner-a", tenantId: TENANT_A, name: "Owner", permissions: ["settings.manage"] },
      { _id: "role-dev-a", tenantId: TENANT_A, name: "Developer", permissions: ["workorders.write"] },
      { _id: "role-owner-b", tenantId: TENANT_B, name: "Owner", permissions: ["settings.manage"] },
    ],
    roleAssignments: [
      { _id: "ra-owner-a", operatorId: "op-owner-a", roleId: "role-owner-a", scope: { type: "tenant", id: TENANT_A } },
      { _id: "ra-dev-a1", operatorId: "op-dev-a1", roleId: "role-dev-a", scope: { type: "project", id: "project-a1" } },
      { _id: "ra-owner-b", operatorId: "op-owner-b", roleId: "role-owner-b", scope: { type: "tenant", id: TENANT_B } },
    ],
    teamMemberships: [],
    orgMembers: [],
    featureFlags: [],
    operatorControls: [],
    workflowRuns: [],
  };
}

beforeEach(() => {
  vi.stubEnv("MC_ALLOW_ANONYMOUS_COMPANY_CONTEXT", "0");
});
afterEach(() => vi.unstubAllEnvs());

describe("operator read and write isolation across projects and tenants", () => {
  it("binds a project-scoped operator to its own project and an owner to its own tenant", async () => {
    const { db } = memoryDb(portfolioSeed());
    const developer = operatorCtx(db, "auth-dev-a1");
    await expect(requireWorkspacePermission(developer as any, "project-a1" as any, FACTORY_PERMISSIONS.VIEW))
      .resolves.toMatchObject({ actorId: "op-dev-a1" });
    await expect(requireWorkspacePermission(developer as any, "project-a2" as any, FACTORY_PERMISSIONS.VIEW))
      .rejects.toThrow("Workspace is unavailable or unauthorized.");
    await expect(requireWorkspacePermission(developer as any, "project-a1" as any, FACTORY_PERMISSIONS.APPROVE))
      .rejects.toThrow("does not permit this factory action");

    const ownerA = operatorCtx(db, "auth-owner-a");
    await expect(requireWorkspacePermission(ownerA as any, "project-a2" as any, FACTORY_PERMISSIONS.APPROVE))
      .resolves.toMatchObject({ actorId: "op-owner-a" });
    await expect(requireWorkspacePermission(ownerA as any, "project-b" as any, FACTORY_PERMISSIONS.VIEW))
      .rejects.toThrow("Company account is unavailable or unauthorized.");
  });

  it("keeps a workspace pause or kill inside the workspace that requested it", async () => {
    const { db, rows } = memoryDb(portfolioSeed());
    rows("workflowRuns").push(
      { _id: "run-a1", projectId: "project-a1", status: "RUNNING" },
      { _id: "run-b", projectId: "project-b", status: "RUNNING" },
    );
    await handler(setMode)(operatorCtx(db, "auth-owner-a"), {
      projectId: "project-a1", mode: "KILLED", reason: "incident contained to A1", userId: "op-owner-a",
    });
    expect((await getEffectiveOperatorControl(db, "project-a1" as any)).mode).toBe("KILLED");
    expect((await getEffectiveOperatorControl(db, "project-a2" as any)).mode).toBe("NORMAL");
    expect((await getEffectiveOperatorControl(db, "project-b" as any)).mode).toBe("NORMAL");
    expect((await db.get("run-a1")).cancellationRequestedAt).toBeTypeOf("number");
    expect((await db.get("run-b")).cancellationRequestedAt).toBeUndefined();

    await expect(handler(setMode)(operatorCtx(db, "auth-owner-a"), {
      projectId: "project-b", mode: "PAUSED", reason: "cross-tenant", userId: "op-owner-a",
    })).rejects.toThrow("Company account is unavailable or unauthorized.");
  });

  it("refuses an unscoped (global) operator mode write that would halt every tenant's dispatch", async () => {
    const { db, rows } = memoryDb(portfolioSeed());
    await expect(handler(setMode)(operatorCtx(db, null), {
      mode: "KILLED", reason: "anonymous global kill", userId: "anyone",
    })).rejects.toThrow("An authorized workspace is required");
    await expect(handler(setMode)(operatorCtx(db, "auth-owner-a"), {
      mode: "PAUSED", reason: "incident in tenant A", userId: "op-owner-a",
    })).rejects.toThrow("An authorized workspace is required");
    expect(rows("operatorControls")).toHaveLength(0);
    expect((await getEffectiveOperatorControl(db, "project-b" as any)).mode).toBe("NORMAL");
  });
});

describe("incident containment of repository dispatch", () => {
  it("denies dispatch only for the paused repository", async () => {
    const { db } = memoryDb({
      ...portfolioSeed(),
      repositoryDispatchControls: [
        { _id: "control-a1", tenantId: TENANT_A, projectId: "project-a1", repositoryId: "repo-a1", admission: "DENIED", generation: 1, updatedBy: "incident", updatedAt: 1 },
      ],
    });
    const ctx = { db } as any;
    await expect(requireRepositoryDispatchAdmission(ctx, "project-a1" as any, "repo-a1" as any))
      .rejects.toThrow("repository-dispatch-paused");
    await expect(requireRepositoryDispatchAdmission(ctx, "project-a2" as any, "repo-a2" as any)).resolves.toBeUndefined();
    await expect(requireRepositoryDispatchAdmission(ctx, "project-b" as any, "repo-b" as any)).resolves.toBeUndefined();
    await expect(requireRepositoryDispatchAdmission(ctx, "project-b" as any, undefined, "qual/b")).resolves.toBeUndefined();
  });

  it("fails closed when a dispatch projection is attributed to another project", async () => {
    const { db } = memoryDb({
      ...portfolioSeed(),
      repositoryDispatchControls: [
        { _id: "control-b", projectId: "project-a1", repositoryId: "repo-b", admission: "ENABLED", generation: 1, updatedBy: "x", updatedAt: 1 },
      ],
    });
    await expect(requireRepositoryDispatchAdmission({ db } as any, "project-b" as any, "repo-b" as any))
      .rejects.toThrow("repository-dispatch-control-scope-mismatch");
  });
});

const SERVICE_ID = "qualification-worker";
const SECRET = "portfolio-isolation-test-secret";
const NOW = Date.now();

function signedEnvelope(capability: string, scope: { projectId: string; repositoryId: string }, payloadJson: string, commandId: string) {
  const unsigned = {
    serviceId: SERVICE_ID, capability, projectId: scope.projectId, repositoryId: scope.repositoryId,
    commandId, issuedAt: NOW, expiresAt: NOW + 60_000,
    payloadDigest: `sha256=${createHash("sha256").update(payloadJson).digest("hex")}`,
  };
  return { ...unsigned, signature: `sha256=${createHmac("sha256", SECRET).update(canonicalServiceCommand(unsigned)).digest("hex")}` };
}

function serviceActionCtx(attemptScopes: Record<string, { projectId: string; repositoryId: string }>) {
  const mutations: string[] = [];
  const denials: any[] = [];
  const ctx = {
    runQuery: async (reference: any, args: any) => {
      const name = getFunctionName(reference);
      if (name === "factory/attempts:resolveScope") {
        const scope = attemptScopes[args.workflowRunId];
        if (!scope) throw new Error("Factory attempt is unavailable or unbound.");
        return { ...scope, workOrderId: `wo-${args.workflowRunId}`, factoryDefinitionVersionId: `ver-${args.workflowRunId}` };
      }
      throw new Error(`Unexpected query ${name}`);
    },
    runMutation: async (reference: any, args: any) => {
      const name = getFunctionName(reference);
      mutations.push(name);
      if (name === "serviceCommands:deny") { denials.push(args); return null; }
      if (name === "serviceCommands:claim") return { accepted: true, receiptId: `receipt-${mutations.length}` };
      if (name === "serviceCommands:complete") return null;
      if (name === "factory/attempts:claimInternal") return { claimed: true };
      if (name === "factory/attempts:renewInternal") return { renewed: true };
      if (name === "factory/attempts:reportInternal") return { reported: true };
      throw new Error(`Unexpected mutation ${name}`);
    },
  };
  return { ctx, mutations, denials };
}

describe("service identity scope for leases and reports", () => {
  beforeEach(() => {
    vi.stubEnv("MISSION_CONTROL_SERVICE_ID", SERVICE_ID);
    vi.stubEnv("MISSION_CONTROL_SERVICE_COMMAND_SECRET", SECRET);
  });

  const scopes = {
    "run-a1": { projectId: "project-a1", repositoryId: "repo-a1" },
    "run-a2": { projectId: "project-a2", repositoryId: "repo-a2" },
    "run-b": { projectId: "project-b", repositoryId: "repo-b" },
  };
  const operations = [
    ["attempts.claim", claimFactoryAttempt, "factory/attempts:claimInternal"],
    ["attempts.renew", renewFactoryAttempt, "factory/attempts:renewInternal"],
    ["attempts.report", reportFactoryAttempt, "factory/attempts:reportInternal"],
  ] as const;

  it.each(operations.flatMap(([capability, operation, internalName]) => [
    [capability, operation, internalName, "run-a2"],
    [capability, operation, internalName, "run-b"],
  ]))("denies %s on another project's Attempt before any lease mutation (%s, %s)", async (capability, operation, internalName, target) => {
    const { ctx, mutations, denials } = serviceActionCtx(scopes);
    const payloadJson = JSON.stringify({ workflowRunId: target, leaseId: "lease-a1", leaseDurationMs: 60_000,
      workerId: "worker-a1", workerSessionId: "session-a1", workerGeneration: 1, packet: {} });
    const envelope = signedEnvelope(capability, scopes["run-a1"], payloadJson, `cmd-${capability}-${target}`);
    await expect(handler(operation)(ctx, { envelope, payloadJson })).rejects.toThrow("command-scope-mismatch");
    expect(mutations).not.toContain(internalName);
    expect(mutations).not.toContain("serviceCommands:claim");
    expect(denials).toEqual([expect.objectContaining({ reason: "command-scope-mismatch", signatureStatus: "VALID" })]);
  });

  it.each(operations)("admits %s for the Attempt inside the signed project scope", async (capability, operation, internalName) => {
    const { ctx, mutations } = serviceActionCtx(scopes);
    const payloadJson = JSON.stringify({ workflowRunId: "run-a1", leaseId: "lease-a1", leaseDurationMs: 60_000,
      workerId: "worker-a1", workerSessionId: "session-a1", workerGeneration: 1, packet: {} });
    const envelope = signedEnvelope(capability, scopes["run-a1"], payloadJson, `cmd-ok-${capability}`);
    await handler(operation)(ctx, { envelope, payloadJson });
    expect(mutations).toContain(internalName);
  });

  it("rejects a project-A envelope whose signed scope was rewritten to project B", async () => {
    const { ctx, mutations, denials } = serviceActionCtx(scopes);
    const payloadJson = JSON.stringify({ workflowRunId: "run-b", leaseId: "lease", leaseDurationMs: 60_000 });
    const envelope = { ...signedEnvelope("attempts.claim", scopes["run-a1"], payloadJson, "cmd-rewrite"), ...scopes["run-b"] };
    await expect(handler(claimFactoryAttempt)(ctx, { envelope, payloadJson })).rejects.toThrow("signature-invalid");
    expect(mutations).toEqual(["serviceCommands:deny"]);
    expect(denials[0].reason).toBe("signature-invalid");
  });
});

describe("repository and Factory Version binding across projects", () => {
  function bindingSeed(): Record<string, Row[]> {
    return {
      ...portfolioSeed(),
      workOrders: [
        { _id: "wo-a1", projectId: "project-a1", repository: "qual/a1" },
        { _id: "wo-a1-foreign-repo", projectId: "project-a1", repository: "qual/b" },
      ],
      factoryDefinitions: [
        { _id: "fd-a1", tenantId: TENANT_A, projectId: "project-a1", repositoryId: "repo-a1", status: "ACTIVE", activeVersionId: "ver-a1" },
        { _id: "fd-b", tenantId: TENANT_B, projectId: "project-b", repositoryId: "repo-b", status: "ACTIVE", activeVersionId: "ver-b" },
      ],
      factoryDefinitionVersions: [
        { _id: "ver-a1", tenantId: TENANT_A, projectId: "project-a1", factoryDefinitionId: "fd-a1", repositoryId: "repo-a1", configurationDigest: "factory-v1-0000a1a1" },
        { _id: "ver-b", tenantId: TENANT_B, projectId: "project-b", factoryDefinitionId: "fd-b", repositoryId: "repo-b", configurationDigest: "factory-v1-0000bbbb" },
      ],
    };
  }

  it("refuses to dispatch an A WorkOrder through B's Factory Version or onto a foreign repository", async () => {
    const { db } = memoryDb(bindingSeed());
    const resolve = handler(resolveWorkOrderScope);
    await expect(resolve({ db }, { workOrderId: "wo-a1", factoryDefinitionVersionId: "ver-a1" }))
      .resolves.toEqual({ projectId: "project-a1", repositoryId: "repo-a1" });
    await expect(resolve({ db }, { workOrderId: "wo-a1", factoryDefinitionVersionId: "ver-b" }))
      .rejects.toThrow("Factory version is outside the WorkOrder workspace.");
    await expect(resolve({ db }, { workOrderId: "wo-a1-foreign-repo", factoryDefinitionVersionId: "ver-a1" }))
      .rejects.toThrow("WorkOrder repository does not match the active Factory version.");
  });

  const executor = {
    adapter: "codex",
    version: "v1",
    capabilityManifestSha256: harnessCapabilityManifestDigest(CODEX_V1_HARNESS_MANIFEST),
    effectiveConfigSha256: CODEX_V1_HARNESS_MANIFEST.effectiveConfigSha256,
    runtimeArtifact: CODEX_V1_RUNTIME_ARTIFACT,
    runtimeArtifactSha256: harnessRuntimeArtifactDigest(CODEX_V1_RUNTIME_ARTIFACT),
    capabilityManifest: CODEX_V1_HARNESS_MANIFEST,
    supportsCancel: true,
    supportsResume: false,
    isolationModes: ["READ_ONLY", "WORKSPACE_WRITE"] as Array<"READ_ONLY" | "WORKSPACE_WRITE">,
  };
  const versionBinding = (factoryDefinitionVersionId: string, repositoryId: string) => ({
    factoryDefinitionVersionId, repositoryId,
    factoryConfigurationDigest: "factory-v1-0000a1a1",
    adapter: executor.adapter, version: executor.version,
    capabilityManifestSha256: executor.capabilityManifestSha256,
    effectiveConfigSha256: executor.effectiveConfigSha256,
    provider: "openai", model: "gpt-fixture", modelRouteDigest: `sha256:${"c".repeat(64)}`,
    executionBackend: "persistent-worker",
  });
  const hostReport = (workerRuntime: Record<string, unknown>) => ({
    projectId: "project-a1", hostId: "worker-a1", repositoryId: "repo-a1", repository: "qual/a1",
    checkoutRoot: "/worker/checkouts", dirty: false, status: "READY", baseBranch: "main", baseCommit: "a".repeat(40),
    workerRuntime: {
      sessionId: "session-a1", hostRuntimeType: "persistent-worker", executionBackends: ["persistent-worker"],
      supportedExecutors: [executor], sandboxCapabilities: ["git-worktree", "workspace-write"],
      repositoryAccess: [{ repositoryId: "repo-a1", access: "READ_WRITE" }], readiness: "READY", draining: false,
      ...workerRuntime,
    },
  });

  it("registers a worker inside its own project and repository scope", async () => {
    const { db, rows } = memoryDb(bindingSeed());
    await handler(reportServiceInternal)({ db }, hostReport({}));
    expect(rows("workspaceHostBindings")).toEqual([expect.objectContaining({ projectId: "project-a1", repositoryId: "repo-a1", hostId: "worker-a1" })]);
  });

  it.each([
    ["repository access to B's repository", { repositoryAccess: [{ repositoryId: "repo-a1", access: "READ_WRITE" }, { repositoryId: "repo-b", access: "READ_WRITE" }] },
      "Worker runtime repository access cannot exceed its workspace scope"],
    ["repository access to a sibling project's repository", { repositoryAccess: [{ repositoryId: "repo-a1", access: "READ_WRITE" }, { repositoryId: "repo-a2", access: "READ_WRITE" }] },
      "Worker runtime repository access cannot exceed its workspace scope"],
    ["a version binding that names B's repository", { factoryVersionBindings: [versionBinding("ver-b", "repo-b")] },
      "Worker Factory Version bindings cannot exceed the bound repository scope"],
    ["A's repository bound to B's Factory Version", { factoryVersionBindings: [versionBinding("ver-b", "repo-a1")] },
      "Worker Factory Version attestation does not match canonical configuration"],
  ])("refuses a project-A worker that advertises %s", async (_label, runtime, message) => {
    const { db, rows } = memoryDb(bindingSeed());
    await expect(handler(reportServiceInternal)({ db }, hostReport(runtime))).rejects.toThrow(message);
    expect(rows("workspaceHostBindings")).toHaveLength(0);
  });
});

describe("worker eligibility across repositories", () => {
  const now = 1_000_000;
  const executorCapability = {
    adapter: "codex",
    version: "v1",
    capabilityManifestSha256: harnessCapabilityManifestDigest(CODEX_V1_HARNESS_MANIFEST),
    effectiveConfigSha256: CODEX_V1_HARNESS_MANIFEST.effectiveConfigSha256,
    runtimeArtifact: CODEX_V1_RUNTIME_ARTIFACT,
    runtimeArtifactSha256: harnessRuntimeArtifactDigest(CODEX_V1_RUNTIME_ARTIFACT),
    capabilityManifest: CODEX_V1_HARNESS_MANIFEST,
    supportsCancel: true,
    supportsResume: false,
    isolationModes: ["READ_ONLY", "WORKSPACE_WRITE"] as Array<"READ_ONLY" | "WORKSPACE_WRITE">,
  };
  const workerA: FactoryWorkerCandidate = {
    workerId: "worker-a1",
    status: "READY",
    dirty: false,
    capacity: { maxConcurrentRuns: 2, currentRuns: 0 },
    workerRuntime: {
      sessionId: "session-a1", generation: 1, hostRuntimeType: "persistent-worker", executionBackends: ["persistent-worker"],
      supportedExecutors: [executorCapability], sandboxCapabilities: ["git-worktree", "workspace-write", "read-only"],
      repositoryAccess: [{ repositoryId: "repo-a1", access: "READ_WRITE" }], readiness: "READY", draining: false, lastHeartbeatAt: now,
    },
  };
  const requirements = (repositoryId: string): FactoryWorkerRequirements => ({
    repositoryId,
    executor: {
      adapter: "codex", version: "v1",
      capabilityManifestSha256: executorCapability.capabilityManifestSha256,
      effectiveConfigSha256: executorCapability.effectiveConfigSha256,
      runtimeArtifactSha256: executorCapability.runtimeArtifactSha256,
    },
    provider: "openai",
    model: "gpt-5.6-terra",
    harnessCapabilities: [{ capability: "filesystem.write", minimumSupport: "SUPPORTED" }],
    isolation: "WORKSPACE_WRITE",
    sandboxCapabilities: ["git-worktree", "workspace-write"],
    executionBackend: "persistent-worker",
  });

  it("makes a worker bound to A eligible for A and ineligible for sibling or foreign-tenant repositories", () => {
    const check = (repositoryId: string) => factoryWorkerEligibility({ worker: workerA, requirements: requirements(repositoryId), activeWorkerLeaseCount: 0, now });
    expect(check("repo-a1")).toMatchObject({ eligible: true, workerId: "worker-a1" });
    expect(check("repo-a2")).toEqual({ eligible: false, reason: "worker-repository-access-missing" });
    expect(check("repo-b")).toEqual({ eligible: false, reason: "worker-repository-access-missing" });
  });
});
