import { createHash, createHmac } from "node:crypto";
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as commands from "../serviceCommands";
import { canonicalServiceCommand } from "../lib/serviceCommandAuth";
import { handler, memoryDb } from "./helpers/memoryDb.fixture";

/**
 * Production function builders (no domain fixture). Attempt commands bind the
 * service Attempt claim before scope resolution. A refusal after that point
 * must still record its DENIED receipt: the denial carries no Attempt
 * authority, so it may not be routed through the claim-carrying context into
 * the capability-less `deny` builder (which would throw
 * SERVICE_EFFECT_NOT_ALLOWED and lose the audit receipt).
 */

const SERVICE_ID = "denial-receipt-worker";
const SECRET = "denial-receipt-test-secret";
const SIGNED = { projectId: "project-a", repositoryId: "repo-a" };
const RESOLVED = { projectId: "project-b", repositoryId: "repo-b" };

function signed(capability: string) {
  const payloadJson = JSON.stringify({ workflowRunId: "run-b", leaseId: "lease", leaseDurationMs: 60_000,
    workerId: "worker", workerSessionId: "session", workerGeneration: 1, packet: {} });
  const unsigned = { serviceId: SERVICE_ID, capability, ...SIGNED, commandId: `cmd-${capability}`,
    issuedAt: Date.now(), expiresAt: Date.now() + 60_000,
    payloadDigest: `sha256=${createHash("sha256").update(payloadJson).digest("hex")}` };
  const envelope = { ...unsigned, signature: `sha256=${createHmac("sha256", SECRET).update(canonicalServiceCommand(unsigned)).digest("hex")}` };
  return { envelope, payloadJson };
}

beforeEach(() => {
  vi.stubEnv("MISSION_CONTROL_SERVICE_ID", SERVICE_ID);
  vi.stubEnv("MISSION_CONTROL_SERVICE_COMMAND_SECRET", SECRET);
  vi.stubEnv("MISSION_CONTROL_SERVICE_BINDINGS", "");
});
afterEach(() => vi.unstubAllEnvs());

describe("Attempt command scope mismatch after the service claim is bound", () => {
  it.each([
    ["claimFactoryAttempt", "attempts.claim"],
    ["renewFactoryAttempt", "attempts.renew"],
    ["reportFactoryAttempt", "attempts.report"],
    ["claimVerificationAttempt", "verification:claim"],
    ["renewVerificationAttempt", "verification:renew"],
    ["reportVerificationAttempt", "verification:report"],
  ])("%s records a DENIED receipt and performs no effect", async (name, capability) => {
    const { db, rows } = memoryDb({ serviceCommandReceipts: [] });
    const called: string[] = [];
    const service = { db, auth: { getUserIdentity: async () => null } };
    const ctx = {
      runQuery: async (reference: unknown) => {
        called.push(getFunctionName(reference as any));
        return { ...RESOLVED, workOrderId: "wo-b", factoryDefinitionVersionId: "ver-b" };
      },
      runMutation: async (reference: unknown, args: any) => {
        const fn = getFunctionName(reference as any);
        called.push(fn);
        if (fn === "serviceCommands:deny") return await handler(commands.deny)(service, args);
        throw new Error(`Unexpected effect ${fn}`);
      },
    };
    const operation = (commands as Record<string, unknown>)[name];
    await expect(handler(operation)(ctx, signed(capability))).rejects.toThrow("Service command denied (command-scope-mismatch).");
    expect(called).toEqual(["factory/attempts:resolveScope", "serviceCommands:deny"]);
    expect(rows("serviceCommandReceipts")).toEqual([expect.objectContaining({
      commandId: `cmd-${capability}`, status: "DENIED", signatureStatus: "VALID", reason: "command-scope-mismatch",
    })]);
  });
});
