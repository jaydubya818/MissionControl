import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { buildExecutionRoutingPreview } from "./executionRouting";
import {
  deterministicRouteCandidate,
  routeAdmissionFindings,
  routeCandidatesFromResult,
  type CompiledBlueprintContract,
} from "./missionPlanAdmission";
import type { MissionPlanValidationError } from "./missionPlan";
import { deterministicFactoryVersionIssues } from "./factoryWorkflowContract";

/**
 * Database-backed half of the pre-presentation gate: asks the real execution-routing eligibility rules
 * (workflow match, approved model route, risk boundary, cost estimate, production certification) whether
 * each blueprint could be admitted by some active Factory Version of the right purpose. The WorkOrder is
 * virtual (not yet released), so no run or approval history is read.
 *
 * Skipped when the Mission has no bound repository: routing has nothing to evaluate against.
 */
export async function evaluateMissionPlanRouteAdmission(
  ctx: QueryCtx | MutationCtx,
  input: {
    mission: Doc<"missions">;
    compiled: CompiledBlueprintContract[];
    cutoffAt?: number;
  },
): Promise<{ errors: MissionPlanValidationError[]; notes: string[] }> {
  const { mission } = input;
  if (!mission.repositoryId || input.compiled.length === 0) return { errors: [], notes: [] };
  const errors: MissionPlanValidationError[] = [];
  const notes: string[] = [];
  const workflowCache = new Map<string, Doc<"workflows"> | null>();
  const previewCache = new Map<string, Awaited<ReturnType<typeof buildExecutionRoutingPreview>>>();
  const purposeCache = new Map<string, string | undefined>();
  let deterministicVersions: Doc<"factoryDefinitionVersions">[] | undefined;

  for (const { blueprint, contract, classifiedRisk } of input.compiled) {
    const workflowId = blueprint.workflowId!;
    if (!workflowCache.has(workflowId)) {
      workflowCache.set(workflowId, await ctx.db.query("workflows").withIndex("by_workflow_id", (q) => q.eq("workflowId", workflowId)).first());
    }
    const workflow = workflowCache.get(workflowId);
    if (!workflow) continue; // reported by the submit-time workflow check
    const implementationMaxCost = blueprint.implementationPolicy
      ? blueprint.implementationPolicy.maxCostUsd ?? blueprint.estimatedCostUsd
      : undefined;
    const cacheKey = JSON.stringify([workflowId, classifiedRisk, blueprint.estimatedCostUsd, implementationMaxCost, blueprint.role]);
    if (!previewCache.has(cacheKey)) {
      const virtualWorkOrder = {
        _id: `virtual:${mission._id}:${blueprint.id}`,
        projectId: mission.projectId,
        tenantId: mission.tenantId,
        repositoryId: mission.repositoryId,
        missionId: mission._id,
        kind: "SOFTWARE_CHANGE",
        riskLevel: classifiedRisk,
        negativeConstraints: "negativeConstraints" in contract ? contract.negativeConstraints : undefined,
        currentRevisionNumber: 1,
        metadata: {
          estimatedCostUsd: blueprint.estimatedCostUsd,
          implementationPolicy: blueprint.implementationPolicy
            ? { ...blueprint.implementationPolicy, maxCostUsd: implementationMaxCost }
            : undefined,
        },
      } as unknown as Doc<"workOrders">;
      previewCache.set(cacheKey, await buildExecutionRoutingPreview(ctx, {
        workOrder: virtualWorkOrder,
        workflow,
        cutoffAt: input.cutoffAt,
        admissionOnly: true,
      }));
    }
    const preview = previewCache.get(cacheKey);
    if (!preview) continue;

    // Validators run on a VERIFICATION Factory; implementation work must not be admitted by one.
    const wantsVerification = blueprint.role === "VALIDATOR";
    const eligibleVersionIds = new Set<string>();
    for (const candidate of preview.result.candidates) {
      const versionId = candidate.tuple.factoryDefinitionVersionId;
      if (!purposeCache.has(versionId)) {
        const version = await ctx.db.get(versionId as Doc<"factoryDefinitionVersions">["_id"]);
        purposeCache.set(versionId, version?.purpose);
      }
      if ((purposeCache.get(versionId) === "VERIFICATION") === wantsVerification) eligibleVersionIds.add(versionId);
    }
    // Deterministic (isolated-container) versions are skipped by the inference routing preview and are bound
    // exactly at dispatch, so they must be admitted here by the same plan-attributable facts, not dropped.
    if (!deterministicVersions) {
      const definitions = await ctx.db.query("factoryDefinitions")
        .withIndex("by_repository", (q) => q.eq("repositoryId", mission.repositoryId!))
        .collect();
      const loaded = await Promise.all(definitions
        .filter((definition) => definition.status === "ACTIVE" && definition.activeVersionId)
        .map((definition) => ctx.db.get(definition.activeVersionId!)));
      deterministicVersions = loaded.filter((version): version is Doc<"factoryDefinitionVersions"> =>
        Boolean(version) && version!.executionBackend === "isolated-container");
    }
    const deterministicCandidates = deterministicVersions
      .filter((version) => (version.purpose === "VERIFICATION") === wantsVerification)
      .filter((version) => version.workflowId !== workflow._id || deterministicFactoryVersionIssues(version, workflow).length === 0)
      .map((version) => deterministicRouteCandidate({
        workflowMatches: version.workflowId === workflow._id,
        classifiedRisk,
        riskBoundary: version.riskBoundary,
      }));
    const finding = routeAdmissionFindings({
      blueprint,
      classifiedRisk,
      candidates: [...routeCandidatesFromResult(preview.result, eligibleVersionIds), ...deterministicCandidates],
    });
    if (finding.error) errors.push(finding.error);
    notes.push(...finding.notes);
  }
  return { errors, notes };
}
