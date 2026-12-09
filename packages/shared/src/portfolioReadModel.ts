/**
 * Cross-project portfolio read model (roadmap Phase 7). Pure and side-effect free.
 *
 * Budget isolation rules (each is enforced by a test):
 *  - A Mission's budget and spend count toward exactly one Project: the Project its own `projectId` names.
 *    Missions with no Project, or a Project outside the requested set, are reported as `excluded`, never summed.
 *  - Rows from another tenant are never summed into this tenant's portfolio.
 *  - Nothing is netted across Missions or Projects: one Mission's underspend cannot cover another's overspend.
 *  - Reads only. It grants no budget, moves no budget and has no authority to dispatch.
 */

export const TERMINAL_MISSION_STATES = ["DONE", "CANCELED", "SUPERSEDED"] as const;
export const HUMAN_GATE_STATES = ["AWAITING_PLAN_APPROVAL", "AWAITING_VALIDATION", "AWAITING_ACCEPTANCE", "BLOCKED"] as const;

export interface PortfolioProjectInput { id: string; tenantId?: string; name: string; slug: string; status?: string; budgetCapUsd?: number }
export interface PortfolioMissionInput {
  id: string; projectId?: string; tenantId?: string; title: string; state: string;
  budgetUsd?: number; spentUsd: number; requiredHumanAction?: string; blockingReason?: string;
}

export type BudgetFlag = "OVER_BUDGET" | "NO_BUDGET_SET" | "NEGATIVE_AMOUNT" | "NEARING_BUDGET";

export interface PortfolioMissionRow {
  missionId: string; title: string; state: string; budgetUsd: number | null; spentUsd: number; remainingUsd: number | null; flags: BudgetFlag[];
}
export interface PortfolioProjectRow {
  projectId: string; name: string; slug: string; status: string | null;
  missions: { total: number; active: number; byState: Record<string, number> };
  /** Sum of budgets of non-terminal Missions that have one. Committed, not yet spent. */
  committedBudgetUsd: number;
  /** Sum of spend over all of this Project's Missions. */
  spentUsd: number;
  /** Observed provider cost recorded for this Project (costEvents), reported separately; not netted with Mission spend. */
  observedCostUsd: number;
  budgetCapUsd: number | null;
  /** budgetCapUsd - committed - terminal spend; null without a cap. Negative means the Project cap is exceeded. */
  capHeadroomUsd: number | null;
  flags: Array<BudgetFlag | "PROJECT_CAP_EXCEEDED">;
  needsHuman: Array<{ missionId: string; title: string; state: string; action: string }>;
  missionRows: PortfolioMissionRow[];
}
export interface PortfolioReport {
  schema: "portfolio-read-model/v1";
  tenantId: string | null;
  projects: PortfolioProjectRow[];
  totals: { projects: number; activeMissions: number; committedBudgetUsd: number; spentUsd: number; observedCostUsd: number; needsHuman: number; overBudgetMissions: number };
  excluded: { missionsWithoutProject: number; missionsOutsidePortfolio: number; foreignTenantProjects: number; foreignTenantMissions: number };
}

const money = (value: number) => Math.round(value * 1e6) / 1e6;
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const NEAR = 0.9;

export function buildPortfolio(input: {
  tenantId?: string | null;
  projects: PortfolioProjectInput[];
  missions: PortfolioMissionInput[];
  /** Observed provider cost in integer cents per project id. */
  costCentsByProject?: Record<string, number>;
}): PortfolioReport {
  const tenantId = input.tenantId ?? null;
  const inTenant = (owner?: string) => tenantId === null || owner === undefined || owner === tenantId;
  const projects = input.projects.filter((p) => inTenant(p.tenantId));
  const foreignTenantProjects = input.projects.length - projects.length;
  const projectIds = new Set(projects.map((p) => p.id));

  const excluded = { missionsWithoutProject: 0, missionsOutsidePortfolio: 0, foreignTenantProjects, foreignTenantMissions: 0 };
  const byProject = new Map<string, PortfolioMissionInput[]>();
  for (const mission of input.missions) {
    if (!inTenant(mission.tenantId)) { excluded.foreignTenantMissions++; continue; }
    if (!mission.projectId) { excluded.missionsWithoutProject++; continue; }
    if (!projectIds.has(mission.projectId)) { excluded.missionsOutsidePortfolio++; continue; }
    const list = byProject.get(mission.projectId) ?? [];
    list.push(mission); byProject.set(mission.projectId, list);
  }

  const rows = projects.map((project): PortfolioProjectRow => {
    const missions = byProject.get(project.id) ?? [];
    const byState: Record<string, number> = {};
    let committed = 0; let spent = 0; let terminalSpend = 0; let active = 0;
    const missionRows: PortfolioMissionRow[] = [];
    const needsHuman: PortfolioProjectRow["needsHuman"] = [];
    for (const m of missions) {
      byState[m.state] = (byState[m.state] ?? 0) + 1;
      const terminal = (TERMINAL_MISSION_STATES as readonly string[]).includes(m.state);
      const budget = finite(m.budgetUsd) ? m.budgetUsd : null;
      const flags: BudgetFlag[] = [];
      if (!finite(m.spentUsd) || m.spentUsd < 0 || (budget !== null && budget < 0)) flags.push("NEGATIVE_AMOUNT");
      const spend = finite(m.spentUsd) && m.spentUsd > 0 ? m.spentUsd : 0;
      if (budget === null) flags.push("NO_BUDGET_SET");
      else if (spend > budget) flags.push("OVER_BUDGET");
      else if (budget > 0 && spend / budget >= NEAR) flags.push("NEARING_BUDGET");
      spent += spend;
      if (terminal) terminalSpend += spend; else { active++; if (budget !== null && budget > 0) committed += budget; }
      if ((HUMAN_GATE_STATES as readonly string[]).includes(m.state)) {
        needsHuman.push({ missionId: m.id, title: m.title, state: m.state, action: m.requiredHumanAction ?? m.blockingReason ?? "Human decision required" });
      }
      missionRows.push({ missionId: m.id, title: m.title, state: m.state, budgetUsd: budget, spentUsd: money(spend),
        remainingUsd: budget === null ? null : money(budget - spend), flags });
    }
    const cap = finite(project.budgetCapUsd) ? project.budgetCapUsd : null;
    const headroom = cap === null ? null : money(cap - committed - terminalSpend);
    const flags: PortfolioProjectRow["flags"] = [];
    if (headroom !== null && headroom < 0) flags.push("PROJECT_CAP_EXCEEDED");
    if (missionRows.some((r) => r.flags.includes("OVER_BUDGET"))) flags.push("OVER_BUDGET");
    return {
      projectId: project.id, name: project.name, slug: project.slug, status: project.status ?? null,
      missions: { total: missions.length, active, byState }, committedBudgetUsd: money(committed), spentUsd: money(spent),
      observedCostUsd: money((input.costCentsByProject?.[project.id] ?? 0) / 100), budgetCapUsd: cap, capHeadroomUsd: headroom, flags, needsHuman, missionRows,
    };
  });

  return {
    schema: "portfolio-read-model/v1", tenantId, projects: rows, excluded,
    totals: {
      projects: rows.length,
      activeMissions: rows.reduce((n, r) => n + r.missions.active, 0),
      committedBudgetUsd: money(rows.reduce((n, r) => n + r.committedBudgetUsd, 0)),
      spentUsd: money(rows.reduce((n, r) => n + r.spentUsd, 0)),
      observedCostUsd: money(rows.reduce((n, r) => n + r.observedCostUsd, 0)),
      needsHuman: rows.reduce((n, r) => n + r.needsHuman.length, 0),
      overBudgetMissions: rows.reduce((n, r) => n + r.missionRows.filter((m) => m.flags.includes("OVER_BUDGET")).length, 0),
    },
  };
}

/**
 * Optional per-Project cap convention inside the existing free-form `policyDefaults.budgetDefaults`
 * (no schema change): `{ projectBudgetCapUsd: number }`. Anything else yields no cap.
 */
export function projectBudgetCapUsd(project: { policyDefaults?: { budgetDefaults?: unknown } | null }): number | undefined {
  const defaults = project.policyDefaults?.budgetDefaults as { projectBudgetCapUsd?: unknown } | undefined;
  const cap = defaults?.projectBudgetCapUsd;
  return finite(cap) && cap >= 0 ? cap : undefined;
}
