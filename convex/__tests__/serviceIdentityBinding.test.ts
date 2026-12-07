import "./support/domainFunctions.fixture";
import { createHash, createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as commands from "../serviceCommands";
import { canonicalServiceCommand } from "../lib/serviceCommandAuth";
import { evaluateServiceIdentityBinding, SERVICE_IDENTITY_BINDINGS_SCHEMA } from "../lib/serviceIdentityBinding";
import { handler, memoryDb } from "./helpers/memoryDb.fixture";

/**
 * Opt-in project/repository binding of the worker service identity. Every public
 * service command is exercised through its registered handler; the binding must
 * refuse an out-of-scope declaration before any scope read, lease, report, host
 * registration or other side effect, and must leave the legacy unbound identity
 * unchanged.
 */

const SERVICE_ID = "qualification-worker";
const SECRET = "service-identity-binding-test-secret";
const PROJECT_A = "project-a";
const REPO_A = "repo-a";
const PROJECT_B = "project-b";
const REPO_B = "repo-b";
const REACHED = "SCOPE_RESOLUTION_REACHED";

const source = readFileSync(new URL("../serviceCommands.ts", import.meta.url), "utf8");
// Hosted line: Attempt commands use serviceAttemptAction; every other worker command uses action.
const families = [...source.matchAll(/export const (\w+) = (?:action|serviceAttemptAction|serviceCommandAction)\(\{[\s\S]*?authorize\(\s*ctx,\s*args\.envelope,\s*args\.payloadJson,\s*"([^"]+)"/g)]
  .map(([, name, capability]) => ({ name, capability, operation: (commands as Record<string, unknown>)[name] }));

const binding = (bindings: Record<string, unknown>) => JSON.stringify({ schema: SERVICE_IDENTITY_BINDINGS_SCHEMA, bindings });
const boundToA = binding({ [SERVICE_ID]: { projectIds: [PROJECT_A], repositoryIds: [REPO_A] } });

let sequence = 0;
function signed(capability: string, scope: { projectId: string; repositoryId: string }, commandId = `cmd-${++sequence}`) {
  const payloadJson = JSON.stringify({
    projectId: scope.projectId, repositoryId: scope.repositoryId, workflowRunId: "run", workOrderId: "wo",
    factoryDefinitionVersionId: "ver", missionId: "mission", incidentId: "incident", availability: "HEALTHY",
    expectedRouteDigest: `sha256:${"a".repeat(64)}`, reservationId: "reservation", leaseId: "lease",
    receipt: { workflowRunId: "run" },
  });
  const unsigned = {
    serviceId: SERVICE_ID, capability, projectId: scope.projectId, repositoryId: scope.repositoryId, commandId,
    issuedAt: Date.now(), expiresAt: Date.now() + 60_000,
    payloadDigest: `sha256=${createHash("sha256").update(payloadJson).digest("hex")}`,
  };
  const envelope = { ...unsigned, signature: `sha256=${createHmac("sha256", SECRET).update(canonicalServiceCommand(unsigned)).digest("hex")}` };
  return { envelope, payloadJson };
}

/** Any scope read or non-denial mutation proves the command passed authentication and binding. */
function probeCtx() {
  const calls: string[] = [];
  const denials: any[] = [];
  const ctx = {
    runQuery: async (reference: unknown) => {
      calls.push(getFunctionName(reference as any));
      throw new Error(REACHED);
    },
    runMutation: async (reference: unknown, args: any) => {
      const name = getFunctionName(reference as any);
      calls.push(name);
      if (name === "serviceCommands:deny") { denials.push(args); return "receipt"; }
      throw new Error(REACHED);
    },
  };
  return { ctx, calls, denials };
}

beforeEach(() => {
  vi.stubEnv("MISSION_CONTROL_SERVICE_ID", SERVICE_ID);
  vi.stubEnv("MISSION_CONTROL_SERVICE_COMMAND_SECRET", SECRET);
  vi.stubEnv("MISSION_CONTROL_SERVICE_BINDINGS", "");
});
afterEach(() => vi.unstubAllEnvs());

describe("service identity binding covers every service command", () => {
  it("finds every public service command and its capability", () => {
    const declared = [...source.matchAll(/export const (\w+) = (?:action|serviceAttemptAction|serviceCommandAction)\(/g)].map(([, name]) => name);
    expect(families.map((family) => family.name)).toEqual(declared);
    expect(families.length).toBeGreaterThanOrEqual(35);
    expect(families.every((family) => typeof family.operation === "function" || typeof family.operation === "object")).toBe(true);
  });

  it.each(families.map((family) => [family.name, family]))(
    "%s: a bound identity is refused for another project before any side effect",
    async (_name, family) => {
      vi.stubEnv("MISSION_CONTROL_SERVICE_BINDINGS", boundToA);
      for (const scope of [{ projectId: PROJECT_B, repositoryId: REPO_B }, { projectId: PROJECT_A, repositoryId: REPO_B }]) {
        const { ctx, calls, denials } = probeCtx();
        const reason = scope.projectId === PROJECT_B ? "service-project-not-bound" : "service-repository-not-bound";
        await expect(handler(family.operation)(ctx, signed(family.capability, scope))).rejects.toThrow(`Service command denied (${reason}).`);
        expect(calls).toEqual(["serviceCommands:deny"]);
        expect(denials).toEqual([expect.objectContaining({ reason, signatureStatus: "VALID" })]);
      }
    },
  );

  it.each(families.map((family) => [family.name, family]))(
    "%s: a bound identity proceeds inside its project and repository",
    async (_name, family) => {
      vi.stubEnv("MISSION_CONTROL_SERVICE_BINDINGS", boundToA);
      const { ctx, calls } = probeCtx();
      await expect(handler(family.operation)(ctx, signed(family.capability, { projectId: PROJECT_A, repositoryId: REPO_A })))
        .rejects.toThrow(REACHED);
      expect(calls).not.toContain("serviceCommands:deny");
    },
  );

  it.each(families.map((family) => [family.name, family]))(
    "%s: the legacy unbound identity is unchanged for any project",
    async (_name, family) => {
      for (const config of ["", binding({ "another-service": { projectIds: [PROJECT_A] } })]) {
        vi.stubEnv("MISSION_CONTROL_SERVICE_BINDINGS", config);
        const { ctx, calls } = probeCtx();
        await expect(handler(family.operation)(ctx, signed(family.capability, { projectId: PROJECT_B, repositoryId: REPO_B })))
          .rejects.toThrow(REACHED);
        expect(calls).not.toContain("serviceCommands:deny");
      }
    },
  );

  it.each(families.map((family) => [family.name, family]))(
    "%s: a malformed binding configuration fails closed",
    async (_name, family) => {
      vi.stubEnv("MISSION_CONTROL_SERVICE_BINDINGS", "{not json");
      const { ctx, calls, denials } = probeCtx();
      await expect(handler(family.operation)(ctx, signed(family.capability, { projectId: PROJECT_A, repositoryId: REPO_A })))
        .rejects.toThrow("Service command denied (service-binding-invalid).");
      expect(calls).toEqual(["serviceCommands:deny"]);
      expect(denials[0].reason).toBe("service-binding-invalid");
    },
  );
});

describe("binding configuration parsing", () => {
  const envelope = { serviceId: SERVICE_ID, projectId: PROJECT_A, repositoryId: REPO_A };

  it.each([
    ["not JSON", "{"],
    ["wrong schema", JSON.stringify({ schema: "v0", bindings: { [SERVICE_ID]: { projectIds: [PROJECT_A] } } })],
    ["no bindings", binding({})],
    ["bindings is an array", JSON.stringify({ schema: SERVICE_IDENTITY_BINDINGS_SCHEMA, bindings: [] })],
    ["unknown top-level key", JSON.stringify({ schema: SERVICE_IDENTITY_BINDINGS_SCHEMA, bindings: { [SERVICE_ID]: { projectIds: [PROJECT_A] } }, allowAll: true })],
    ["missing projectIds", binding({ [SERVICE_ID]: { repositoryIds: [REPO_A] } })],
    ["empty projectIds", binding({ [SERVICE_ID]: { projectIds: [] } })],
    ["wildcard-like id", binding({ [SERVICE_ID]: { projectIds: ["*"] } })],
    ["duplicate ids", binding({ [SERVICE_ID]: { projectIds: [PROJECT_A, PROJECT_A] } })],
    ["empty repositoryIds", binding({ [SERVICE_ID]: { projectIds: [PROJECT_A], repositoryIds: [] } })],
    ["unknown binding key", binding({ [SERVICE_ID]: { projectIds: [PROJECT_A], capabilities: ["*"] } })],
    ["invalid entry for another identity", binding({ [SERVICE_ID]: { projectIds: [PROJECT_A] }, other: { projectIds: "all" } })],
  ])("refuses every command when the configuration has %s", (_label, raw) => {
    expect(evaluateServiceIdentityBinding(raw, envelope)).toEqual({ allowed: false, reason: "service-binding-invalid" });
  });

  it("binds projects without repositories when repositoryIds is omitted", () => {
    const raw = binding({ [SERVICE_ID]: { projectIds: [PROJECT_A] } });
    expect(evaluateServiceIdentityBinding(raw, { ...envelope, repositoryId: "any-repo-in-a" })).toEqual({ allowed: true, bound: true });
    expect(evaluateServiceIdentityBinding(raw, { ...envelope, projectId: PROJECT_B })).toEqual({ allowed: false, reason: "service-project-not-bound" });
  });

  it("treats unset or blank configuration as the legacy unbound identity", () => {
    expect(evaluateServiceIdentityBinding(undefined, envelope)).toEqual({ allowed: true, bound: false });
    expect(evaluateServiceIdentityBinding("   ", envelope)).toEqual({ allowed: true, bound: false });
  });
});

describe("replay receipts with a bound identity", () => {
  function receiptCtx(db: any) {
    const internalMutations: Record<string, unknown> = {
      "serviceCommands:claim": commands.claim,
      "serviceCommands:deny": commands.deny,
      "serviceCommands:complete": commands.complete,
    };
    const ctx = {
      runQuery: async (reference: unknown, args: any) => {
        if (getFunctionName(reference as any) !== "factory/attempts:resolveScope") throw new Error("Unexpected query");
        return { projectId: PROJECT_A, repositoryId: REPO_A, workOrderId: "wo", factoryDefinitionVersionId: "ver", ...args };
      },
      runMutation: async (reference: unknown, args: any) => {
        const name = getFunctionName(reference as any);
        if (internalMutations[name]) return await handler(internalMutations[name])({ db }, args);
        if (name === "factory/attempts:claimInternal") return { claimed: true };
        throw new Error(`Unexpected mutation ${name}`);
      },
    };
    return ctx;
  }

  it("still detects replay of an accepted in-scope command and records refused commands once", async () => {
    vi.stubEnv("MISSION_CONTROL_SERVICE_BINDINGS", boundToA);
    const { db, rows } = memoryDb({ serviceCommandReceipts: [] });
    const ctx = receiptCtx(db);
    const accepted = signed("attempts.claim", { projectId: PROJECT_A, repositoryId: REPO_A }, "cmd-accepted");
    await expect(handler(commands.claimFactoryAttempt)(ctx, accepted)).resolves.toEqual({ claimed: true });
    await expect(handler(commands.claimFactoryAttempt)(ctx, accepted)).rejects.toThrow("command-replay-detected");

    const refused = signed("attempts.claim", { projectId: PROJECT_B, repositoryId: REPO_B }, "cmd-refused");
    await expect(handler(commands.claimFactoryAttempt)(ctx, refused)).rejects.toThrow("service-project-not-bound");
    await expect(handler(commands.claimFactoryAttempt)(ctx, refused)).rejects.toThrow("service-project-not-bound");

    // Hosted line (02c9f26): a replay or repeated refusal is detected without
    // writing to the existing receipt, so each command keeps exactly one
    // unmodified receipt (no replay counter).
    expect(rows("serviceCommandReceipts").map((row) => [row.commandId, row.status, row.attemptCount, row.reason, row.replayDetectedAt])).toEqual([
      ["cmd-accepted", "SUCCEEDED", 1, undefined, undefined],
      ["cmd-refused", "DENIED", 1, "service-project-not-bound", undefined],
    ]);
  });
});
