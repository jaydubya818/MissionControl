import { beforeEach, describe, expect, it, vi } from 'vitest';
import { evaluateAccountedSettlement } from '../lib/sofieAccountedSettlement';
import { projectEnterpriseResult } from '../lib/sofieEnterpriseResult';
import { enterpriseDigest } from '../../packages/shared/src/sofieEnterprise';
import { getCurrentVerificationRoutingOutcome } from '../lib/currentVerification';

// G1: accounted (non-isolated) execution. Accounting integrity is the point: every test that makes a result
// visible has a sibling that proves the same result stays hidden when exactly one accounting fact is removed.
vi.mock('../lib/currentVerification', () => ({ getCurrentVerificationRoutingOutcome: vi.fn() }));
vi.mock('../lib/enterpriseAttemptAccounting', () => ({ scopeAttemptExposures: () => [0, 0] }));

const digest = 'sha256:' + '1'.repeat(64);
const scope = { tenantId: 'tenant', projectId: 'project', missionId: 'mission' };
const NOW = 1_000_000;

// Faithful index semantics: withIndex('x', q => q.eq(field, value)) filters on the field, as the real database does.
function indexedDb(t: Record<string, any[]>) {
  return { query: (table: string) => { let filter: Record<string, unknown> = {};
    const q: any = { withIndex: (_name: string, fn?: (b: any) => any) => { filter = {}; const b: any = { eq: (field: string, value: unknown) => { filter[field] = value; return b; } }; fn?.(b); return q; },
      order: () => q, take: async (n: number) => (t[table] ?? []).filter(r => Object.entries(filter).every(([k, v]) => r[k] === v)).slice(0, n) }; return q; } };
}
function ledger() {
  const authorization = { schema: 'work-order-cost-authorization/v1', hardLimitUsd: 2, estimatedCostUsd: 1, reservedCostUsd: 1 };
  const source: any = { ...scope, _id: 'source', workOrderId: 'work', workOrderRevisionId: 'revision', status: 'COMPLETED', spentUsd: 0.5, reservedCostUsd: 0,
    executionCostAuthorization: authorization };
  const verifier: any = { ...scope, _id: 'verifier', workOrderId: 'work', status: 'COMPLETED', attemptPurpose: 'VERIFICATION', spentUsd: 0, reservedCostUsd: 0 };
  const t: Record<string, any[]> = {
    inferenceReservations: [{ ...scope, _id: 'res1', workflowRunId: 'source', workOrderId: 'work', state: 'EXHAUSTED', maxCostMicrousd: 1_500_000, maxPhysicalCalls: 4, deadlineAt: NOW - 10, leaseExpiresAt: NOW - 10, reservationDigest: 'rd1' }],
    inferencePhysicalIntents: [{ ...scope, _id: 'i1', workflowRunId: 'source', reservationId: 'res1', state: 'RECEIPTED' }, { ...scope, _id: 'i2', workflowRunId: 'source', reservationId: 'res1', state: 'RECEIPTED' }],
    inferencePhysicalReceipts: [
      { ...scope, _id: 'p1', workflowRunId: 'source', reservationId: 'res1', intentId: 'i1', delivery: 'DELIVERED', status: 'SUCCEEDED', costMicrousd: 200_000, costCompleteness: 'COMPLETE', costClassification: undefined, receiptDigest: 'pd1' },
      { ...scope, _id: 'p2', workflowRunId: 'source', reservationId: 'res1', intentId: 'i2', delivery: 'DELIVERED', status: 'SUCCEEDED', costMicrousd: 300_000, costCompleteness: 'COMPLETE', costClassification: undefined, receiptDigest: 'pd2' }],
    inferenceReconciliations: [],
  };
  const db: any = indexedDb(t);
  return { source, verifier, t, db, run: (over: any = {}) => evaluateAccountedSettlement({ db, source, verifier, tenantId: 'tenant', projectId: 'project', now: NOW, ...over }) };
}
const fail = async (f: ReturnType<typeof ledger>) => { const r: any = await f.run(); expect(r.ok).toBe(false); return r.code as string; };

describe('evaluateAccountedSettlement: settled governed-inference accounting', () => {
  it('settles when every intent has a delivered, complete receipt within the reservation and authorization ceilings', async () => {
    const r: any = await ledger().run();
    expect(r.ok).toBe(true);
    expect(r.accounting).toMatchObject({ basis: 'GOVERNED_INFERENCE_RECEIPTED', totalCostMicrousd: 500_000, authorizedCeilingMicrousd: 1_500_000, providerCalls: 2,
      reservationIds: ['res1'], receiptIds: ['p1', 'p2'], reconciliationIds: [], verifierAccounting: 'ZERO_SPEND_NO_INFERENCE' });
    expect(r.accounting.settlementDigest).toMatch(/^sha256:[a-f0-9]{64}$/);
  });
  it('is deterministic and changes when any receipt changes', async () => {
    const a: any = await ledger().run(), b: any = await ledger().run(), f = ledger(); f.t.inferencePhysicalReceipts[0].receiptDigest = 'changed';
    expect(a.accounting.settlementDigest).toBe(b.accounting.settlementDigest);
    expect(((await f.run()) as any).accounting.settlementDigest).not.toBe(a.accounting.settlementDigest);
  });
  it('uses a COMPLETE provider reconciliation for estimated costs and rejects an unreconciled estimate', async () => {
    const f = ledger(); f.t.inferencePhysicalReceipts[0].costClassification = 'ESTIMATED';
    expect(await fail(f)).toBe('COST_RECONCILIATION_REQUIRED');
    f.t.inferenceReconciliations.push({ ...scope, _id: 'rc1', workflowRunId: 'source', receiptId: 'p1', completeness: 'COMPLETE', observedCostMicrousd: 250_000, reconciliationDigest: 'rcd1' });
    const r: any = await f.run();
    expect(r.ok).toBe(true); expect(r.accounting.totalCostMicrousd).toBe(550_000); expect(r.accounting.reconciliationIds).toEqual(['rc1']);
    f.t.inferenceReconciliations[0].completeness = 'PARTIAL';
    expect(await fail(f)).toBe('COST_RECONCILIATION_REQUIRED');
  });
  it.each([
    ['no cost authorization', (f: any) => { delete f.source.executionCostAuthorization; }, 'COST_AUTHORIZATION_MISSING'],
    ['enterprise reservation present (belongs to the isolated path)', (f: any) => { f.source.executionCostAuthorization.enterprise = {}; }, 'COST_AUTHORIZATION_MISSING'],
    ['no inference reservation', (f: any) => { f.t.inferenceReservations = []; }, 'NO_ACCOUNTED_PROVIDER_ACTIVITY'],
    ['no receipted activity at all', (f: any) => { f.t.inferencePhysicalIntents = []; f.t.inferencePhysicalReceipts = []; }, 'NO_ACCOUNTED_PROVIDER_ACTIVITY'],
    ['reservation still open for further calls', (f: any) => { f.t.inferenceReservations[0].state = 'ACTIVE'; f.t.inferenceReservations[0].deadlineAt = NOW + 5; }, 'RESERVATION_STILL_OPEN'],
    ['an intent is claimed and has no outcome', (f: any) => { f.t.inferencePhysicalIntents[1].state = 'CLAIMED'; }, 'OPEN_PROVIDER_EXPOSURE'],
    ['an intent is ambiguous', (f: any) => { f.t.inferencePhysicalIntents[1].state = 'AMBIGUOUS'; }, 'OPEN_PROVIDER_EXPOSURE'],
    ['a receipted intent has no receipt', (f: any) => { f.t.inferencePhysicalReceipts.pop(); }, 'RECEIPT_COVERAGE_INCOMPLETE'],
    ['two receipts for one intent', (f: any) => { f.t.inferencePhysicalReceipts[1].intentId = 'i1'; }, 'RECEIPT_COVERAGE_INCOMPLETE'],
    ['unknown delivery', (f: any) => { f.t.inferencePhysicalReceipts[0].delivery = 'UNKNOWN'; }, 'RECEIPT_COST_UNKNOWN'],
    ['unknown status', (f: any) => { f.t.inferencePhysicalReceipts[0].status = 'UNKNOWN'; }, 'RECEIPT_COST_UNKNOWN'],
    ['partial cost completeness', (f: any) => { f.t.inferencePhysicalReceipts[0].costCompleteness = 'PARTIAL'; }, 'RECEIPT_COST_UNKNOWN'],
    ['cost classified unknown', (f: any) => { f.t.inferencePhysicalReceipts[0].costClassification = 'UNKNOWN'; }, 'RECEIPT_COST_UNKNOWN'],
    ['missing cost', (f: any) => { delete f.t.inferencePhysicalReceipts[0].costMicrousd; }, 'RECEIPT_COST_UNKNOWN'],
    ['fractional cost', (f: any) => { f.t.inferencePhysicalReceipts[0].costMicrousd = 1.5; }, 'RECEIPT_COST_UNKNOWN'],
    ['negative cost', (f: any) => { f.t.inferencePhysicalReceipts[0].costMicrousd = -1; }, 'RECEIPT_COST_UNKNOWN'],
    ['receipt carries violation codes', (f: any) => { f.t.inferencePhysicalReceipts[0].violationCodes = ['OVER_BUDGET']; }, 'RECEIPT_VIOLATION'],
    ['spend exceeds the reservation ceiling', (f: any) => { f.t.inferenceReservations[0].maxCostMicrousd = 400_000; }, 'SPEND_EXCEEDS_AUTHORITY'],
    ['spend exceeds the authorization hard limit', (f: any) => { f.source.executionCostAuthorization.hardLimitUsd = 0.4; }, 'SPEND_EXCEEDS_AUTHORITY'],
    ['more calls than the reservation allowed', (f: any) => { f.t.inferenceReservations[0].maxPhysicalCalls = 1; }, 'SPEND_EXCEEDS_AUTHORITY'],
    ['run records spend above the hard limit', (f: any) => { f.source.spentUsd = 5; }, 'SPEND_EXCEEDS_AUTHORITY'],
    ['reservation belongs to another WorkOrder', (f: any) => { f.t.inferenceReservations[0].workOrderId = 'other'; }, 'ACCOUNTING_SCOPE_MISMATCH'],
    ['receipt from another tenant', (f: any) => { f.t.inferencePhysicalReceipts[0].tenantId = 'other'; }, 'ACCOUNTING_SCOPE_MISMATCH'],
    ['intent from another project', (f: any) => { f.t.inferencePhysicalIntents[0].projectId = 'other'; }, 'ACCOUNTING_SCOPE_MISMATCH'],
    ['receipt bound to a foreign reservation', (f: any) => { f.t.inferencePhysicalReceipts[0].reservationId = 'foreign'; }, 'ACCOUNTING_SCOPE_MISMATCH'],
    ['source Attempt from another project', (f: any) => { f.source.projectId = 'other'; }, 'ACCOUNTING_SCOPE_MISMATCH'],
    ['verifier spent money', (f: any) => { f.verifier.spentUsd = 0.01; }, 'VERIFIER_ACCOUNTING_UNSETTLED'],
    ['verifier holds a reservation', (f: any) => { f.verifier.reservedCostUsd = 1; }, 'VERIFIER_ACCOUNTING_UNSETTLED'],
    ['verifier has inference activity that is not settled', (f: any) => { f.t.inferencePhysicalIntents.push({ ...scope, _id: 'v1', workflowRunId: 'verifier', reservationId: 'resV', state: 'CLAIMED' }); }, 'VERIFIER_ACCOUNTING_UNSETTLED'],
  ])('fails closed: %s', async (_name, change, code) => {
    const f = ledger(); change(f); expect(await fail(f)).toBe(code);
  });
  it('rejects a bounded-read overflow instead of settling on a partial ledger', async () => {
    const f = ledger(); f.t.inferencePhysicalReceipts = Array.from({ length: 101 }, (_, i) => ({ ...f.t.inferencePhysicalReceipts[0], _id: `x${i}`, intentId: `i${i}` }));
    expect(await fail(f)).toBe('RECEIPT_COVERAGE_INCOMPLETE');
  });
});

function resultFixture(opts: { enterpriseMode?: boolean } = {}) {
  const l = ledger();
  const owner = { _id: 'owner', active: true, tenantId: 'tenant', authId: 'user_Owner123' };
  const mission = { ...scope, _id: 'mission', ownerOperatorId: 'owner', currentPlanId: 'plan', state: 'AWAITING_ACCEPTANCE' };
  const wo = { ...scope, _id: 'work', missionPlanId: 'plan', missionPlanRevision: 1, state: 'DONE', currentRevisionId: 'revision', currentRevisionNumber: 1, qualityContractDigest: digest,
    verificationContractDigest: digest, verificationContract: { schemaVersion: 2, enforcementMode: 'ENFORCED' }, metadata: { missionBlueprintId: 'blueprint' } };
  const assertion = { ...scope, _id: 'assertion', assertionId: 'check', status: 'PASS', requiresIndependentValidation: true, validatorWorkflowRunId: 'verifier', verificationReceiptId: 'receipt', linkedWorkOrderIds: ['work'] };
  const plan = { ...scope, _id: 'plan', revisionNumber: 1, qualityContractDigest: digest, approvedBy: 'owner', status: 'APPROVED', decidedActorSource: 'AUTHENTICATED', approvedAt: 1,
    releasedWorkOrderIds: ['work'], workOrderBlueprints: [{ id: 'blueprint' }], assertions: [{ assertionId: 'check' }] };
  Object.assign(l.source, { executorInvocationId: 'producer-invocation', factoryDefinitionVersionId: 'producer-factory', factoryConfigurationDigest: 'producer-version', executionClaimedBy: 'cloud-worker-1',
    executorHostId: 'host-1', sandboxAllocationId: 'sb-1', headSha: 'candidate',
    factoryContinuation: { status: 'READY_TO_PUBLISH', candidateRevision: 'candidate', sourceRevision: 'base', verificationReceiptId: 'receipt', publicationValidUntil: NOW + 90_000 } });
  Object.assign(l.verifier, { headSha: 'candidate', verificationAttemptBinding: { sourceAttemptId: 'source', verificationSubject: { kind: 'GIT_CANDIDATE', candidateSha: 'candidate' } }, workOrderRevisionId: 'revision', executorInvocationId: 'verifier-invocation', factoryDefinitionVersionId: 'verifier-factory', factoryConfigurationDigest: 'verifier-version' });
  const receipt = { ...scope, _id: 'receipt', workOrderId: 'work', evidenceEnvelopeIds: ['evidence'], validUntil: Date.now() + 60_000, status: 'PASSED', independenceValid: true, validationAssertionId: 'assertion', acceptanceCriterionId: 'check',
    sourceAttemptId: 'source', verificationAttemptId: 'verifier', workflowRunId: 'verifier', workOrderRevisionNumber: 1, verificationRunId: 'verification-run', verificationPlanDigest: digest,
    verificationContractDigest: digest, candidateRevision: 'candidate' };
  const rows: any = { owner, mission, plan, source: l.source, verifier: l.verifier, receipt, project: { _id: 'project', tenantId: 'tenant', ...(opts.enterpriseMode ? { enterpriseAccountingMode: 'ISOLATED_DETERMINISTIC' } : {}) },
    artifact: { ...scope, _id: 'artifact', workOrderId: 'work', workflowRunId: 'source' }, evidence: { ...scope, _id: 'evidence', workOrderId: 'work', sourceAttemptId: 'source', verificationAttemptId: 'verifier' } };
  const tables: any = { ...l.t, workOrders: [wo], validationAssertions: [assertion],
    missionHandoffs: [{ ...scope, _id: 'handoff', workOrderId: 'work', workflowRunId: 'source', outcome: 'COMPLETE', artifactIds: ['artifact'], createdAt: 1, incompleteAssertionIds: [], unknownAssertionIds: [] }] };
  const ctx: any = { db: { get: async (id: string) => rows[id] ?? null, query: indexedDb(tables).query } };
  const connection: any = { ...scope, ownerId: 'owner', expiresAt: Date.now() + 60_000, resultScope: { missionId: 'mission', planId: 'plan', planRevision: 1, planDigest: enterpriseDigest(plan) } };
  vi.mocked(getCurrentVerificationRoutingOutcome).mockResolvedValue({ eligible: true, current: true, verifiedOutcome: 'SUCCESS', sourceAttemptId: 'source', verificationAttemptId: 'verifier',
    verificationReceiptId: 'receipt', evidenceSetDigest: digest, candidateRevision: 'candidate', verificationRunId: 'verification-run', verificationPlanDigest: digest, reasons: [] } as any);
  return { ...l, rows, tables, run: () => projectEnterpriseResult(ctx, connection, 'mission' as any, connection.resultScope.planDigest) };
}
beforeEach(() => vi.clearAllMocks());

describe('enterprise.result for authorized, accounted execution by an admitted worker (G1)', () => {
  it('yields a verified delivery outcome with settled accounting, exact candidate, worker and publication state', async () => {
    const f = resultFixture(); f.t.inferenceReservations[0].deadlineAt = 1; f.t.inferenceReservations[0].leaseExpiresAt = 1;
    const r: any = await f.run();
    expect(r.reasons).toEqual([]);
    expect(r).toMatchObject({ status: 'AVAILABLE', enterpriseQualityGate: 'PASS', scope: 'ACCOUNTED_EXECUTION', executionAuthority: 'NONE' });
    expect(r.workOrders[0]).toMatchObject({ workOrderId: 'work', gate: 'PASS', independentlyVerified: true, candidate: 'candidate', sourceAttemptId: 'source', verificationAttemptId: 'verifier',
      provider: null, runtimeImage: null, reservationDigest: null, proofDigest: null, verifierSettlementDigest: null, factoryVersion: 'producer-version',
      accounting: { basis: 'GOVERNED_INFERENCE_RECEIPTED', totalCostMicrousd: 500_000, receiptIds: ['p1', 'p2'] },
      publication: { state: 'READY_TO_PUBLISH', candidateRevision: 'candidate', publishedAt: null, publicationValidUntil: NOW + 90_000 },
      worker: { workerId: null, claimedBy: 'cloud-worker-1', hostId: 'host-1', sandboxAllocationId: 'sb-1' } });
  });
  it.each([
    ['missing settlement', (f: any) => { f.t.inferencePhysicalReceipts.pop(); }, 'ACCOUNTING_SETTLEMENT_REQUIRED: work: RECEIPT_COVERAGE_INCOMPLETE'],
    ['missing worker attribution', (f: any) => { delete f.source.executionClaimedBy; }, 'WORKER_ATTRIBUTION_REQUIRED'],
    ['publication candidate differs from the verified candidate', (f: any) => { f.source.factoryContinuation.candidateRevision = 'other'; }, 'PUBLICATION_CANDIDATE_MISMATCH'],
    ['receipt candidate differs from the verified candidate', (f: any) => { f.rows.receipt.candidateRevision = 'other'; }, 'PUBLICATION_CANDIDATE_MISMATCH'],
    ['verifier is not a verification Attempt', (f: any) => { f.verifier.attemptPurpose = 'IMPLEMENTATION'; }, 'RESULT_PROJECTION_INCOMPLETE'],
    ['verifier shares the producer invocation', (f: any) => { f.verifier.executorInvocationId = 'producer-invocation'; }, 'RESULT_PROJECTION_INCOMPLETE'],
  ])('stays NOT_AVAILABLE with %s', async (_n, change, reason) => {
    const f = resultFixture(); f.t.inferenceReservations[0].deadlineAt = 1; f.t.inferenceReservations[0].leaseExpiresAt = 1; change(f);
    const r: any = await f.run();
    expect(r.status).toBe('NOT_AVAILABLE'); expect(r.enterpriseQualityGate).toBe('NOT_ESTABLISHED'); expect(r.workOrders).toEqual([]);
    expect(r.reasons.some((x: string) => x.startsWith(reason))).toBe(true);
  });
  it('keeps the paid-authority fence: an enterprise-accounting project never takes the accounted path', async () => {
    const f = resultFixture({ enterpriseMode: true }); f.t.inferenceReservations[0].deadlineAt = 1; f.t.inferenceReservations[0].leaseExpiresAt = 1;
    const r: any = await f.run();
    expect(r.status).toBe('NOT_AVAILABLE'); expect(r.reasons).toContain('SETTLEMENT_REQUIRED'); expect(r.workOrders).toEqual([]);
  });
  it('does not make a result visible while the reservation could still accept provider calls', async () => {
    const f = resultFixture(); f.t.inferenceReservations[0].state = 'ACTIVE'; f.t.inferenceReservations[0].deadlineAt = Date.now() + 60_000;
    const r: any = await f.run();
    expect(r.status).toBe('NOT_AVAILABLE'); expect(r.reasons.some((x: string) => x.includes('RESERVATION_STILL_OPEN'))).toBe(true);
  });
});
