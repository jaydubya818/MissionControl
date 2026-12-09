import { createHash, createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  canonicalServiceCommand,
  type ServiceCommandEnvelope,
} from "@mission-control/shared";

export type ServiceCapability =
  | "provider-liability.reserve"
  | "provider-liability.settle"
  | "github.installation.bind"
  | "github.pr-evidence.ingest"
  | "workorders.dispatch"
  | "verification.adopt-candidate"
  | "verification.list-handoffs"
  | "workorders.request-revision"
  | "receipts.ingest"
  | "attempts.claim"
  | "attempts.renew"
  | "attempts.report"
  | "mcp.receipts.append"
  | "inference.intents.persist"
  | "inference.intents.claim"
  | "inference.receipts.append"
  | "inference.reconciliations.append"
  | "attempts.authorize-publication"
  | "verification:claim"
  | "verification:renew"
  | "verification:report"
  | "review.decision-candidate.record"
  | "review.residual-analysis.record"
  | "sandboxes.list-reconcile"
  | "sandboxes.report-reconcile"
  | "hosts.report"
  | "models.report-exact-route-health"
  | "executions.claim"
  | "executions.heartbeat"
  | "executions.report"
  | "executions.finalize"
  | "planning.claim"
  | "planning.renew"
  | "planning.report"
  | "intent.contributions.inspect"
  | "intent.contributions.draft"
  | "incidents.detect"
  | "incidents.propose";

/**
 * The HMAC secret is a long-lived shared value with no expiry; only each envelope is short-lived (60 s). To let a
 * restarted or remote worker keep authenticating after the operator rotates the secret, a mounted secret file
 * (`MISSION_CONTROL_SERVICE_COMMAND_SECRET_FILE`) is re-read on every signing, so rotation needs no human restart.
 * An empty or unreadable file falls back to the value captured at start (`MISSION_CONTROL_SERVICE_COMMAND_SECRET`);
 * the path and content are never included in an error.
 */
export function resolveServiceCommandSecret(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const file = env.MISSION_CONTROL_SERVICE_COMMAND_SECRET_FILE?.trim();
  if (file) {
    try {
      const fromFile = readFileSync(file, "utf8").trim();
      if (fromFile) return fromFile;
    } catch {
      // fall through to the startup value
    }
  }
  return env.MISSION_CONTROL_SERVICE_COMMAND_SECRET?.trim() || undefined;
}

export function createSignedServiceCommand(args: {
  capability: ServiceCapability;
  projectId: string;
  repositoryId: string;
  payload: unknown;
  now?: number;
  commandId?: string;
}) {
  const secret = resolveServiceCommandSecret();
  if (!secret) throw new Error("MISSION_CONTROL_SERVICE_COMMAND_SECRET is required for service commands.");
  const serviceId = process.env.MISSION_CONTROL_SERVICE_ID?.trim() || "orchestration-server";
  const issuedAt = args.now ?? Date.now();
  const payloadJson = JSON.stringify(args.payload);
  const unsigned: Omit<ServiceCommandEnvelope, "signature"> = {
    serviceId,
    capability: args.capability,
    projectId: args.projectId,
    repositoryId: args.repositoryId,
    commandId: args.commandId ?? randomUUID(),
    issuedAt,
    expiresAt: issuedAt + 60_000,
    payloadDigest: `sha256=${createHash("sha256").update(payloadJson).digest("hex")}`,
  };
  const signature = `sha256=${createHmac("sha256", secret)
    .update(canonicalServiceCommand(unsigned))
    .digest("hex")}`;
  return { envelope: { ...unsigned, signature }, payloadJson };
}
