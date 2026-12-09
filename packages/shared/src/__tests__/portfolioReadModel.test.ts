import { describe, expect, it } from 'vitest';
import { buildPortfolio, projectBudgetCapUsd } from '../portfolioReadModel';

const projects = [
  { id: 'pA', tenantId: 't1', name: 'Alpha', slug: 'alpha', status: 'ACTIVE', budgetCapUsd: 20 },
  { id: 'pB', tenantId: 't1', name: 'Beta', slug: 'beta' },
  { id: 'pX', tenantId: 't2', name: 'Foreign', slug: 'foreign' },
];
const m = (id: string, projectId: string | undefined, state: string, budgetUsd: number | undefined, spentUsd: number, extra = {}) =>
  ({ id, projectId, tenantId: 't1', title: id, state, budgetUsd, spentUsd, ...extra });

describe('portfolio read model', () => {
  it('attributes each Mission only to its own Project and never nets across Missions or Projects', () => {
    const r = buildPortfolio({ tenantId: 't1', projects, missions: [
      m('a1', 'pA', 'IN_PROGRESS', 10, 2), m('a2', 'pA', 'IN_PROGRESS', 5, 7), m('b1', 'pB', 'IN_PROGRESS', 100, 0),
    ] });
    const [a, b] = r.projects;
    expect(a.spentUsd).toBe(9);
    expect(a.committedBudgetUsd).toBe(15);
    expect(a.missionRows.find((x) => x.missionId === 'a2')).toMatchObject({ remainingUsd: -2, flags: ['OVER_BUDGET'] });
    expect(a.missionRows.find((x) => x.missionId === 'a1')!.remainingUsd).toBe(8); // a1's headroom does not cover a2's overspend
    expect(b.spentUsd).toBe(0);
    expect(b.committedBudgetUsd).toBe(100); // a large Project B budget does not appear in Project A
    expect(r.totals.overBudgetMissions).toBe(1);
  });

  it('excludes foreign-tenant rows and Missions outside the portfolio instead of summing them', () => {
    const r = buildPortfolio({ tenantId: 't1', projects, missions: [
      m('a1', 'pA', 'IN_PROGRESS', 10, 1), { ...m('f1', 'pX', 'IN_PROGRESS', 999, 999), tenantId: 't2' },
      m('orphan', undefined, 'DRAFT', 5, 5), m('stray', 'pZ', 'DRAFT', 7, 7),
    ] });
    expect(r.projects.map((p) => p.projectId)).toEqual(['pA', 'pB']);
    expect(r.totals.spentUsd).toBe(1);
    expect(r.excluded).toEqual({ missionsWithoutProject: 1, missionsOutsidePortfolio: 1, foreignTenantProjects: 1, foreignTenantMissions: 1 });
  });

  it('flags a Project cap exceeded by committed budgets plus closed spend, per Project only', () => {
    const r = buildPortfolio({ tenantId: 't1', projects, missions: [
      m('a1', 'pA', 'DONE', 8, 8), m('a2', 'pA', 'READY', 15, 0), m('b1', 'pB', 'READY', 1000, 0),
    ] });
    expect(r.projects[0]).toMatchObject({ capHeadroomUsd: -3, flags: expect.arrayContaining(['PROJECT_CAP_EXCEEDED']) });
    expect(r.projects[1]).toMatchObject({ budgetCapUsd: null, capHeadroomUsd: null });
  });

  it('surfaces human gates, missing budgets, negative amounts and near-budget Missions', () => {
    const r = buildPortfolio({ tenantId: 't1', projects, missions: [
      m('p', 'pA', 'AWAITING_PLAN_APPROVAL', 4, 0, { requiredHumanAction: 'Approve plan' }), m('n', 'pA', 'IN_PROGRESS', undefined, 1),
      m('neg', 'pA', 'IN_PROGRESS', 4, -1), m('near', 'pA', 'IN_PROGRESS', 10, 9.5), m('blk', 'pA', 'BLOCKED', 1, 0, { blockingReason: 'waiting on owner' }),
    ] });
    const rows = Object.fromEntries(r.projects[0].missionRows.map((x) => [x.missionId, x.flags]));
    expect(rows.n).toEqual(['NO_BUDGET_SET']); expect(rows.neg).toEqual(['NEGATIVE_AMOUNT']); expect(rows.near).toEqual(['NEARING_BUDGET']);
    expect(r.projects[0].needsHuman).toEqual([
      { missionId: 'p', title: 'p', state: 'AWAITING_PLAN_APPROVAL', action: 'Approve plan' },
      { missionId: 'blk', title: 'blk', state: 'BLOCKED', action: 'waiting on owner' }]);
    expect(r.totals.needsHuman).toBe(2);
  });

  it('reports observed provider cost per Project without netting it against Mission spend', () => {
    const r = buildPortfolio({ tenantId: 't1', projects, missions: [m('a1', 'pA', 'IN_PROGRESS', 10, 1)], costCentsByProject: { pA: 250, pB: 5, pX: 99999 } });
    expect(r.projects[0]).toMatchObject({ spentUsd: 1, observedCostUsd: 2.5 });
    expect(r.totals.observedCostUsd).toBe(2.55); // pX is a foreign tenant and absent
  });

  it('reads an optional per-Project cap only from a finite non-negative number', () => {
    expect(projectBudgetCapUsd({ policyDefaults: { budgetDefaults: { projectBudgetCapUsd: 25 } } })).toBe(25);
    for (const bad of [-1, NaN, '25', null, undefined]) expect(projectBudgetCapUsd({ policyDefaults: { budgetDefaults: { projectBudgetCapUsd: bad } } })).toBeUndefined();
    expect(projectBudgetCapUsd({})).toBeUndefined();
  });

  it('is deterministic and does not mutate its input', () => {
    const input = { tenantId: 't1', projects, missions: [m('a1', 'pA', 'IN_PROGRESS', 10, 1)] };
    const copy = JSON.parse(JSON.stringify(input));
    expect(buildPortfolio(input)).toEqual(buildPortfolio(input));
    expect(input).toEqual(copy);
  });
});
