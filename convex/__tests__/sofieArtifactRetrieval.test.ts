import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { validateEnterpriseRequest, enterpriseDigest, SOFIE_CAPABILITIES } from '../../packages/shared/src/sofieEnterprise';
import { retrieveEnterpriseArtifact } from '../lib/sofieArtifactRetrieval';

const digest = 'sha256:' + '1'.repeat(64);
describe('enterprise.artifact request contract (G5)', () => {
  const ok = { operation: 'enterprise.artifact', connectionId: 'c', missionId: 'm', expectedPlanDigest: digest, kind: 'RUN_ARTIFACT', id: 'a' };
  it('is a declared capability and validates strictly', () => {
    expect(SOFIE_CAPABILITIES).toContain('enterprise.artifact');
    expect(validateEnterpriseRequest(ok)).toEqual(ok);
    for (const kind of ['VERIFICATION_RECEIPT', 'EVIDENCE_ENVELOPE']) expect(validateEnterpriseRequest({ ...ok, kind })).toMatchObject({ kind });
  });
  it.each([
    ['unknown kind', { kind: 'FILE' }], ['extra key', { extra: 1 }], ['non-digest plan', { expectedPlanDigest: 'abc' }],
    ['null plan digest', { expectedPlanDigest: null }], ['blank id', { id: ' ' }], ['overlong id', { id: 'x'.repeat(201) }],
  ])('rejects %s', (_n, patch) => { expect(() => validateEnterpriseRequest({ ...ok, ...patch })).toThrow('ENTERPRISE_REQUEST_INVALID'); });
  it('rejects a missing key', () => { const { id: _id, ...rest } = ok; expect(() => validateEnterpriseRequest(rest)).toThrow('ENTERPRISE_REQUEST_INVALID'); });
});

const scope = { tenantId: 'tenant', projectId: 'project', missionId: 'mission' };
function fixture() {
  const bytes = Buffer.from(JSON.stringify({ candidate: { commit: 'cand' }, note: 'signed bundle' }));
  const bundleHash = 'sha256:' + createHash('sha256').update(bytes).digest('hex');
  const plan: any = { ...scope, _id: 'plan', revisionNumber: 1, qualityContractDigest: digest, approvedBy: 'owner', status: 'APPROVED', decidedActorSource: 'AUTHENTICATED', approvedAt: 1,
    releasedWorkOrderIds: ['work'], workOrderBlueprints: [{ id: 'bp' }], assertions: [] };
  const rows: Record<string, any> = {
    owner: { _id: 'owner', active: true, tenantId: 'tenant', authId: 'user_Owner123' },
    mission: { ...scope, _id: 'mission', ownerOperatorId: 'owner', currentPlanId: 'plan', state: 'AWAITING_ACCEPTANCE' }, plan,
    inline: { ...scope, _id: 'inline', workOrderId: 'work', workflowRunId: 'src', artifactType: 'STRUCTURED_OUTPUT', name: 'result.json', contentHash: bundleHash,
      createdAt: 5, metadata: { authenticatedResponse: { envelope: { payload: { result: { encoded: bytes.toString('base64') } } } } } },
    repoOnly: { ...scope, _id: 'repoOnly', workOrderId: 'work', workflowRunId: 'src', artifactType: 'CODE_DIFF', name: 'change.diff', repositoryPath: 'src/a.ts', contentHash: 'sha256:' + '2'.repeat(64), createdAt: 6 },
    foreign: { ...scope, missionId: 'other', _id: 'foreign', workOrderId: 'work', workflowRunId: 'src', artifactType: 'OTHER', name: 'x' },
    unlinked: { ...scope, _id: 'unlinked', workOrderId: 'work', workflowRunId: 'src', artifactType: 'OTHER', name: 'u' },
    secret: { ...scope, _id: 'secret', workOrderId: 'work', workflowRunId: 'src', artifactType: 'LOG_BUNDLE', name: 's', sensitivity: 'RESTRICTED', contentHash: bundleHash,
      metadata: { authenticatedResponse: { envelope: { payload: { result: { encoded: bytes.toString('base64') } } } } } },
    receipt: { ...scope, _id: 'receipt', workOrderId: 'work', workflowRunId: 'ver', verificationAttemptId: 'ver', sourceAttemptId: 'src', status: 'PASSED', verdict: 'PASS', candidateRevision: 'cand',
      sourceRevision: 'base', evidenceEnvelopeIds: ['evidence'], linkedRunArtifactIds: ['repoOnly'], validUntil: Date.now() + 30_000, recordedAt: 7, checks: [{ id: 'c' }], criterionCoverage: [] },
    evidence: { ...scope, _id: 'evidence', workOrderId: 'work', workflowRunId: 'ver', sourceAttemptId: 'src', verificationAttemptId: 'ver', checkId: 'unit', category: 'TEST', result: 'PASSED',
      summary: '12 passed', candidateRevision: 'cand', sourceRevision: 'base', artifactIds: [], artifactReferences: [], provenance: 'LIVE', recordedAt: 7, acceptanceCriterionIds: ['c'] },
  };
  const tables: Record<string, any[]> = { missionHandoffs: [{ ...scope, _id: 'h', workOrderId: 'work', workflowRunId: 'src', outcome: 'COMPLETE', artifactIds: ['inline', 'secret'], createdAt: 1 }],
    verificationReceipts: [rows.receipt] };
  const ctx: any = { db: { get: async (id: string) => rows[id] ?? null, query: (t: string) => { const q: any = { withIndex: () => q, order: () => q, take: async () => tables[t] ?? [] }; return q; } } };
  const connection: any = { ...scope, ownerId: 'owner', expiresAt: Date.now() + 120_000, resultScope: { missionId: 'mission', planId: 'plan', planRevision: 1, planDigest: enterpriseDigest(plan) } };
  const get = (kind: string, id: string, planDigest = connection.resultScope.planDigest) =>
    retrieveEnterpriseArtifact(ctx, connection, { operation: 'enterprise.artifact', connectionId: 'c', missionId: 'mission', expectedPlanDigest: planDigest, kind, id } as any);
  return { rows, tables, get, bytes, bundleHash, plan };
}

describe('retrieveEnterpriseArtifact (G5): authorized access with integrity', () => {
  it('returns inline artifact bytes only after the digest verifies', async () => {
    const f = fixture(); const r: any = await f.get('RUN_ARTIFACT', 'inline');
    expect(r).toMatchObject({ schema: 'enterprise-artifact-retrieval/v1', status: 'AVAILABLE', kind: 'RUN_ARTIFACT', id: 'inline', workOrderId: 'work', executionAuthority: 'NONE',
      integrity: { storedContentHash: f.bundleHash, computedSha256: f.bundleHash, verified: true } });
    expect(Buffer.from(r.content.base64, 'base64').equals(f.bytes)).toBe(true);
    expect(r.content).toMatchObject({ encoding: 'base64', bytes: f.bytes.length, sha256: f.bundleHash });
    expect(r.recordDigest).toBe(enterpriseDigest(r.record));
    expect(r.record).toMatchObject({ artifactType: 'STRUCTURED_OUTPUT', name: 'result.json', contentHash: f.bundleHash });
    expect(r.plan.planDigest).toBe(enterpriseDigest(f.plan));
  });
  it('fails closed when retained bytes do not match the stored digest', async () => {
    const f = fixture(); f.rows.inline.contentHash = 'sha256:' + '9'.repeat(64);
    await expect(f.get('RUN_ARTIFACT', 'inline')).rejects.toThrow('ENTERPRISE_RESULT_BINDING');
  });
  it('fails closed when retained bytes have no stored digest to verify against', async () => {
    const f = fixture(); delete f.rows.inline.contentHash;
    await expect(f.get('RUN_ARTIFACT', 'inline')).rejects.toThrow('ENTERPRISE_RESULT_BINDING');
  });
  it('is honest about artifacts whose bytes Mission Control does not hold: reference only, no content', async () => {
    const r: any = await fixture().get('RUN_ARTIFACT', 'repoOnly');
    expect(r).toMatchObject({ status: 'REFERENCE_ONLY', content: null, integrity: { storedContentHash: 'sha256:' + '2'.repeat(64), computedSha256: null, verified: false },
      record: { repositoryPath: 'src/a.ts', artifactType: 'CODE_DIFF' } });
    expect(r.reasons).toContain('ARTIFACT_BYTES_NOT_HELD_BY_CONTROL_PLANE');
  });
  it('withholds bytes of restricted-sensitivity artifacts', async () => {
    const r: any = await fixture().get('RUN_ARTIFACT', 'secret');
    expect(r.content).toBeNull(); expect(r.status).toBe('REFERENCE_ONLY'); expect(r.reasons).toContain('SENSITIVITY_RESTRICTED');
  });
  it('returns verification receipt evidence with a digest the caller can recompute', async () => {
    const r: any = await fixture().get('VERIFICATION_RECEIPT', 'receipt');
    expect(r).toMatchObject({ status: 'AVAILABLE', content: null, record: { status: 'PASSED', verdict: 'PASS', candidateRevision: 'cand', evidenceEnvelopeIds: ['evidence'], sourceAttemptId: 'src', verificationAttemptId: 'ver' } });
    expect(r.recordDigest).toBe(enterpriseDigest(r.record));
    expect(r.freshUntil).toBeLessThanOrEqual(Date.now() + 60_000);
  });
  it('returns evidence envelopes only when a Mission receipt owns them and the candidate matches', async () => {
    const f = fixture(); const r: any = await f.get('EVIDENCE_ENVELOPE', 'evidence');
    expect(r).toMatchObject({ status: 'AVAILABLE', record: { checkId: 'unit', result: 'PASSED', summary: '12 passed', candidateRevision: 'cand' } });
    f.rows.evidence.candidateRevision = 'other-candidate';
    await expect(f.get('EVIDENCE_ENVELOPE', 'evidence')).rejects.toThrow('ENTERPRISE_RESULT_BINDING');
  });
  it('denies rows outside the Mission or unreachable from its handoffs and receipts, with no existence oracle', async () => {
    const f = fixture();
    for (const [kind, id] of [['RUN_ARTIFACT', 'foreign'], ['RUN_ARTIFACT', 'unlinked'], ['RUN_ARTIFACT', 'nope'], ['EVIDENCE_ENVELOPE', 'inline'], ['VERIFICATION_RECEIPT', 'inline']] as const) {
      await expect(f.get(kind, id)).rejects.toThrow('ENTERPRISE_RESULT_BINDING');
    }
  });
  it('denies a cross-tenant row even when a receipt links it', async () => {
    const f = fixture(); f.rows.repoOnly.tenantId = 'other';
    await expect(f.get('RUN_ARTIFACT', 'repoOnly')).rejects.toThrow('ENTERPRISE_RESULT_BINDING');
  });
  it('requires the exact approved Plan: stale digest, unscoped or other-Mission connection', async () => {
    const f = fixture();
    await expect(f.get('RUN_ARTIFACT', 'inline', 'sha256:' + '3'.repeat(64))).rejects.toThrow('ENTERPRISE_PLAN_STALE');
    const ctx: any = { db: { get: async (id: string) => f.rows[id] ?? null, query: () => { throw Error('must not query'); } } };
    const req: any = { operation: 'enterprise.artifact', connectionId: 'c', missionId: 'mission', expectedPlanDigest: digest, kind: 'RUN_ARTIFACT', id: 'inline' };
    await expect(retrieveEnterpriseArtifact(ctx, { ...scope, ownerId: 'owner', expiresAt: Date.now() + 1000 } as any, req)).rejects.toThrow('ENTERPRISE_RESULT_BINDING');
    await expect(retrieveEnterpriseArtifact(ctx, { ...scope, ownerId: 'owner', expiresAt: Date.now() + 1000, resultScope: { missionId: 'other' } } as any, req)).rejects.toThrow('ENTERPRISE_RESULT_BINDING');
  });
  it('rejects oversized inline content instead of truncating it', async () => {
    const f = fixture(); f.rows.inline.metadata.authenticatedResponse.envelope.payload.result.encoded = Buffer.alloc(260_000, 1).toString('base64');
    await expect(f.get('RUN_ARTIFACT', 'inline')).rejects.toThrow('ENTERPRISE_RESULT_BINDING');
  });
});
