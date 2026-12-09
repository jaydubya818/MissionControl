import { describe, expect, it } from 'vitest';
import { projectMission } from '../sofieEnterprise';

// G3: enterprise.read beyond the empty case. Real-shaped WorkOrders, Plan dependencies, assignments,
// Attempts and state transitions are read through the production projection over an in-memory ledger.
const scope = { tenantId: 'tenant', projectId: 'project', missionId: 'mission' };
function ledger() {
  const t: Record<string, any[]> = {
    missionPlans: [{ ...scope, _id: 'plan', revisionNumber: 2, status: 'APPROVED', workOrderBlueprints: [
      { id: 'bp-schema', title: 'Schema', dependsOnBlueprintIds: [] },
      { id: 'bp-api', title: 'API', dependsOnBlueprintIds: ['bp-schema'] },
      { id: 'bp-ui', title: 'UI', dependsOnBlueprintIds: ['bp-api', 'bp-docs'] }] }],
    workOrders: [
      { ...scope, _id: 'wo-schema', title: 'Schema', state: 'DONE', currentRevisionId: 'r-s', missionPlanId: 'plan', assignedAgent: 'agent-1', assignedSquad: 'squad-a', ownerMemberId: 'member-1', metadata: { missionBlueprintId: 'bp-schema' } },
      { ...scope, _id: 'wo-api', title: 'API', state: 'IN_PROGRESS', currentRevisionId: 'r-a', missionPlanId: 'plan', assignedAgent: 'agent-2', metadata: { missionBlueprintId: 'bp-api' } },
      { ...scope, _id: 'wo-ui', title: 'UI', state: 'BLOCKED', blockingIssue: 'waiting on API', currentRevisionId: 'r-u', missionPlanId: 'plan', metadata: { missionBlueprintId: 'bp-ui' } }],
    missionHandoffs: [],
    workflowRuns: [
      { ...scope, _id: 'att-1', runId: 'a1', workOrderId: 'wo-schema', workOrderRevisionId: 'r-s', status: 'COMPLETED', startedAt: 1, completedAt: 5, attemptPurpose: 'IMPLEMENTATION', lease: { workerId: 'cloud-1', claimedAt: 1, heartbeatAt: 4, expiresAt: 9, leaseId: 'l', ownerId: 'o' } },
      { ...scope, _id: 'att-2', runId: 'a2', workOrderId: 'wo-api', workOrderRevisionId: 'r-a', status: 'RUNNING', startedAt: 6, attemptPurpose: 'IMPLEMENTATION', runtimeDisposition: 'INTERRUPTED', executionRetryOfClaimId: 'c0' }],
    verificationReceipts: [], runArtifacts: [{ ...scope, _id: 'art-1', workflowRunId: 'att-1', workOrderId: 'wo-schema' }],
  };
  const mission: any = { ...scope, _id: 'mission', title: 'M', state: 'IN_PROGRESS', currentPlanId: 'plan', spentUsd: 0 };
  const ctx: any = { db: {
    get: async (id: string) => (id === 'plan' ? t.missionPlans[0] : null),
    query: (table: string) => { let desc = false; const q: any = { withIndex: () => q, order: (d: string) => { desc = d === 'desc'; return q; },
      take: async (n: number) => { const rows = [...(t[table] ?? [])]; return (desc ? rows.reverse() : rows).slice(0, n); } }; return q; } } };
  return { t, mission, read: () => projectMission(ctx, mission, null) };
}

describe('enterprise.read with real WorkOrders, dependencies, assignments and Attempts (G3, G2, G4)', () => {
  it('keeps the v1 projection and adds dependency edges resolved to WorkOrder ids', async () => {
    const r: any = await ledger().read();
    expect(r.mission).toMatchObject({ id: 'mission', state: 'IN_PROGRESS' });
    expect(r.workOrders.map((w: any) => [w.id, w.state])).toEqual([['wo-schema', 'DONE'], ['wo-api', 'IN_PROGRESS'], ['wo-ui', 'BLOCKED']]);
    const by = Object.fromEntries(r.workOrders.map((w: any) => [w.id, w]));
    expect(by['wo-schema']).toMatchObject({ blueprintId: 'bp-schema', dependsOnWorkOrderIds: [], dependsOnUnresolvedBlueprintIds: [] });
    expect(by['wo-api'].dependsOnWorkOrderIds).toEqual(['wo-schema']);
    // bp-docs has no WorkOrder yet: reported as unresolved, never invented.
    expect(by['wo-ui']).toMatchObject({ dependsOnWorkOrderIds: ['wo-api'], dependsOnUnresolvedBlueprintIds: ['bp-docs'], blockingIssue: 'waiting on API' });
    expect(r.blockers).toEqual(['waiting on API']);
    expect(r.executionAuthority).toBe('NONE');
  });
  it('exposes assignment from the WorkOrder record, null where unassigned', async () => {
    const by = Object.fromEntries(((await ledger().read()) as any).workOrders.map((w: any) => [w.id, w]));
    expect(by['wo-schema'].assignment).toEqual({ assignedAgent: 'agent-1', assignedSquad: 'squad-a', ownerMemberId: 'member-1' });
    expect(by['wo-ui'].assignment).toEqual({ assignedAgent: null, assignedSquad: null, ownerMemberId: null });
  });
  it('exposes real Attempts, recovery lineage and artifact references', async () => {
    const r: any = await ledger().read();
    expect(r.attemptsTruncated).toBe(false);
    expect(r.attempts.map((a: any) => [a.id, a.status, a.worker.workerId])).toEqual([['att-1', 'COMPLETED', 'cloud-1'], ['att-2', 'RUNNING', null]]);
    expect(r.attempts[0].artifactIds).toEqual(['art-1']);
    expect(r.attempts[1].recovery).toMatchObject({ disposition: 'INTERRUPTED', retryOfClaimId: 'c0' });
  });
  it('emits structured decisions beside the legacy needsYou/blockers fields', async () => {
    const r: any = await ledger().read();
    expect(r).toHaveProperty('needsYou');
    expect(r.decisions.map((d: any) => [d.kind, d.code, d.subject.id]).sort()).toEqual([
      ['BLOCKED_EXECUTION', 'WORK_ORDER_BLOCKED', 'wo-ui'], ['ROUTINE_EXECUTION', 'EXECUTION_IN_PROGRESS', 'wo-api']]);
    expect(r.decisions.every((d: any) => d.binding.planDigest === r.plan.digest)).toBe(true);
  });
  it('reflects state transitions on re-read and changes the observable decisions with them', async () => {
    const f = ledger();
    const before: any = await f.read();
    f.t.workOrders[2].state = 'IN_PROGRESS'; f.t.workOrders[2].blockingIssue = undefined;
    f.t.workOrders[1].state = 'DONE';
    f.mission.state = 'AWAITING_ACCEPTANCE';
    const after: any = await f.read();
    expect(after.workOrders.map((w: any) => w.state)).toEqual(['DONE', 'DONE', 'IN_PROGRESS']);
    expect(after.blockers).toEqual([]);
    expect(after.decisions.map((d: any) => d.kind)).toContain('FINAL_ACCEPTANCE');
    expect(after.decisions.some((d: any) => d.code === 'WORK_ORDER_BLOCKED')).toBe(false);
    expect(before.decisions.some((d: any) => d.code === 'WORK_ORDER_BLOCKED')).toBe(true);
    expect(after.needsYou).toBe(null);
  });
  it('fails closed when an Attempt belongs to another tenant, instead of leaking or skipping it', async () => {
    const f = ledger();
    f.t.workflowRuns[1].tenantId = 'other-tenant';
    await expect(f.read()).rejects.toThrow('ENTERPRISE_ACCESS_DENIED');
  });
});
