import { describe, it, expect } from 'vitest';
import { missionScopedContext } from '../lib/missionScopedFunctions';

/**
 * Authorization cost must follow the authoritative relationships of a row, not the size of its Mission's execution
 * history. The shapes below mirror the qualification Mission whose WorkOrders became unreadable once its corrective
 * history (revision chains, verification receipts, evidence) pushed the provenance closure past the traversal bound.
 */
function fixture() {
  const rows = new Map<string, { table: string; row: any }>(); let next = 1; let reads = 0;
  const add = (table: string, row: any = {}) => { const id = String(next++).padStart(32, '0'); rows.set(id, { table, row: { ...row, _id: id } }); return id; };
  const tenant = add('tenants', { active: true }), project = add('projects', { tenantId: tenant });
  const owner = add('operators', { active: true, tenantId: tenant, authId: 'owner' }), peer = add('operators', { active: true, tenantId: tenant, authId: 'peer' });
  const scope = { tenantId: tenant, projectId: project };
  const mission = add('missions', { ...scope, ownerOperatorId: owner });
  const historical = add('missions', { ...scope, ownerOperatorId: owner });
  const foreign = add('missions', { ...scope, ownerOperatorId: peer });
  const db = {
    normalizeId(table: string, id: string) { return rows.get(id)?.table === table ? id : null; },
    async get(id: string) { reads++; return rows.get(id)?.row ?? null; },
    async patch(id: string, patch: any) { const entry = rows.get(id)!; entry.row = { ...entry.row, ...patch }; },
    query(table: string) {
      const filters: [string, any][] = [];
      const query = { withIndex(_n: string, fn: any) { const q = { eq(k: string, v: any) { filters.push([k, v]); return q; } }; fn(q); return query; },
        async collect() { return [...rows.values()].filter(e => e.table === table && filters.every(([k, v]) => e.row[k] === v)).map(e => e.row); },
        async take(n: number) { return (await query.collect()).slice(0, n); } };
      return query;
    },
  };
  const ctx: any = { db, auth: { getUserIdentity: async () => ({ subject: 'owner' }) } };
  /** A Mission's corrective history: `iterations` WorkOrders, each with a revision chain whose revisions list impacted receipts that cite evidence. */
  function history(missionId: string, iterations: number, receiptsPerRevision: number, evidencePerReceipt = 2) {
    const workOrders: string[] = []; const receipts: string[] = [];
    for (let i = 0; i < iterations; i++) {
      const wo = add('workOrders', { ...scope, missionId });
      let previous: string | undefined;
      for (let r = 0; r < 3; r++) {
        const impacted = Array.from({ length: receiptsPerRevision }, () => {
          const evidence = Array.from({ length: evidencePerReceipt }, () => add('evidenceEnvelopes', { ...scope, missionId }));
          const receipt = add('verificationReceipts', { ...scope, missionId, evidenceEnvelopeIds: evidence }); receipts.push(receipt); return receipt;
        });
        previous = add('workOrderRevisions', { ...scope, workOrderId: wo, previousRevisionId: previous, impactedVerificationReceiptIds: impacted });
      }
      rows.get(wo)!.row.currentRevisionId = previous; workOrders.push(wo);
    }
    return { workOrders, receipts };
  }
  /** The current Mission's validator WorkOrder: plan releases the historical WorkOrders, text names the historical Mission. */
  function validatorShape(iterations: number, receiptsPerRevision: number) {
    const old = history(historical, iterations, receiptsPerRevision);
    const plan = add('missionPlans', { ...scope, missionId: mission, releasedWorkOrderIds: old.workOrders });
    const revision = add('workOrderRevisions', { ...scope, workOrderId: undefined });
    const wo = add('workOrders', { ...scope, missionId: mission, missionPlanId: plan, currentRevisionId: revision, context: `Corrective follow-up to Mission ${historical}` });
    rows.get(revision)!.row.workOrderId = wo;
    return { wo, plan, revision, old };
  }
  return { rows, add, db, ctx, history, validatorShape, mission, historical, foreign, owner, peer, scope, tenant, project,
    scoped: () => missionScopedContext(ctx), reads: () => reads, resetReads: () => { reads = 0; } };
}

describe('authorization follows authoritative relationships, not execution history', () => {
  it('reads the qualification validator WorkOrder whose corrective history exceeds the traversal bound', async () => {
    const f = fixture(); const { wo, plan } = f.validatorShape(5, 8); // >256 historical rows
    expect([...f.rows.values()].length).toBeGreaterThan(256);
    const ctx = f.scoped();
    expect(await ctx.db.get(wo as any)).not.toBeNull();
    expect(await ctx.db.get(plan as any)).not.toBeNull();
  });

  it('keeps the rows read per authorization constant as history grows', async () => {
    const counts: number[] = [];
    for (const [iterations, receipts] of [[2, 2], [5, 8], [12, 20]] as const) {
      const f = fixture(); const { wo } = f.validatorShape(iterations, receipts); f.resetReads();
      expect(await f.scoped().db.get(wo as any)).not.toBeNull(); counts.push(f.reads());
    }
    expect(counts[2]).toBeLessThanOrEqual(counts[0] * 3);
    expect(counts[2]).toBeLessThan(80);
  });

  it('accepts very large legitimate Mission histories (receipts and evidence)', async () => {
    const f = fixture(); const { workOrders, receipts } = f.history(f.mission, 3, 150, 3);
    expect(receipts.length).toBeGreaterThan(1000);
    const ctx = f.scoped();
    for (const wo of workOrders) expect(await ctx.db.get(wo as any)).not.toBeNull();
  });

  it('lets the Mission owner write a WorkOrder that has a large history', async () => {
    const f = fixture(); const { wo } = f.validatorShape(5, 8); const ctx = f.scoped();
    await ctx.db.patch(wo as any, { title: 'updated' } as any);
    expect(f.rows.get(wo)!.row.title).toBe('updated');
  });

  it('still reads a historical receipt directly through its own closure', async () => {
    const f = fixture(); const { old } = f.validatorShape(2, 3);
    expect(await f.scoped().db.get(old.receipts[0] as any)).not.toBeNull();
  });
});

describe('explicit parents and Mission boundaries are preserved', () => {
  it('denies a WorkOrder that explicitly belongs to a Mission the caller cannot access', async () => {
    const f = fixture(); const wo = f.add('workOrders', { ...f.scope, missionId: f.foreign });
    expect(await f.scoped().db.get(wo as any)).toBeNull();
  });

  it('denies a typed reference to a foreign Mission WorkOrder even when it is the only parent', async () => {
    const f = fixture(); const foreignWo = f.add('workOrders', { ...f.scope, missionId: f.foreign });
    const revision = f.add('workOrderRevisions', { ...f.scope, workOrderId: foreignWo });
    expect(await f.scoped().db.get(revision as any)).toBeNull();
  });

  it('denies a WorkOrder whose plan belongs to a foreign Mission', async () => {
    const f = fixture(); const plan = f.add('missionPlans', { ...f.scope, missionId: f.foreign });
    const wo = f.add('workOrders', { ...f.scope, missionId: f.mission, missionPlanId: plan });
    expect(await f.scoped().db.get(wo as any)).toBeNull();
  });

  it('does not re-walk provenance inside an accessible Mission, but still denies reading that provenance directly', async () => {
    const f = fixture(); const foreignEvidence = f.add('evidenceEnvelopes', { ...f.scope, missionId: f.foreign });
    const receipt = f.add('verificationReceipts', { ...f.scope, missionId: f.mission, evidenceEnvelopeIds: [foreignEvidence] });
    const revision = f.add('workOrderRevisions', { ...f.scope, impactedVerificationReceiptIds: [receipt] });
    const wo = f.add('workOrders', { ...f.scope, missionId: f.mission, currentRevisionId: revision });
    const ctx = f.scoped();
    expect(await ctx.db.get(wo as any)).not.toBeNull();
    expect(await ctx.db.get(receipt as any)).toBeNull();
  });

  it('keeps descriptive text that names an inaccessible Mission fail-closed, and ignores text naming accessible ones', async () => {
    const f = fixture();
    const mentionsForeign = f.add('workOrders', { ...f.scope, missionId: f.mission, context: `see Mission ${f.foreign}` });
    const mentionsHistorical = f.add('workOrders', { ...f.scope, missionId: f.mission, context: `follow-up to ${f.historical}` });
    const ctx = f.scoped();
    expect(await ctx.db.get(mentionsHistorical as any)).not.toBeNull();
    expect(await ctx.db.get(mentionsForeign as any)).toBeNull();
  });
});

describe('tenant, ownership and cycle boundaries', () => {
  it('denies a leaf whose tenant differs from its referrer', async () => {
    const f = fixture(); const otherTenant = f.add('tenants', { active: true });
    const receipt = f.add('verificationReceipts', { tenantId: otherTenant, projectId: f.project, missionId: f.mission });
    const revision = f.add('workOrderRevisions', { ...f.scope, impactedVerificationReceiptIds: [receipt] });
    expect(await f.scoped().db.get(revision as any)).toBeNull();
  });

  it('denies a leaf whose Mission belongs to another tenant', async () => {
    const f = fixture(); const otherTenant = f.add('tenants', { active: true }), otherProject = f.add('projects', { tenantId: otherTenant });
    const otherOwner = f.add('operators', { active: true, tenantId: otherTenant, authId: 'owner' });
    const mission = f.add('missions', { tenantId: otherTenant, projectId: otherProject, ownerOperatorId: otherOwner });
    const wo = f.add('workOrders', { ...f.scope, missionId: mission });
    expect(await f.scoped().db.get(wo as any)).toBeNull();
  });

  it('denies work in a Mission without an owner operator, or owned by someone else', async () => {
    const f = fixture(); const unowned = f.add('missions', { ...f.scope });
    expect(await f.scoped().db.get(f.add('workOrders', { ...f.scope, missionId: unowned }) as any)).toBeNull();
    expect(await f.scoped().db.get(f.add('workOrders', { ...f.scope, missionId: f.foreign }) as any)).toBeNull();
  });

  it('denies work whose ownership changes to someone else, even with a warm history', async () => {
    const f = fixture(); const { wo } = f.validatorShape(2, 3); const ctx = f.scoped();
    expect(await ctx.db.get(wo as any)).not.toBeNull();
    f.rows.get(f.mission)!.row.ownerOperatorId = f.peer;
    expect(await f.scoped().db.get(wo as any)).toBeNull();
  });

  it('terminates on circular references between Mission-bound rows', async () => {
    const f = fixture(); const a = f.add('workOrders', { ...f.scope, missionId: f.mission }), plan = f.add('missionPlans', { ...f.scope, missionId: f.mission, releasedWorkOrderIds: [a] });
    f.rows.get(a)!.row.missionPlanId = plan;
    expect(await f.scoped().db.get(a as any)).not.toBeNull();
  });

  it('terminates on a revision chain that loops back on itself', async () => {
    const f = fixture(); const wo = f.add('workOrders', { ...f.scope, missionId: f.mission });
    const r1 = f.add('workOrderRevisions', { ...f.scope, workOrderId: wo }), r2 = f.add('workOrderRevisions', { ...f.scope, workOrderId: wo, previousRevisionId: r1 });
    f.rows.get(r1)!.row.previousRevisionId = r2;
    expect(await f.scoped().db.get(r2 as any)).not.toBeNull();
  });

  it('still bounds traversal across rows that carry no Mission', async () => {
    const f = fixture(); let parent = f.mission;
    for (let i = 0; i < 300; i++) parent = f.add('workOrderRevisions', { ...f.scope, previousRevisionId: i === 0 ? undefined : parent, workOrderId: i === 0 ? f.add('workOrders', { ...f.scope, missionId: f.mission }) : undefined });
    expect(await f.scoped().db.get(parent as any)).toBeNull();
  });
});
