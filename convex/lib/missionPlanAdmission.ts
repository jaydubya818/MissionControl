import { workOrderRiskToExecutionTier, type ExecutionRoutingResult, type ExecutionRiskTier } from "@mission-control/shared";
import { compileMissionWorkOrderContract } from "./missionWorkOrderContract";
import {
  validateMissionPlan,
  type MissionPlanBlueprintInput,
  type MissionPlanInput,
  type MissionPlanValidationError,
} from "./missionPlan";
import type { MissionSpecContent } from "./missionSpec";
import { classifyWorkOrderRisk, validateWorkOrderSpecification } from "./workOrderSpecification";

/**
 * Pre-presentation plan admission gate.
 *
 * A Mission plan must not reach the human approval queue unless every WorkOrder it would release already
 * compiles into a valid, enforceable contract, its risk is classified honestly, and its cost is bounded.
 * Each defect class below was previously discovered only AFTER the human approved the plan (as a compiler
 * throw inside `approvePlan`, a creation-time specification error, a silent upward risk reclassification,
 * or a `BUDGET_ESTIMATE_UNKNOWN` dispatch refusal) and then cost one or more governed revisions.
 *
 * This module is pure. The database-backed route check lives in `missionPlanRouteAdmission.ts` and feeds
 * `routeAdmissionFindings` below.
 */

const RISK_RANK = { LOW: 0, MEDIUM: 1, HIGH: 2, CRITICAL: 3 } as const;

export const MISSION_PLAN_ADMISSION_CODES = [
  "contract-compile-failed",
  "work-order-specification-invalid",
  "verification-contract-missing",
  "change-budget-missing",
  "risk-classification-understated",
  "cost-estimate-required",
  "cost-estimate-exceeds-work-order-cap",
  "plan-cost-exceeds-mission-budget",
  "route-inadmissible",
  "route-no-matching-factory",
] as const;

export interface MissionPlanAdmissionInput {
  plan: MissionPlanInput;
  mission: { budgetUsd?: number; context?: string };
  codeScopes: Array<{ includePaths: string[]; excludePaths: string[] }>;
  spec?: MissionSpecContent;
}

export interface CompiledBlueprintContract {
  blueprint: MissionPlanBlueprintInput;
  contract: ReturnType<typeof compileMissionWorkOrderContract>;
  /** Risk after the system's own classification, never lower than the declared level. */
  classifiedRisk: keyof typeof RISK_RANK;
}

export interface MissionPlanAdmissionResult {
  errors: MissionPlanValidationError[];
  /** Present only when every blueprint compiled; reused by the route check so nothing is compiled twice. */
  compiled: CompiledBlueprintContract[];
}

/** Applies the same defaults `approvePlan` applies before compiling, so the gate and release agree. */
export function withBlueprintDefaults(blueprint: MissionPlanBlueprintInput): MissionPlanBlueprintInput {
  return {
    ...blueprint,
    priority: blueprint.priority ?? 3,
    riskLevel: blueprint.riskLevel ?? "MEDIUM",
    constraints: blueprint.constraints ?? [],
    requiredApprovals: blueprint.requiredApprovals ?? [],
  };
}

export function evaluateMissionPlanAdmission(input: MissionPlanAdmissionInput): MissionPlanAdmissionResult {
  const structural = validateMissionPlan(input.plan);
  if (structural.length > 0) return { errors: structural, compiled: [] };

  const errors: MissionPlanValidationError[] = [];
  const blueprints = input.plan.workOrderBlueprints.map(withBlueprintDefaults);
  const compiled: CompiledBlueprintContract[] = [];
  let estimateTotalUsd = 0;

  for (const blueprint of [...blueprints].sort((left, right) => left.sequence - right.sequence)) {
    const identity = { blueprintId: blueprint.id };
    const path = (field: string) => `blueprints.${blueprint.id}.${field}`;

    if (blueprint.estimatedCostUsd === undefined || blueprint.estimatedCostUsd === null) {
      errors.push({
        code: "cost-estimate-required",
        message: `WorkOrder ${blueprint.id} has no execution cost estimate; route admission refuses an unknown estimate under a hard budget (BUDGET_ESTIMATE_UNKNOWN).`,
        path: path("estimatedCostUsd"),
        ...identity,
      });
    } else {
      estimateTotalUsd += blueprint.estimatedCostUsd;
      const cap = blueprint.implementationPolicy?.maxCostUsd;
      if (cap !== undefined && blueprint.estimatedCostUsd > cap) {
        errors.push({
          code: "cost-estimate-exceeds-work-order-cap",
          message: `WorkOrder ${blueprint.id} estimates $${blueprint.estimatedCostUsd} but its approved cap is $${cap} (BUDGET_EXCEEDED at dispatch).`,
          path: path("estimatedCostUsd"),
          ...identity,
        });
      }
    }

    let contract: ReturnType<typeof compileMissionWorkOrderContract>;
    try {
      contract = compileMissionWorkOrderContract({
        blueprint,
        assertions: input.plan.assertions,
        rollbackApproach: input.plan.rollbackApproach,
        codeScopes: input.codeScopes,
        spec: input.spec,
        allBlueprints: blueprints,
      });
    } catch (error) {
      errors.push({
        code: "contract-compile-failed",
        message: `WorkOrder ${blueprint.id} cannot be compiled into a releasable contract: ${error instanceof Error ? error.message : String(error)}`,
        path: `blueprints.${blueprint.id}`,
        ...identity,
      });
      continue;
    }

    const specInput = {
      title: blueprint.title,
      desiredOutcome: blueprint.desiredOutcome,
      context: input.mission.context,
      riskLevel: blueprint.riskLevel,
      requirements: contract.requirements,
      acceptanceCriteria: contract.acceptanceCriteria,
      positiveConstraints: "positiveConstraints" in contract ? contract.positiveConstraints : undefined,
      negativeConstraints: "negativeConstraints" in contract ? contract.negativeConstraints : undefined,
      changeBudget: "changeBudget" in contract ? contract.changeBudget : undefined,
      verificationContract: "verificationContract" in contract ? contract.verificationContract : undefined,
      requiredApprovals: contract.requiredApprovals,
    };

    const needsEnforcedContract = blueprint.role === "VALIDATOR" || blueprint.isMutating;
    if (needsEnforcedContract && !specInput.verificationContract) {
      errors.push({
        code: "verification-contract-missing",
        message: `WorkOrder ${blueprint.id} would be released without a frozen verification contract.`,
        path: path("implementationPolicy.independentVerification"),
        ...identity,
      });
    }
    if (specInput.verificationContract && !specInput.changeBudget) {
      errors.push({
        code: "change-budget-missing",
        message: `WorkOrder ${blueprint.id} has an enforced verification contract but no change budget.`,
        path: path("implementationPolicy"),
        ...identity,
      });
    }

    for (const issue of validateWorkOrderSpecification(specInput).issues) {
      errors.push({
        code: "work-order-specification-invalid",
        message: `WorkOrder ${blueprint.id} specification is invalid: ${issue}`,
        path: `blueprints.${blueprint.id}`,
        ...identity,
      });
    }

    const classified = classifyWorkOrderRisk(specInput);
    if (RISK_RANK[classified.riskLevel] > RISK_RANK[blueprint.riskLevel]) {
      errors.push({
        code: "risk-classification-understated",
        message: `WorkOrder ${blueprint.id} is declared ${blueprint.riskLevel} but its contract classifies as ${classified.riskLevel} (${classified.riskReasons.filter((reason) => !reason.startsWith("Operator-selected")).join(" ")}). Releasing it would silently change the approval requirements; declare the real risk or narrow the scope.`,
        path: path("riskLevel"),
        ...identity,
      });
    }

    compiled.push({ blueprint, contract, classifiedRisk: classified.riskLevel });
  }

  if (input.mission.budgetUsd !== undefined && estimateTotalUsd > input.mission.budgetUsd) {
    errors.push({
      code: "plan-cost-exceeds-mission-budget",
      message: `The WorkOrder estimates total $${estimateTotalUsd}, above the Mission budget of $${input.mission.budgetUsd}.`,
      path: "workOrderBlueprints",
    });
  }

  return { errors, compiled: errors.length === 0 ? compiled : [] };
}

/**
 * Rejection codes a plan can cause or cure. Everything else a route can be refused for (worker heartbeat,
 * readiness freshness, harness or sandbox facts) is operational state that changes independently of the
 * plan and is checked again at dispatch.
 */
export const PLAN_ATTRIBUTABLE_ROUTE_CODES = new Set<string>([
  "WORKFLOW_MISMATCH",
  "RISK_BOUNDARY_EXCEEDED",
  "BUDGET_ESTIMATE_UNKNOWN",
  "BUDGET_EXCEEDED",
  "MODEL_NOT_APPROVED",
  "CONTEXT_WINDOW_INSUFFICIENT",
  "PRODUCTION_CERTIFICATION_MISSING",
]);

export interface RouteAdmissionCandidate {
  eligible: boolean;
  rejectionCodes: string[];
  rejectionReasons: string[];
}

/**
 * A blueprint is admissible when at least one Factory candidate of the right purpose is refused for nothing
 * the plan controls. Production certification is the one nuance: a LOW-risk blueprint may still be admitted
 * through the explicit, human-approved qualification path at dispatch, so for LOW risk it is reported but not
 * blocking; for MEDIUM and above it blocks.
 */
export function routeAdmissionFindings(input: {
  blueprint: Pick<MissionPlanBlueprintInput, "id">;
  classifiedRisk: keyof typeof RISK_RANK;
  candidates: RouteAdmissionCandidate[];
}): { error?: MissionPlanValidationError; notes: string[] } {
  const identity = { blueprintId: input.blueprint.id };
  const path = `blueprints.${input.blueprint.id}.route`;
  if (input.candidates.length === 0) {
    return {
      error: {
        code: "route-no-matching-factory",
        message: `No active Factory Version of the right purpose is configured for WorkOrder ${input.blueprint.id}; it could not be dispatched. Configure the Factory (a verification Factory for validators) before presenting this plan.`,
        path,
        ...identity,
      },
      notes: [],
    };
  }
  const blocking = (candidate: RouteAdmissionCandidate) => candidate.rejectionCodes.filter((code) =>
    PLAN_ATTRIBUTABLE_ROUTE_CODES.has(code)
    && !(code === "PRODUCTION_CERTIFICATION_MISSING" && input.classifiedRisk === "LOW")
  );
  const scored = input.candidates.map((candidate) => ({ candidate, blocking: blocking(candidate) }));
  const admissible = scored.find((item) => item.blocking.length === 0);
  if (admissible) {
    return {
      notes: admissible.candidate.rejectionCodes.includes("PRODUCTION_CERTIFICATION_MISSING")
        ? [`${input.blueprint.id}: no production-certified route; dispatch needs the explicit qualification admission (LOW risk only).`]
        : [],
    };
  }
  const best = [...scored].sort((left, right) => left.blocking.length - right.blocking.length)[0];
  const reasons = best.candidate.rejectionReasons.filter((_reason, index) => PLAN_ATTRIBUTABLE_ROUTE_CODES.has(best.candidate.rejectionCodes[index] ?? ""));
  return {
    error: {
      code: "route-inadmissible",
      message: `WorkOrder ${input.blueprint.id} cannot be admitted by any active Factory route: ${best.blocking.join(", ")}. ${reasons.join(" ")}`.trim(),
      path,
      ...identity,
    },
    notes: [],
  };
}

const TIER_RANK: Record<ExecutionRiskTier, number> = { GREEN: 0, YELLOW: 1, RED: 2 };

/**
 * Deterministic (`isolated-container`) Factory Versions never enter the inference routing preview
 * (`buildExecutionRoutingPreview` skips them: "inference routing never invents a model tuple for deterministic
 * work"), and real dispatch bypasses that preview for them as well, binding the exact Factory Version through
 * `resolveFactoryDispatchBinding` instead. The gate must therefore judge them by the plan-attributable facts that
 * binding enforces: the version runs the blueprint's workflow, its risk boundary covers the classified risk, and
 * its deterministic composition is valid (callers drop versions with composition issues before calling this).
 * Cost is not compared: deterministic reservations come from the native engineering tariff, not a model estimate.
 */
export function deterministicRouteCandidate(input: {
  workflowMatches: boolean;
  classifiedRisk: keyof typeof RISK_RANK;
  riskBoundary: ExecutionRiskTier;
}): RouteAdmissionCandidate {
  const rejectionCodes: string[] = [];
  const rejectionReasons: string[] = [];
  if (!input.workflowMatches) {
    rejectionCodes.push("WORKFLOW_MISMATCH");
    rejectionReasons.push("Factory Version does not match the WorkOrder workflow.");
  }
  if (TIER_RANK[input.riskBoundary] < TIER_RANK[workOrderRiskToExecutionTier(input.classifiedRisk)]) {
    rejectionCodes.push("RISK_BOUNDARY_EXCEEDED");
    rejectionReasons.push("WorkOrder risk exceeds the Factory Version risk boundary.");
  }
  return { eligible: rejectionCodes.length === 0, rejectionCodes, rejectionReasons };
}

export function routeCandidatesFromResult(
  result: ExecutionRoutingResult | null | undefined,
  allowVersionIds?: Set<string>,
): RouteAdmissionCandidate[] {
  return (result?.candidates ?? [])
    .filter((candidate) => !allowVersionIds || allowVersionIds.has(candidate.tuple.factoryDefinitionVersionId))
    .map((candidate) => ({
      eligible: candidate.eligible,
      rejectionCodes: candidate.rejectionCodes,
      rejectionReasons: candidate.rejectionReasons,
    }));
}
