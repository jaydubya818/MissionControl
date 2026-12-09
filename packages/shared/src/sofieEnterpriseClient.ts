/**
 * Thin typed client for the existing MyEve/Sofie -> Mission Control enterprise intake
 * (Convex `sofieEnterprise:command`). Spec: docs/operations/myeve-sofie-integration-contract.md
 *
 * It adds no authority and no endpoint. It only:
 *  - validates each request with the server's own validator (`validateEnterpriseRequest`) before signing;
 *  - signs the canonical service-command envelope exactly as `authorizeSofieApplicationCommand` verifies it;
 *  - verifies every response (identity, digest, zero execution authority, and for Results the HMAC);
 *  - never sends or accepts execution, approval or acceptance operations (no such method exists).
 */
import { canonicalServiceCommand, SERVICE_COMMAND_MAX_TTL_MS, type ServiceCommandEnvelope } from "./serviceCommandEnvelope";
import { enterpriseDigest, SOFIE_APPLICATION, validateEnterpriseRequest, type EnterpriseProposal, type EnterpriseRequest } from "./sofieEnterprise";
import { hmacSha256, sha256Hex, toHex, constantTimeEqual, fromHex, utf8 } from "./pureCrypto";

export type SofieTransport = (args: { envelope: ServiceCommandEnvelope; payloadJson: string }) => Promise<unknown>;

export interface SofieEnterpriseClientConfig {
  connectionId: string;
  projectId: string;
  /** Per-connection HMAC secret (>= 32 chars). Supplied by the caller from a secret store; never logged. */
  secret: string;
  transport: SofieTransport;
  now?: () => number;
  newCommandId?: () => string;
  ttlMs?: number;
  /** Responses older than this are rejected (default 5 minutes). */
  maxResponseAgeMs?: number;
}

export interface SofieResponseEnvelope<T> {
  schema: "sofie-enterprise-response/v1";
  applicationId: typeof SOFIE_APPLICATION;
  connectionId: string;
  projectId: string;
  ownerId: string;
  observedAt: number;
  responseDigest: string;
  response: T;
}

export type SofieErrorCode =
  | "SOFIE_CLIENT_CONFIG_INVALID" | "SOFIE_REQUEST_INVALID" | "SOFIE_RESPONSE_MALFORMED" | "SOFIE_RESPONSE_IDENTITY_MISMATCH"
  | "SOFIE_RESPONSE_DIGEST_MISMATCH" | "SOFIE_RESPONSE_STALE" | "SOFIE_RESPONSE_AUTHORITY_VIOLATION" | "SOFIE_RESULT_AUTHENTICATION_FAILED";
export class SofieClientError extends Error {
  constructor(public readonly code: SofieErrorCode) { super(code); this.name = "SofieClientError"; }
}

export interface ProposeResponse { proposalId: string; digest: string; proposal: EnterpriseProposal; needsYou: string; executionAuthority: "NONE" }
export interface InspectResponse { proposal: { id: string; intentKey: string; digest: string; authorized: boolean; missionId: string | null } | null; executionAuthority: "NONE" }
export interface SubmitResponse { missionId: string; proposalDigest: string; created: boolean; executionAuthority: "NONE" }

/** Result evidence is returned verbatim from the server projection; the client only authenticates it. */
export interface ResultEvidence { authentication: { commandId: string; requestDigest: string; expiresAt: number; signature: string }; envelope: SofieResponseEnvelope<unknown> }

export type PermitCancelReason = "OWNER_CANCELED_WORK" | "WORK_ABANDONED";
export interface PermitCancelResponse { schema: "mc-permit-cancel/v1"; permitId: string; correlationId: string; replay: boolean; admission: "DENIED_NEW_PERMITS";
  control: { sequence: number; operation: string } | null; mission: "UNCHANGED"; workOrder: "UNCHANGED"; accounting: "UNCHANGED"; executionAuthority: "NONE" }
export interface PermitStatusResponse { schema: "mc-permit-status/v1"; permitId: string; status: string; missionId: string; workOrderId: string;
  mission: { state: string | null; planCurrent: boolean }; workOrder: { state: string | null; revisionCurrent: boolean };
  admissions: { commandIds: string[]; truncated: boolean }; observedAt: number; executionAuthority: "NONE" }

/**
 * Deterministic cancel correlation id (spec: ws-F "MyEve change needed" item 2). Persist it BEFORE sending so an UNKNOWN
 * outcome is retried with the same id; MissionControl then replays instead of creating a second request.
 */
export function permitCancelCorrelationId(workId: string, generation: number): string {
  const id = `myeve-work:${workId}:g${generation}:cancel`;
  if (!/^[A-Za-z0-9._:-]{1,160}$/.test(id) || !Number.isSafeInteger(generation) || generation < 0) throw new SofieClientError("SOFIE_REQUEST_INVALID");
  return id;
}

export class SofieEnterpriseClient {
  private readonly now: () => number;
  private readonly newCommandId: () => string;
  private readonly ttlMs: number;
  private readonly maxAge: number;

  constructor(private readonly config: SofieEnterpriseClientConfig) {
    if (!config.connectionId || !config.projectId || typeof config.secret !== "string" || config.secret.length < 32) throw new SofieClientError("SOFIE_CLIENT_CONFIG_INVALID");
    this.now = config.now ?? Date.now;
    this.newCommandId = config.newCommandId ?? (() => globalThis.crypto.randomUUID());
    this.ttlMs = Math.min(config.ttlMs ?? 60_000, SERVICE_COMMAND_MAX_TTL_MS);
    this.maxAge = config.maxResponseAgeMs ?? 5 * 60_000;
  }

  /** Build the signed envelope the server verifies. Exposed for tests and offline inspection. */
  sign(request: EnterpriseRequest): { envelope: ServiceCommandEnvelope; payloadJson: string } {
    let valid: EnterpriseRequest;
    try { valid = validateEnterpriseRequest(request); } catch { throw new SofieClientError("SOFIE_REQUEST_INVALID"); }
    if (valid.connectionId !== this.config.connectionId) throw new SofieClientError("SOFIE_REQUEST_INVALID");
    const payloadJson = JSON.stringify(valid);
    const issuedAt = this.now();
    const unsigned: Omit<ServiceCommandEnvelope, "signature"> = {
      serviceId: SOFIE_APPLICATION, capability: valid.operation, projectId: this.config.projectId,
      repositoryId: `connection:${valid.connectionId}`, commandId: this.newCommandId(), issuedAt, expiresAt: issuedAt + this.ttlMs,
      payloadDigest: `sha256=${sha256Hex(payloadJson)}`,
    };
    const signature = `sha256=${toHex(hmacSha256(this.config.secret, canonicalServiceCommand(unsigned)))}`;
    return { envelope: { ...unsigned, signature }, payloadJson };
  }

  private async call(request: EnterpriseRequest) {
    const sent = this.sign(request);
    const raw = await this.config.transport(sent);
    return { sent, envelope: this.verifyEnvelope(raw) };
  }

  private verifyEnvelope(raw: unknown): SofieResponseEnvelope<any> {
    const r = raw as Partial<SofieResponseEnvelope<any>> | null;
    if (!r || typeof r !== "object" || r.schema !== "sofie-enterprise-response/v1" || typeof r.response !== "object" || r.response === null
      || typeof r.responseDigest !== "string" || typeof r.observedAt !== "number") throw new SofieClientError("SOFIE_RESPONSE_MALFORMED");
    if (r.applicationId !== SOFIE_APPLICATION || r.connectionId !== this.config.connectionId || r.projectId !== this.config.projectId) throw new SofieClientError("SOFIE_RESPONSE_IDENTITY_MISMATCH");
    if (r.responseDigest !== enterpriseDigest(r.response)) throw new SofieClientError("SOFIE_RESPONSE_DIGEST_MISMATCH");
    if (this.now() - r.observedAt > this.maxAge) throw new SofieClientError("SOFIE_RESPONSE_STALE");
    return r as SofieResponseEnvelope<any>;
  }

  private zeroAuthority<T extends { executionAuthority?: unknown }>(body: T): T {
    if (body.executionAuthority !== "NONE") throw new SofieClientError("SOFIE_RESPONSE_AUTHORITY_VIOLATION");
    return body;
  }

  /** Step 1: propose a Mission draft. Zero budget, zero authority; the owner must authorize in Mission Control. */
  async propose(intentKey: string, proposal: EnterpriseProposal): Promise<ProposeResponse> {
    const { envelope } = await this.call({ operation: "enterprise.propose", connectionId: this.config.connectionId, intentKey, proposal });
    return this.zeroAuthority(envelope.response as ProposeResponse);
  }

  /** Poll the proposal (by intent key or id): reports owner authorization and the Mission id once submitted. */
  async inspect(selector: { intentKey: string } | { proposalId: string }): Promise<InspectResponse> {
    const { envelope } = await this.call({ operation: "enterprise.inspect", connectionId: this.config.connectionId,
      intentKey: "intentKey" in selector ? selector.intentKey : null, proposalId: "proposalId" in selector ? selector.proposalId : null });
    return this.zeroAuthority(envelope.response as InspectResponse);
  }

  /** Step 2 (after the owner authorized the digest): create the Mission DRAFT. Idempotent per proposal. */
  async submit(proposalId: string, proposalDigest: string): Promise<SubmitResponse> {
    const { envelope } = await this.call({ operation: "enterprise.submit", connectionId: this.config.connectionId, proposalId, proposalDigest });
    return this.zeroAuthority(envelope.response as SubmitResponse);
  }

  /** Read Mission/Plan status. Plan approval and execution remain separate Mission Control decisions. */
  async read(proposalId: string, missionId: string, expectedPlanDigest: string | null): Promise<unknown> {
    const { envelope } = await this.call({ operation: "enterprise.read", connectionId: this.config.connectionId, proposalId, missionId, expectedPlanDigest });
    return this.zeroAuthority(envelope.response as { executionAuthority?: unknown });
  }

  /** Sign a permit-control payload (`enterprise.requestPermitCancel` / `enterprise.readPermitStatus`), same envelope as the intake. */
  private signPermit(capability: "enterprise.requestPermitCancel" | "enterprise.readPermitStatus", payload: Record<string, unknown>) {
    const payloadJson = JSON.stringify(payload);
    const issuedAt = this.now();
    const unsigned: Omit<ServiceCommandEnvelope, "signature"> = {
      serviceId: SOFIE_APPLICATION, capability, projectId: this.config.projectId, repositoryId: `connection:${this.config.connectionId}`,
      commandId: this.newCommandId(), issuedAt, expiresAt: issuedAt + this.ttlMs, payloadDigest: `sha256=${sha256Hex(payloadJson)}` };
    return { envelope: { ...unsigned, signature: `sha256=${toHex(hmacSha256(this.config.secret, canonicalServiceCommand(unsigned)))}` }, payloadJson };
  }

  /** MyEve -> MissionControl: cancel the application's own permit. Reduces authority only; Mission/WorkOrder decisions stay in MissionControl. */
  async requestPermitCancel(permitId: string, correlationId: string, reason: PermitCancelReason): Promise<PermitCancelResponse> {
    if (!permitId || !/^[A-Za-z0-9._:-]{1,160}$/.test(correlationId) || !["OWNER_CANCELED_WORK", "WORK_ABANDONED"].includes(reason)) throw new SofieClientError("SOFIE_REQUEST_INVALID");
    const raw = await this.config.transport(this.signPermit("enterprise.requestPermitCancel",
      { schema: "mc-permit-cancel-request/v1", connectionId: this.config.connectionId, permitId, correlationId, reason })) as Partial<PermitCancelResponse> | null;
    if (!raw || raw.schema !== "mc-permit-cancel/v1" || raw.permitId !== permitId || raw.correlationId !== correlationId) throw new SofieClientError("SOFIE_RESPONSE_MALFORMED");
    if (raw.executionAuthority !== "NONE" || raw.mission !== "UNCHANGED" || raw.workOrder !== "UNCHANGED" || raw.accounting !== "UNCHANGED") throw new SofieClientError("SOFIE_RESPONSE_AUTHORITY_VIOLATION");
    return raw as PermitCancelResponse;
  }

  /** Informational, unsigned MissionControl view of one permit (plan/revision currency, admission receipts, control). Never a grant. */
  async readPermitStatus(permitId: string): Promise<PermitStatusResponse> {
    if (!permitId) throw new SofieClientError("SOFIE_REQUEST_INVALID");
    const raw = await this.config.transport(this.signPermit("enterprise.readPermitStatus",
      { schema: "mc-permit-status-read/v1", connectionId: this.config.connectionId, permitId })) as Partial<PermitStatusResponse> | null;
    if (!raw || raw.schema !== "mc-permit-status/v1" || raw.permitId !== permitId || typeof raw.observedAt !== "number") throw new SofieClientError("SOFIE_RESPONSE_MALFORMED");
    if (this.now() - raw.observedAt > this.maxAge) throw new SofieClientError("SOFIE_RESPONSE_STALE");
    if (raw.executionAuthority !== "NONE") throw new SofieClientError("SOFIE_RESPONSE_AUTHORITY_VIOLATION");
    return raw as PermitStatusResponse;
  }

  /** Evidence return: completed-Mission Result bound to an exact Plan digest, authenticated by the connection HMAC. */
  async result(missionId: string, expectedPlanDigest: string): Promise<ResultEvidence> {
    const { sent, envelope } = await this.call({ operation: "enterprise.result", connectionId: this.config.connectionId, missionId, expectedPlanDigest });
    const auth = (envelope as unknown as { authentication?: ResultEvidence["authentication"] }).authentication;
    if (!auth || auth.commandId !== sent.envelope.commandId || auth.requestDigest !== sent.envelope.payloadDigest || auth.expiresAt <= this.now()
      || typeof auth.signature !== "string" || !/^sha256:[a-f0-9]{64}$/.test(auth.signature)) throw new SofieClientError("SOFIE_RESULT_AUTHENTICATION_FAILED");
    const { signature, ...rest } = auth;
    const { authentication: _drop, ...body } = envelope as unknown as Record<string, unknown>;
    const expected = toHex(hmacSha256(this.config.secret, utf8(enterpriseDigest({ ...body, authentication: rest }))));
    if (!constantTimeEqual(fromHex(expected), fromHex(signature.slice(7)))) throw new SofieClientError("SOFIE_RESULT_AUTHENTICATION_FAILED");
    return { authentication: auth, envelope };
  }
}
