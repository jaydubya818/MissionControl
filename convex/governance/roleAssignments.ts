import { mutation, query } from "../lib/missionScopedFunctions";
import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { v } from "convex/values";
import {
  COMPANY_PERMISSIONS,
  isCompanyAdminRole,
  requireCompanyAccess,
  requireCompanyPermission,
} from "../lib/companyAccess";

async function validateScope(
  ctx: MutationCtx,
  tenantId: string,
  scope: { type: "tenant" | "project" | "environment"; id: string } | undefined
) {
  if (!scope) return;
  if (scope.type === "tenant") {
    if (scope.id !== tenantId) throw new Error("Tenant role scope must match the operator company.");
    return;
  }
  if (scope.type === "project") {
    const projectId = ctx.db.normalizeId("projects", scope.id);
    const project = projectId ? await ctx.db.get(projectId) : null;
    if (!project || project.tenantId !== tenantId) {
      throw new Error("Project role scope must belong to the operator company.");
    }
    return;
  }
  const environmentId = ctx.db.normalizeId("environments", scope.id);
  const environment = environmentId ? await ctx.db.get(environmentId) : null;
  if (!environment || environment.tenantId !== tenantId) {
    throw new Error("Environment role scope must belong to the operator company.");
  }
}

export const assignRole = mutation({
  args: {
    operatorId: v.id("operators"),
    roleId: v.id("roles"),
    scope: v.optional(
      v.object({
        type: v.union(v.literal("tenant"), v.literal("project"), v.literal("environment")),
        id: v.string(),
      })
    ),
    metadata: v.optional(v.any()),
  },
  handler: async (ctx, args) => {
    const [operator, role] = await Promise.all([
      ctx.db.get(args.operatorId),
      ctx.db.get(args.roleId),
    ]);
    if (!operator || !role || operator.tenantId !== role.tenantId) {
      throw new Error("Operator and role must belong to the same company.");
    }
    await validateScope(ctx, operator.tenantId, args.scope);
    const actor = await requireCompanyPermission(
      ctx,
      operator.tenantId,
      COMPANY_PERMISSIONS.MANAGE_MEMBERS
    );
    const existing = await ctx.db
      .query("roleAssignments")
      .withIndex("by_operator_role", (q) => q.eq("operatorId", args.operatorId).eq("roleId", args.roleId))
      .first();
    if (existing) return existing;

    const id = await ctx.db.insert("roleAssignments", {
      operatorId: args.operatorId,
      roleId: args.roleId,
      scope: args.scope,
      assignedBy: actor.operatorId,
      metadata: args.metadata,
      assignedAt: Date.now(),
    });

    await ctx.db.insert("activities", {
      tenantId: operator.tenantId,
      actorType: "HUMAN",
      actorId: actor.operatorId ?? "demo:company-administrator",
      action: "COMPANY_ROLE_ASSIGNED",
      description: `Role "${role.name}" assigned to "${operator.name}"`,
      targetType: "OPERATOR",
      targetId: operator._id,
      afterState: { roleId: role._id, scope: args.scope },
    });

    return await ctx.db.get(id);
  },
});

/**
 * Narrow one exact recorded tenant-wide assignment to one workspace of the same company, in place:
 * the same row and role with a smaller scope, so no new grant. Company-admin action (MANAGE_MEMBERS),
 * audited before/after. Company owner/admin roles are never narrowed. Repeating it for the same workspace is a readback.
 */
export async function narrowAssignmentToProject(
  ctx: MutationCtx,
  args: { assignmentId: Id<"roleAssignments">; projectId: Id<"projects"> }
) {
  const assignment = await ctx.db.get(args.assignmentId);
  const operator = assignment ? await ctx.db.get(assignment.operatorId) : null;
  if (!assignment || !operator) throw new Error("Role assignment is unavailable.");
  const actor = await requireCompanyPermission(ctx, operator.tenantId, COMPANY_PERMISSIONS.MANAGE_MEMBERS);
  const [role, project] = await Promise.all([ctx.db.get(assignment.roleId), ctx.db.get(args.projectId)]);
  if (!role || role.tenantId !== operator.tenantId) throw new Error("Operator and role must belong to the same company.");
  if (!project || project.tenantId !== operator.tenantId) throw new Error("Project role scope must belong to the operator company.");
  if (assignment.scope?.type === "project" && assignment.scope.id === project._id) return assignment;
  if (assignment.scope?.type !== "tenant" || assignment.scope.id !== operator.tenantId) {
    throw new Error("Only an exact tenant-scoped assignment can be narrowed.");
  }
  if (isCompanyAdminRole(role)) throw new Error("Company owner and administrator roles cannot be narrowed.");
  const beforeState = { assignmentId: assignment._id, roleId: role._id, scope: assignment.scope };
  const scope = { type: "project" as const, id: project._id };
  await ctx.db.patch(assignment._id, { scope });
  await ctx.db.insert("activities", {
    tenantId: operator.tenantId,
    projectId: project._id,
    actorType: "HUMAN",
    actorId: actor.operatorId ?? "demo:company-administrator",
    action: "COMPANY_ROLE_SCOPE_NARROWED",
    description: `Role "${role.name}" for "${operator.name}" narrowed to workspace "${project.name}"`,
    targetType: "OPERATOR",
    targetId: operator._id,
    beforeState,
    afterState: { assignmentId: assignment._id, roleId: role._id, scope },
  });
  return await ctx.db.get(assignment._id);
}

export const narrowToProject = mutation({
  args: { assignmentId: v.id("roleAssignments"), projectId: v.id("projects") },
  handler: (ctx, args) => narrowAssignmentToProject(ctx, args),
});

export const listAssignments = query({
  args: {
    tenantId: v.id("tenants"),
    operatorId: v.optional(v.id("operators")),
    roleId: v.optional(v.id("roles")),
  },
  handler: async (ctx, args) => {
    await requireCompanyAccess(ctx, args.tenantId);
    const operatorId = args.operatorId;
    const roleId = args.roleId;
    if (operatorId) {
      const operator = await ctx.db.get(operatorId);
      if (!operator || operator.tenantId !== args.tenantId) return [];
      return await ctx.db
        .query("roleAssignments")
        .withIndex("by_operator", (q) => q.eq("operatorId", operatorId))
        .collect();
    }
    if (roleId) {
      const role = await ctx.db.get(roleId);
      if (!role || role.tenantId !== args.tenantId) return [];
      return await ctx.db
        .query("roleAssignments")
        .withIndex("by_role", (q) => q.eq("roleId", roleId))
        .collect();
    }

    const operators = await ctx.db
      .query("operators")
      .withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId))
      .collect();
    const assignments = await Promise.all(
      operators.map((operator) =>
        ctx.db
          .query("roleAssignments")
          .withIndex("by_operator", (q) => q.eq("operatorId", operator._id))
          .collect()
      )
    );
    return assignments.flat();
  },
});
