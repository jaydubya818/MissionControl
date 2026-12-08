/**
 * Cross-project portfolio read model (roadmap Phase 7). Read-only; additive; no schema change.
 * Pure aggregation and budget-isolation rules live in packages/shared/src/portfolioReadModel.ts (unit tested).
 * Authorization: company membership for the tenant, then per-Project workspace access; inaccessible Projects are
 * omitted (never counted), mirroring projects:getRepositoryPortfolioSummary.
 */
import { v } from "convex/values";
import { query } from "./lib/missionScopedFunctions";
import { requireCompanyAccess, requireWorkspaceAccess } from "./lib/companyAccess";
import { buildPortfolio, projectBudgetCapUsd } from "../packages/shared/src/portfolioReadModel";

const MAX_COST_EVENTS_PER_PROJECT = 5_000;

export const summary = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    await requireCompanyAccess(ctx, args.tenantId);
    const allProjects = await ctx.db.query("projects").withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId)).collect();
    const projects = [];
    for (const project of allProjects) {
      try {
        await requireWorkspaceAccess(ctx, args.tenantId, project._id);
        projects.push(project);
      } catch {
        // Omit inaccessible workspaces and everything attributed to them.
      }
    }
    const missions = [];
    const costCentsByProject: Record<string, number> = {};
    let costTruncated = false;
    for (const project of projects) {
      const rows = await ctx.db.query("missions").withIndex("by_project", (q) => q.eq("projectId", project._id)).collect();
      for (const m of rows) {
        missions.push({ id: String(m._id), projectId: m.projectId ? String(m.projectId) : undefined, tenantId: m.tenantId ? String(m.tenantId) : undefined,
          title: m.title, state: m.state, budgetUsd: m.budgetUsd, spentUsd: m.spentUsd,
          requiredHumanAction: m.requiredHumanAction, blockingReason: m.blockingReason });
      }
      const costs = await ctx.db.query("costEvents").withIndex("by_project", (q) => q.eq("projectId", project._id)).take(MAX_COST_EVENTS_PER_PROJECT + 1);
      if (costs.length > MAX_COST_EVENTS_PER_PROJECT) costTruncated = true;
      costCentsByProject[String(project._id)] = costs.slice(0, MAX_COST_EVENTS_PER_PROJECT).reduce((n, c) => n + c.costCents, 0);
    }
    const report = buildPortfolio({
      tenantId: String(args.tenantId),
      projects: projects.map((p) => ({ id: String(p._id), tenantId: p.tenantId ? String(p.tenantId) : undefined, name: p.name, slug: p.slug,
        status: p.status, budgetCapUsd: projectBudgetCapUsd(p) })),
      missions, costCentsByProject,
    });
    return { ...report, observedCostTruncated: costTruncated };
  },
});
