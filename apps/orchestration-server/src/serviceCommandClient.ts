import { createHash, createHmac, randomUUID } from "node:crypto";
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

export function createSignedServiceCommand(args: {
  capability: ServiceCapability;
  projectId: string;
  repositoryId: string;
  payload: unknown;
  now?: number;
  commandId?: string;
}) {
  const secret = process.env.MISSION_CONTROL_SERVICE_COMMAND_SECRET?.trim();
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
