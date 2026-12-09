// enterprise.artifact: authorized, read-only retrieval of Mission artifacts and verification evidence for Sofie (G5).
// Access is the same exact-owner, exact-approved-Plan Result scope as enterprise.result. Every row must be tenant, project
// and Mission scoped and reachable from the Mission's handoffs or verification receipts. Bytes are returned only when
// Mission Control itself holds them AND they hash to the stored digest; everything else is a reference. Grants no authority.
import type { MutationCtx } from '../_generated/server';
import type { Doc, Id } from '../_generated/dataModel';
import { sha256Hex } from '../../packages/shared/src/canonicalDigest';
import { enterpriseDigest, type EnterpriseRequest } from '../../packages/shared/src/sofieEnterprise';
import { resultMissionScope } from './sofieEnterpriseResult';

const denied = (): never => { throw Error('ENTERPRISE_RESULT_BINDING'); };
export const SOFIE_MAX_ARTIFACT_BYTES = 256_000;
const OPEN_SENSITIVITY = new Set(['PUBLIC', 'INTERNAL', 'NORMAL', 'STANDARD']);
type ArtifactRequest = Extract<EnterpriseRequest, { operation: 'enterprise.artifact' }>;

export async function retrieveEnterpriseArtifact(ctx: MutationCtx, connection: Doc<'enterpriseAppConnections'>, request: ArtifactRequest) {
  if (!connection.resultScope || connection.resultScope.missionId !== request.missionId) return denied();
  const { mission, scope } = await resultMissionScope(ctx, connection, request.missionId as Id<'missions'>);
  if (enterpriseDigest(scope) !== enterpriseDigest(connection.resultScope) || scope.planDigest !== request.expectedPlanDigest) throw Error('ENTERPRISE_PLAN_STALE');
  const now = Date.now();
  const scoped = (row: any) => !!row && row.tenantId === connection.tenantId && row.projectId === connection.projectId && row.missionId === mission._id;
  const [handoffs, receipts] = await Promise.all([
    ctx.db.query('missionHandoffs').withIndex('by_mission', q => q.eq('missionId', mission._id)).take(501),
    ctx.db.query('verificationReceipts').withIndex('by_mission', q => q.eq('missionId', mission._id)).take(501),
  ]);
  if (handoffs.length > 500 || receipts.length > 500 || ![...handoffs, ...receipts].every(scoped)) return denied();
  let freshUntil = Math.min(now + 60_000, connection.expiresAt);
  const reasons: string[] = [];
  const base = { schema: 'enterprise-artifact-retrieval/v1' as const, missionId: mission._id, plan: scope, kind: request.kind, id: request.id };
  const finish = (workOrderId: unknown, status: 'AVAILABLE' | 'REFERENCE_ONLY', record: Record<string, unknown>,
    content: Record<string, unknown> | null, integrity: { storedContentHash: string | null; computedSha256: string | null; verified: boolean }) =>
    ({ ...base, workOrderId: workOrderId ?? null, status, reasons: [...new Set(reasons)], record, recordDigest: enterpriseDigest(record), content, integrity,
      observedAt: now, freshUntil, executionAuthority: 'NONE' as const });
  const receiptState = (receipt: any) => {
    if (receipt.validUntil !== undefined) freshUntil = Math.min(freshUntil, receipt.validUntil);
    if (receipt.validUntil !== undefined && receipt.validUntil <= now) reasons.push('EVIDENCE_NOT_CURRENT');
    if (receipt.invalidatedAt !== undefined) reasons.push('EVIDENCE_INVALIDATED');
  };

  if (request.kind === 'VERIFICATION_RECEIPT') {
    const receipt: any = receipts.find(r => String(r._id) === request.id);
    if (!receipt) return denied();
    receiptState(receipt);
    return finish(receipt.workOrderId, 'AVAILABLE', {
      status: receipt.status, verdict: receipt.verdict ?? null, verdictReasons: receipt.verdictReasons ?? [], candidateRevision: receipt.candidateRevision ?? null,
      sourceRevision: receipt.sourceRevision ?? null, sourceAttemptId: receipt.sourceAttemptId ?? null, verificationAttemptId: receipt.verificationAttemptId ?? null,
      verificationRunId: receipt.verificationRunId ?? null, verificationPlanDigest: receipt.verificationPlanDigest ?? null,
      verificationContractDigest: receipt.verificationContractDigest ?? null, checks: receipt.checks ?? [], criterionCoverage: receipt.criterionCoverage ?? [],
      evidenceEnvelopeIds: receipt.evidenceEnvelopeIds ?? [], linkedRunArtifactIds: receipt.linkedRunArtifactIds ?? [],
      validUntil: receipt.validUntil ?? null, invalidatedAt: receipt.invalidatedAt ?? null, recordedAt: receipt.recordedAt ?? null,
    }, null, { storedContentHash: null, computedSha256: null, verified: false });
  }

  if (request.kind === 'EVIDENCE_ENVELOPE') {
    const owner: any = receipts.find(r => (r.evidenceEnvelopeIds ?? []).some(id => String(id) === request.id));
    if (!owner) return denied();
    const e: any = await ctx.db.get(request.id as Id<'evidenceEnvelopes'>);
    if (!scoped(e) || String(e._id) !== request.id || e.workOrderId !== owner.workOrderId
      || (owner.candidateRevision !== undefined && e.candidateRevision !== owner.candidateRevision)
      || (owner.sourceAttemptId !== undefined && e.sourceAttemptId !== owner.sourceAttemptId)
      || (owner.verificationAttemptId !== undefined && e.verificationAttemptId !== owner.verificationAttemptId)) return denied();
    receiptState(owner);
    return finish(e.workOrderId, 'AVAILABLE', {
      checkId: e.checkId, category: e.category, result: e.result, summary: e.summary, tool: e.tool ?? null, producer: e.producer ?? null, independence: e.independence ?? null,
      acceptanceCriterionIds: e.acceptanceCriterionIds ?? [], sourceAttemptId: e.sourceAttemptId ?? null, verificationAttemptId: e.verificationAttemptId ?? null,
      sourceRevision: e.sourceRevision ?? null, candidateRevision: e.candidateRevision ?? null, artifactIds: e.artifactIds ?? [], artifactReferences: e.artifactReferences ?? [],
      contentHash: e.contentHash ?? null, provenance: e.provenance ?? null, recordedAt: e.recordedAt ?? null,
    }, null, { storedContentHash: e.contentHash ?? null, computedSha256: null, verified: false });
  }

  // RUN_ARTIFACT: reachable from a Mission handoff or from a Mission receipt (linked artifact or the artifact's own receipt).
  const reachable = handoffs.some(h => h.artifactIds.some(id => String(id) === request.id))
    || receipts.some(r => (r.linkedRunArtifactIds ?? []).some(id => String(id) === request.id));
  const a: any = reachable ? await ctx.db.get(request.id as Id<'runArtifacts'>) : null;
  if (!scoped(a) || String(a._id) !== request.id) return denied();
  const record = { artifactType: a.artifactType, name: a.name, description: a.description ?? null, repositoryPath: a.repositoryPath ?? null, externalLocation: a.externalLocation ?? null,
    contentHash: a.contentHash ?? null, producer: a.producer ?? null, workflowRunId: a.workflowRunId, sensitivity: a.sensitivity ?? null, retentionPolicy: a.retentionPolicy ?? null, createdAt: a.createdAt ?? null };
  const encoded = a.metadata?.authenticatedResponse?.envelope?.payload?.result?.encoded;
  const stored: string | null = a.contentHash ?? null;
  if (typeof encoded !== 'string') {
    reasons.push('ARTIFACT_BYTES_NOT_HELD_BY_CONTROL_PLANE');
    return finish(a.workOrderId, 'REFERENCE_ONLY', record, null, { storedContentHash: stored, computedSha256: null, verified: false });
  }
  // Bytes are held. Bounded, decoded, and verified against the stored digest before anything leaves; no digest, no bytes.
  if (encoded.length > Math.ceil(SOFIE_MAX_ARTIFACT_BYTES * 4 / 3) + 4 || !stored || !/^sha256:[a-f0-9]{64}$/.test(stored)) return denied();
  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0)); } catch { return denied(); }
  if (bytes.length > SOFIE_MAX_ARTIFACT_BYTES) return denied();
  const computed = 'sha256:' + sha256Hex(bytes);
  if (computed !== stored) return denied();
  if (a.sensitivity !== undefined && !OPEN_SENSITIVITY.has(String(a.sensitivity))) {
    reasons.push('SENSITIVITY_RESTRICTED');
    return finish(a.workOrderId, 'REFERENCE_ONLY', record, null, { storedContentHash: stored, computedSha256: computed, verified: true });
  }
  return finish(a.workOrderId, 'AVAILABLE', record, { encoding: 'base64', mediaType: 'application/json', bytes: bytes.length, sha256: computed, base64: encoded },
    { storedContentHash: stored, computedSha256: computed, verified: true });
}
