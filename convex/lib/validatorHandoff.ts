import { missionIterationAuthorized, validateMissionWorkOrderDispatch } from "./missionGovernance";

type Row = Record<string, any>;

/** Upper bounds keep one dispatcher poll cheap regardless of how many READY WorkOrders a project has. */
export const VALIDATOR_HANDOFF_SCAN_LIMIT = 200;
export const VALIDATOR_HANDOFF_DEFAULT_LIMIT = 3;
export const VALIDATOR_HANDOFF_MAX_LIMIT = 10;
const SKIP_REPORT_LIMIT = 20;

/**
 * The exact human-accepted IMPLEMENTATION candidate Attempt of a predecessor WorkOrder: completed, built for the
 * accepted revision, and carrying a Git candidate subject. Shared by the validator adoption mutation and the
 * handoff discovery query so both always agree on which candidate is "the accepted one".
 */
export function selectAcceptedCandidateAttempt(
  attempts: Row[],
  acceptedRevisionNumber: number | undefined,
  expectedCandidateSha?: string,
): Row | undefined {
  if (acceptedRevisionNumber === undefined) return undefined;
  return attempts
    .filter((attempt) => attempt.attemptPurpose === "IMPLEMENTATION" && attempt.status === "COMPLETED"
      && (expectedCandidateSha === undefined ? Boolean(attempt.headSha) : attempt.headSha === expectedCandidateSha)
      && attempt.workOrderRevisionNumber === acceptedRevisionNumber
      && attempt.verificationSubject?.kind === "GIT_CANDIDATE")
    .sort((left, right) => (right.candidateReadyAt ?? 0) - (left.candidateReadyAt ?? 0)
      || right.startedAt - left.startedAt || String(right._id).localeCompare(String(left._id)))[0];
}

export function validatorHasFrozenContract(validator: Row): boolean {
  return validator.verificationContract?.schemaVersion === 2
    && validator.verificationContract.enforcementMode === "ENFORCED"
    && Boolean(validator.verificationContractDigest)
    && Boolean(validator.changeBudget);
}

/**
 * Mission-level admission for a validator verification: approved current plan, released WorkOrder, a Mission state
 * that admits validators, remaining Mission budget and corrective-iteration headroom. This is the same gate the
 * human dispatch path applies (`validateMissionWorkOrderDispatch`); a validator is read-only, so the serial-mutation
 * rule never applies to it.
 */
export async function validatorMissionAdmission(db: any, validator: Row, mission: Row | null): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!mission || mission.tenantId !== validator.tenantId || mission.projectId !== validator.projectId) {
    return { ok: false, reason: "mission-unavailable" };
  }
  const plan = mission.currentPlanId ? await db.get(mission.currentPlanId) : null;
  const gate = validateMissionWorkOrderDispatch({
    missionState: mission.state,
    workOrderRole: "VALIDATOR",
    planApproved: Boolean(plan) && plan.status === "APPROVED",
    executionPolicy: mission.executionPolicy,
    workOrderReleased: Boolean(validator.releasedAt),
    isMutating: false,
    hasActiveMutatingWorkOrder: false,
    // Predecessor acceptance and handoff are verified separately (and more strictly) by the caller.
    predecessorHandoffValid: true,
    budgetRemaining: mission.budgetUsd === undefined || mission.spentUsd < mission.budgetUsd,
    correctiveIterationsRemaining: missionIterationAuthorized(mission.correctiveIterations, mission.maxCorrectiveIterations),
  });
  return gate.ok ? { ok: true } : { ok: false, reason: gate.reason };
}

export type ValidatorHandoffCandidate = {
  workOrderId: string;
  missionId: string;
  predecessorWorkOrderId: string;
  expectedCandidateSha: string;
  candidateAttemptId: string;
  validatorRevisionNumber: number;
  verificationContractDigest: string;
};

export type ValidatorHandoffDiscovery = {
  factoryDefinitionVersionId: string | null;
  eligible: Array<ValidatorHandoffCandidate & { factoryDefinitionVersionId: string }>;
  skipped: Array<{ workOrderId: string; reason: string }>;
  scanned: number;
};

async function evaluateValidator(db: any, validator: Row): Promise<{ candidate: ValidatorHandoffCandidate } | { reason: string }> {
  if (validator.missionRole !== "VALIDATOR" || !validator.missionId) return { reason: "not-a-mission-validator" };
  if (validator.state !== "READY") return { reason: "validator-not-ready" };
  if (!validatorHasFrozenContract(validator)) return { reason: "no-frozen-verification-contract-or-change-budget" };
  // Human approval (when the validator requires any) stays mandatory and is never recorded by this path.
  if (!["APPROVED", "NOT_REQUIRED"].includes(validator.approvalStatus)) return { reason: "validator-approval-not-granted" };

  const mission = await db.get(validator.missionId);
  const admission = await validatorMissionAdmission(db, validator, mission);
  if (!admission.ok) return { reason: admission.reason };

  const priorVerification = await db.query("workflowRuns")
    .withIndex("by_work_order_attempt_purpose", (q: any) => q.eq("workOrderId", validator._id).eq("attemptPurpose", "VERIFICATION"))
    .first();
  if (priorVerification) return { reason: "verification-run-exists" };

  const predecessors: Row[] = [];
  for (const reference of validator.dependencies ?? []) {
    const id = typeof db.normalizeId === "function" ? db.normalizeId("workOrders", reference) : reference;
    if (!id) continue;
    const dependency = await db.get(id);
    if (!dependency || dependency.missionId !== validator.missionId || dependency.tenantId !== validator.tenantId
      || dependency.projectId !== validator.projectId) return { reason: "dependency-outside-mission" };
    // Human acceptance of the implementation WorkOrder (state DONE) is the only thing that starts validation.
    if (dependency.state !== "DONE") return { reason: "predecessor-not-done" };
    const handoff = await db.query("missionHandoffs").withIndex("by_work_order", (q: any) => q.eq("workOrderId", dependency._id)).order("desc").first();
    if (!handoff || handoff.outcome !== "COMPLETE" || handoff.missionId !== validator.missionId
      || handoff.incompleteAssertionIds.length > 0 || handoff.unknownAssertionIds.length > 0) {
      return { reason: "predecessor-handoff-incomplete" };
    }
    if (dependency.missionRole === "WORKER") predecessors.push(dependency);
  }
  if (predecessors.length !== 1) return { reason: predecessors.length === 0 ? "no-worker-predecessor" : "ambiguous-predecessor" };
  const predecessor = predecessors[0];
  if (predecessor.repositoryId !== validator.repositoryId || predecessor.acceptedRevisionNumber === undefined) {
    return { reason: "predecessor-not-accepted" };
  }

  const predecessorAttempts = await db.query("workflowRuns").withIndex("by_work_order", (q: any) => q.eq("workOrderId", predecessor._id)).collect();
  const source = selectAcceptedCandidateAttempt(predecessorAttempts, predecessor.acceptedRevisionNumber);
  if (!source || source.verificationSubject?.version !== 2) return { reason: "no-accepted-candidate" };
  return {
    candidate: {
      workOrderId: String(validator._id),
      missionId: String(validator.missionId),
      predecessorWorkOrderId: String(predecessor._id),
      expectedCandidateSha: source.headSha,
      candidateAttemptId: String(source._id),
      validatorRevisionNumber: validator.currentRevisionNumber ?? 1,
      verificationContractDigest: validator.verificationContractDigest,
    },
  };
}

/**
 * Read-only discovery of validator WorkOrders whose verification can start now without any human step: READY,
 * released, frozen enforced verificationContract plus changeBudget, every predecessor DONE with a COMPLETE handoff,
 * Mission budget/plan/state admitting, and no verification Attempt yet. It mutates nothing; the signed
 * `verification.adopt-candidate` command re-validates all of this inside its own transaction.
 */
export async function discoverValidatorHandoffs(db: any, args: {
  projectId: any; repositoryId: any; limit?: number;
}): Promise<ValidatorHandoffDiscovery> {
  const limit = Math.max(1, Math.min(VALIDATOR_HANDOFF_MAX_LIMIT, Math.floor(args.limit ?? VALIDATOR_HANDOFF_DEFAULT_LIMIT)));
  const ready: Row[] = await db.query("workOrders")
    .withIndex("by_project_state", (q: any) => q.eq("projectId", args.projectId).eq("state", "READY"))
    .take(VALIDATOR_HANDOFF_SCAN_LIMIT);
  const validators = ready.filter((workOrder) => workOrder.missionRole === "VALIDATOR"
    && String(workOrder.repositoryId) === String(args.repositoryId));
  const result: ValidatorHandoffDiscovery = { factoryDefinitionVersionId: null, eligible: [], skipped: [], scanned: validators.length };
  if (validators.length === 0) return result;

  const found: ValidatorHandoffCandidate[] = [];
  for (const validator of validators) {
    if (found.length >= limit) break;
    const evaluation = await evaluateValidator(db, validator);
    if ("candidate" in evaluation) found.push(evaluation.candidate);
    else if (result.skipped.length < SKIP_REPORT_LIMIT) result.skipped.push({ workOrderId: String(validator._id), reason: evaluation.reason });
  }
  if (found.length === 0) return result;

  // The scope anchor the signed command resolves against: the repository's active Verification Factory version.
  const definitions: Row[] = await db.query("factoryDefinitions")
    .withIndex("by_repository", (q: any) => q.eq("repositoryId", args.repositoryId)).collect();
  let versionId: string | null = null;
  for (const definition of definitions) {
    if (definition.status === "ACTIVE" && definition.purpose === "VERIFICATION" && definition.activeVersionId
      && await db.get(definition.activeVersionId)) { versionId = String(definition.activeVersionId); break; }
  }
  if (!versionId) {
    for (const candidate of found) result.skipped.push({ workOrderId: candidate.workOrderId, reason: "no-active-verification-factory" });
    return result;
  }
  result.factoryDefinitionVersionId = versionId;
  result.eligible = found.map((candidate) => ({ ...candidate, factoryDefinitionVersionId: versionId! }));
  return result;
}
