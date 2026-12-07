import { internalMutation } from "../_generated/server";
import { v } from "convex/values";

/**
 * Deployment-admin binding of ONE Mission to ONE operator, for Missions whose legacy owner cannot be resolved by
 * `bindMissionPrincipals`. The caller names both identities; nothing is inferred. Dry-run by default.
 * Refuses unless the operator is active in the Mission's tenant and the Mission has no owner yet.
 */
export async function bindMissionOwnerHandler(
  ctx: any,
  { missionId, operatorId, reason, apply = false }: { missionId: any; operatorId: any; reason: string; apply?: boolean },
) {
  if (reason.trim().length < 10) throw new Error("A reason of at least 10 characters is required");
  const mission = await ctx.db.get(missionId);
  if (!mission) throw new Error("Mission not found");
  if (!mission.tenantId || !mission.projectId) throw new Error("Mission has no tenant/project binding");
  if (mission.ownerOperatorId) throw new Error("Mission already has an owner operator");
  const operator = await ctx.db.get(operatorId);
  if (!operator?.active || operator.tenantId !== mission.tenantId) throw new Error("Operator must be active in the Mission's tenant");
  const project = await ctx.db.get(mission.projectId);
  if (project?.tenantId !== mission.tenantId) throw new Error("Mission project does not belong to the Mission's tenant");
  if (apply) {
    await ctx.db.patch(mission._id, { ownerOperatorId: operator._id });
    await ctx.db.insert("activities", {
      actorType: "SYSTEM", action: "MISSION_OWNER_BOUND",
      description: `Bound Mission ${mission._id} to operator ${operator._id}`,
      metadata: { missionId: mission._id, operatorId: operator._id, reason, previousOwnerLabel: mission.owner ?? null },
    });
  }
  return { apply, missionId: mission._id, operatorId: operator._id };
}

export const run = internalMutation({
  args: { missionId: v.id("missions"), operatorId: v.id("operators"), reason: v.string(), apply: v.optional(v.boolean()) },
  handler: bindMissionOwnerHandler,
});
