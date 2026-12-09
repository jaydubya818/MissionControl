import { describe, expect, it } from 'vitest';
import { projectAttempts } from '../lib/sofieAttemptProjection';
import { projectDecisions } from '../lib/sofieDecisions';

const scope = { tenantId: 'tenant', projectId: 'project', missionId: 'mission' };
const mission: any = { ...scope, _id: 'mission', state: 'IN_PROGRESS' };
const run = (over: any = {}) => ({ ...scope, _id: 'run-1', runId: 'r1', workOrderId: 'wo-1', workOrderRevisionId: 'rev-1', status: 'RUNNING', startedAt: 10, ...over });

describe('projectAttempts (G2): authoritative Attempt records only', () => {
  it('exposes canonical ids, worker, state, timestamps and artifact references verbatim', () => {
    const out = projectAttempts({ mission, receipts: [], artifacts: [{ ...scope, _id: 'art-1', workflowRunId: 'run-1' }],
      runs: [run({ attemptPurpose: 'IMPLEMENTATION', executionPhase: 'EXECUTING', executionEnvironment: 'CLOUD', executionClaimedBy: 'worker-a', executionClaimedAt: 11,
        executionHeartbeatAt: 12, lease: { leaseId: 'l', ownerId: 'o', workerId: 'cloud-worker-1', workerSessionId: 's1', workerGeneration: 3, claimedAt: 11, heartbeatAt: 12, expiresAt: 99 },
        headSha: 'abc', sandboxAllocationId: 'sb-1' })] });
    expect(out.attemptsTruncated).toBe(false);
    expect(out.attempts[0]).toMatchObject({ id: 'run-1', runId: 'r1', workOrderId: 'wo-1', purpose: 'IMPLEMENTATION', status: 'RUNNING', executionPhase: 'EXECUTING',
      worker: { workerId: 'cloud-worker-1', workerSessionId: 's1', workerGeneration: 3, claimedBy: 'worker-a', sandboxAllocationId: 'sb-1' },
      timestamps: { startedAt: 10, claimedAt: 11, heartbeatAt: 12, leaseExpiresAt: 99, completedAt: null },
      failure: null, candidate: { headSha: 'abc', treeSha: null, executionBaseSha: null }, artifactIds: ['art-1'] });
  });
  it('reports nothing it cannot read: absent fields are null, no progress is invented', () => {
    const a = projectAttempts({ mission, receipts: [], artifacts: [], runs: [run()] }).attempts[0] as any;
    expect(a.worker).toEqual({ workerId: null, workerSessionId: null, workerGeneration: null, claimedBy: null, hostId: null, sandboxAllocationId: null });
    expect(a.recovery).toMatchObject({ disposition: null, quarantine: null, retryDecision: null });
    expect(a.continuation).toBeNull();
    expect(a).not.toHaveProperty('progress');
    expect(a).not.toHaveProperty('percentComplete');
  });
  it('surfaces failure and recovery lineage (INTERRUPTED, LOST, retry, quarantine)', () => {
    const [lost, interrupted, failed] = projectAttempts({ mission, receipts: [], artifacts: [], runs: [
      run({ _id: 'lost', status: 'FAILED', runtimeDisposition: 'LOST', runtimeDispositionReason: 'lease expired', runtimeReconciledAt: 50, executionStaleRecoveryCount: 2,
        executionQuarantine: { code: 'Q', reason: 'unsafe', quarantinedAt: 51, actor: 'sys', staleRecoveryCount: 2 } }),
      run({ _id: 'int', runtimeDisposition: 'INTERRUPTED', executionRetryOfClaimId: 'claim-0', executionRetryReason: 'worker stop', executionAttemptNumber: 2 }),
      run({ _id: 'bad', status: 'FAILED', failureClass: 'NON_RETRYABLE_RESULT', failureCode: 'TESTS_FAILED', failureStage: 'VALIDATING', retryable: false, failureReason: 'tests',
        retryDecision: { allowed: false, reason: 'no', evaluatedAt: 1, sourceAttemptId: 'bad', replacementAttemptId: 'next' } }),
    ] }).attempts as any[];
    expect(lost.recovery).toMatchObject({ disposition: 'LOST', reason: 'lease expired', staleRecoveryCount: 2, quarantine: { code: 'Q', reason: 'unsafe', quarantinedAt: 51 } });
    expect(interrupted.recovery).toMatchObject({ disposition: 'INTERRUPTED', retryOfClaimId: 'claim-0', retryReason: 'worker stop', attemptNumber: 2 });
    expect(failed.failure).toEqual({ class: 'NON_RETRYABLE_RESULT', code: 'TESTS_FAILED', stage: 'VALIDATING', retryable: false, reason: 'tests' });
    expect(failed.recovery.retryDecision).toEqual({ allowed: false, sourceAttemptId: 'bad', replacementAttemptId: 'next' });
  });
  it('links verification Attempts to their source Attempt and receipts, and publication continuation', () => {
    const out = projectAttempts({ mission, artifacts: [], runs: [
      run({ _id: 'src', factoryContinuation: { status: 'READY_TO_PUBLISH', candidateRevision: 'c1', sourceRevision: 's1', verificationReceiptId: 'rc', pausedAt: 1, workOrderRevisionNumber: 1, verificationRunId: 'vr' } }),
      run({ _id: 'ver', attemptPurpose: 'VERIFICATION', evidenceState: 'PASSING', verificationAttemptBinding: { sourceAttemptId: 'src' } })],
      receipts: [{ ...scope, _id: 'rc', workflowRunId: 'ver', verificationAttemptId: 'ver', sourceAttemptId: 'src', status: 'PASSED', verdict: 'PASS', candidateRevision: 'c1', validUntil: 500 }] });
    const [src, ver] = out.attempts as any[];
    expect(src.continuation).toMatchObject({ status: 'READY_TO_PUBLISH', candidateRevision: 'c1', verificationReceiptId: 'rc', publishedAt: null });
    expect(ver.verification.sourceAttemptId).toBe('src');
    expect(ver.verification.evidenceState).toBe('PASSING');
    expect(ver.verification.receipts).toEqual([{ id: 'rc', status: 'PASSED', verdict: 'PASS', candidateRevision: 'c1', validUntil: 500, invalidatedAt: null }]);
  });
  it('fails closed on any cross-tenant, cross-project or cross-mission row', () => {
    for (const bad of [{ tenantId: 'other' }, { projectId: 'other' }, { missionId: 'other' }]) {
      expect(() => projectAttempts({ mission, receipts: [], artifacts: [], runs: [run(bad)] })).toThrow('ENTERPRISE_ACCESS_DENIED');
      expect(() => projectAttempts({ mission, runs: [run()], artifacts: [], receipts: [{ ...scope, ...bad, _id: 'rc', workflowRunId: 'run-1', status: 'PASSED' }] })).toThrow('ENTERPRISE_ACCESS_DENIED');
      expect(() => projectAttempts({ mission, runs: [run()], receipts: [], artifacts: [{ ...scope, ...bad, _id: 'a', workflowRunId: 'run-1' }] })).toThrow('ENTERPRISE_ACCESS_DENIED');
    }
  });
  it('caps at 200 Attempts and says so', () => {
    const runs = Array.from({ length: 201 }, (_, i) => run({ _id: `r${i}`, runId: `r${i}` }));
    const out = projectAttempts({ mission, runs, receipts: [], artifacts: [] });
    expect(out.attempts).toHaveLength(200);
    expect(out.attemptsTruncated).toBe(true);
  });
});

const wo = (over: any = {}) => ({ ...scope, _id: 'wo-1', state: 'IN_PROGRESS', currentRevisionId: 'rev-1', blockingIssue: null, ...over });
const base = (over: any = {}) => ({ planId: 'plan-1', planDigest: 'sha256:' + 'a'.repeat(64), workOrders: [] as any[], attempts: [] as any[], now: 1000, ...over, mission: { ...mission, ...over.mission } });

describe('projectDecisions (G4): structured, typed, backward compatible', () => {
  it('distinguishes routine execution from blocked execution', () => {
    const d = projectDecisions(base({ workOrders: [wo(), wo({ _id: 'wo-2', state: 'BLOCKED', blockingIssue: 'repo access' })] }));
    const routine = d.find(x => x.subject.id === 'wo-1')!, blocked = d.find(x => x.subject.id === 'wo-2')!;
    expect(routine).toMatchObject({ kind: 'ROUTINE_EXECUTION', code: 'EXECUTION_IN_PROGRESS', status: 'INFORMATIONAL', actionable: false, requiredFrom: 'NONE' });
    expect(blocked).toMatchObject({ kind: 'BLOCKED_EXECUTION', code: 'WORK_ORDER_BLOCKED', status: 'OPEN', actionable: true, responseChannel: 'MISSION_CONTROL', summary: expect.stringContaining('repo access') });
  });
  it('flags mandatory human decisions: draft, plan approval, WorkOrder approval, review, explicit human action', () => {
    const codes = (o: any) => projectDecisions(base(o)).filter(x => x.kind === 'MANDATORY_HUMAN_DECISION').map(x => x.code);
    expect(codes({ mission: { state: 'DRAFT' } })).toEqual(['MISSION_DRAFT_NEXT_ACTION']);
    expect(codes({ mission: { state: 'AWAITING_PLAN_APPROVAL' } })).toEqual(['PLAN_APPROVAL_REQUIRED']);
    expect(codes({ workOrders: [wo({ state: 'AWAITING_APPROVAL' })] })).toEqual(['WORK_ORDER_APPROVAL_REQUIRED']);
    expect(codes({ mission: { requiredHumanAction: 'Confirm scope' } })).toEqual(['MISSION_HUMAN_ACTION_REQUIRED']);
    expect(codes({ attempts: [{ _id: 'a1', workOrderId: 'wo-1', factoryContinuation: { status: 'AWAITING_HUMAN_REVIEW', candidateRevision: 'c1' } }] })).toEqual(['HUMAN_REVIEW_REQUIRED']);
  });
  it('separates final acceptance from publication approval, binding the exact candidate and expiry', () => {
    const d = projectDecisions(base({ mission: { state: 'AWAITING_ACCEPTANCE' },
      attempts: [{ _id: 'a1', workOrderId: 'wo-1', workOrderRevisionId: 'rev-1', factoryContinuation: { status: 'READY_TO_PUBLISH', candidateRevision: 'c1', publicationValidUntil: 5000 } }] }));
    expect(d.find(x => x.kind === 'FINAL_ACCEPTANCE')).toMatchObject({ code: 'MISSION_ACCEPTANCE_REQUIRED', requiredFrom: 'OWNER', subject: { type: 'MISSION', id: 'mission' } });
    expect(d.find(x => x.kind === 'PUBLICATION_APPROVAL')).toMatchObject({ code: 'PUBLICATION_APPROVAL_REQUIRED', subject: { type: 'ATTEMPT', id: 'a1' },
      binding: { candidateRevision: 'c1', workOrderRevisionId: 'rev-1' }, expiresAt: 5000 });
  });
  it('derives blocked state from Mission and quarantined Attempts, not from prose', () => {
    const d = projectDecisions(base({ mission: { blockingReason: 'budget hold' }, attempts: [{ _id: 'q', workOrderId: 'wo-1', executionQuarantine: { code: 'Q', reason: 'x', quarantinedAt: 1 } }] }));
    expect(d.map(x => x.code).sort()).toEqual(['ATTEMPT_QUARANTINED', 'MISSION_BLOCKED']);
  });
  it('gives stable ids that change only when the situation changes, and every record has the full shape', () => {
    const a = projectDecisions(base({ mission: { state: 'AWAITING_PLAN_APPROVAL' } })), b = projectDecisions(base({ mission: { state: 'AWAITING_PLAN_APPROVAL' }, now: 2000 }));
    expect(a[0].decisionId).toBe(b[0].decisionId);
    expect(a[0].decisionId).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(a[0]).toMatchObject({ schema: 'sofie-decision/v1', binding: { planDigest: 'sha256:' + 'a'.repeat(64) }, responseChannel: 'MISSION_CONTROL', expiresAt: null, observedAt: 1000 });
    expect(projectDecisions(base({ mission: { state: 'AWAITING_ACCEPTANCE' } }))[0].decisionId).not.toBe(a[0].decisionId);
  });
  it('emits nothing actionable for a terminal Mission and never offers a way for Sofie to answer', () => {
    const d = projectDecisions(base({ mission: { state: 'DONE' }, workOrders: [wo({ state: 'DONE' })] }));
    expect(d.filter(x => x.actionable)).toEqual([]);
    expect(d.every(x => x.responseChannel === 'MISSION_CONTROL')).toBe(true);
  });
});
