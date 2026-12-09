import { loadActiveFactoryWorkerRuns } from "../lib/factoryWorkerCapacity";
import { assertCapabilityWorkAuthority, capabilityWorkRestriction } from '../lib/capabilityWorkControl';
import { reconcileFabObservedCost } from "../lib/fabCostPersistence";
import {
  LEASE_SWEEP_GRACE_MS, RESTART_CONTINUATION_ACTOR, buildInterruptionRecord, deriveLastCheckpoint,
  evaluateAutomaticContinuation, interruptedPortionAccounting, interruptionDisposition, parseInterruptionPacket,
  type AttemptInterruptionKind,
} from "../lib/factoryAttemptRecovery";
import { serviceInternalMutation, serviceInternalQuery, serviceInternalAction, missionAuthorityDatabase } from "../lib/missionScopedFunctions";
import { serviceAttemptEffects } from "../lib/missionServiceAuthority";
import { assertEnterpriseAttemptExecution } from "../lib/enterpriseAttemptAccounting";
import { resolveCurrentAttemptExecutionProfile, executionProfileProjectionFromFactoryVersion, hasAnyExecutionProfileBinding } from "../lib/attemptExecutionProfile";
import { NO_INFERENCE_CONSTRAINT, isNoInferenceConstraint } from "../lib/offlineExecutionPolicy";
import { v } from "convex/values";
import { dockerRequestRecoveryMatches } from "../lib/dockerAllocationRecovery";
import { internalAction, internalMutation, internalQuery, mutation } from "../lib/missionScopedFunctions";
import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import {
  activeLeaseMatches,
  candidateSourceCanBeVerified,
  completedNotVerifiedRetryIssues,
  deriveFactoryPublicationLineage,
  evaluateAttemptClaim,
  expiredFactoryLeaseIdIsReplay,
  factoryAttemptMutationIsAuthorized,
  factoryAttemptRequiresReplacementOnClaim,
  factoryAttemptSourceBindingMatches,
  factoryExecutorIdentity,
  factoryLeaseHasExecutionEvidence,
  factoryLeaseMatchesCurrentRegistration,
  frozenFactorySourceRevision,
  isOwnActiveLeaseRetry,
  lostFactoryAttemptFailure,
  renewAttemptLease,
  validateFactoryPullRequestLineage,
} from "../lib/factoryAttempt";
import { countActiveFactoryWorkerLeases, factoryWorkerEligibility } from "../lib/factoryWorkerRuntime";
import { validFactoryExecutorBinding } from "../lib/factoryConfiguration";
import {
  PUBLICATION_SAFETY_WINDOW_MS,
  validatePublicationPermit,
  validatePublishContinuation,
} from "../lib/factoryHumanReview";
import { isApprovalUsable, latestApprovalByType, requiredApprovalTypes } from "../lib/workOrderGovernance";
import { approvalExpiresAt, DEFAULT_GOVERNANCE_POLICY, verificationValidUntil } from "../lib/workOrderRevision";
import { reconcileTerminalWorkflowSteps } from "../lib/workflowRunState";
import { recomputeVerificationPacket } from "../lib/verificationPersistence";
import {
  ensureAttemptTrace,
  finishAttemptTrace,
  recordRunEventObservation,
  recordTraceObservation,
} from "../lib/observabilityPersistence";
import {
  qualityGateEvidenceSetDigest,
  legacyQualityGateStateForVerdict,
  legacyQualityGateSubjectDigest,
} from "../lib/qualityGateDecision";
import { createGitVerificationSubject, createPrepublicationGitVerificationSubject, createGitSubjectPublicationBinding } from "@mission-control/workflow-engine/verification-subject";
import { sha256Hex, canonicalDigest } from "@mission-control/shared";
import {
  harnessRuntimeArtifactDigest,
  harnessRuntimeArtifactIssues,
} from "@mission-control/workflow-engine/harness-contract";
import { deriveVerificationIndependence } from "@mission-control/workflow-engine/verification-independence";
import { requireRepositoryDispatchAdmission } from "./incidentControls";
import { discoverValidatorHandoffs, selectAcceptedCandidateAttempt, validatorMissionAdmission } from "../lib/validatorHandoff";
import { persistPolicyV2Evaluation } from "../lib/policyV2EvaluationPersistence";
import {
  candidateHygieneDefects,
  compilePolicyV2VerificationPlan,
  effectivePolicyV2VerificationChecks,
} from "../lib/policyV2Verification";
import { buildFactoryExecutionManifest, factorySandboxResourceName } from "../lib/executionManifest";
import { snapshotWorkflowDefinition } from "../lib/workflowSnapshot";
import { selectCurrentFactoryHost } from "../lib/factoryDispatch";
import {
  appendCurrentVerificationQualityGateDecision,
  getCurrentVerificationResult,
  getCurrentVerificationRoutingOutcome,
} from "../lib/currentVerification";
import { computeCanonicalHash } from "../lib/genomeHash";
import {
  factoryHarnessCapabilityRequirements,
  resolveFrozenHarnessBinding,
  resolveHarnessAdapterRuntimeArtifact,
} from "../lib/harnessCapabilities";
import {
  factoryWorkflowModelRouteMatches,
  frozenFactoryModelRouteEligible,
  resolveFactoryWorkflowModelRoute,
} from "../lib/factoryModelRoute";
import { exactModelRouteDigest, modelRouteQualificationDigest } from "../lib/modelRouteAdmission";
import { sandboxProfileProductionEligible } from "../lib/sandboxProfileAdmission";
import {
  evaluateRepositoryRemoteExecutionPolicy,
  normalizeRepositoryDataClassification,
} from "../lib/repositoryExecutionPolicy";
import {
  loadExecutionProfileAdmission,
  executionProfileScopeBlockers,
} from "../lib/executionProfileAdmission";
import { executionProfileProjectionBlockers } from "../lib/executionProfile";
import { COMPANY_PERMISSIONS, requireWorkspaceAccess } from "../lib/companyAccess";
import { assertAuthorizedDeliveryRecord } from "../lib/deliveryAuthorization";
import { buildLocalCandidateRecoveryRows, buildValidatorCandidateAdoption, buildVerificationCandidateContinuation } from "../lib/localCandidateRecovery";
import { assertQualificationActivation } from "../lib/factoryQualificationScope";
import { offlineAttemptSourceCurrentnessIssues } from "../lib/factoryAttempt";
import { validateOfflineAttemptEvidence } from "../lib/offlineAttemptEvidence";
import { canonicalIsolatedInvocation, renderMarkdownCandidate } from "@mission-control/workflow-engine/harness-contract";
import { offlineAttemptClaimWindowExpired, reserveOfflineAttemptBudget } from "../lib/offlineAttemptBudget";
import { freezeNativeEngineeringTariff } from "../lib/nativeEngineeringTariff";
import { buildWorkOrderTaskAuthority, workOrderTaskAuthorityIssue } from "../lib/taskAuthority";
import {
  assertLocalRepositoryHost,
  assertRepositoryPublicationAllowed,
  isLocalQualificationRepository,
  loadLocalRepositoryAdmission,
} from "../lib/localRepositoryAdmission";
import { deterministicFactoryOperation } from "../lib/factoryWorkflowContract";
import { mapOfflineVerification } from "../lib/offlineVerification";

export const EVENT_TYPES = new Set([
  "RUN_STARTED", "STEP_STARTED", "STEP_COMPLETED", "TOOL_CALLED",
  "COMMAND_EXECUTED", "FILE_CHANGED", "ARTIFACT_CREATED", "CHECKPOINT_CREATED",
  "RETRY_STARTED", "RETRY_COMPLETED", "HUMAN_INTERVENTION_REQUESTED",
  "SPEC_VALIDATED", "RISK_CLASSIFIED", "CHANGE_BUDGET_ASSIGNED",
  "COMMAND_REQUESTED", "COMMAND_APPROVED", "COMMAND_DENIED", "CHANGE_BUDGET_EXCEEDED",
  "VERIFICATION_STARTED", "VERIFICATION_CHECK_STARTED", "VERIFICATION_CHECK_PASSED",
  "VERIFICATION_CHECK_FAILED", "VERIFICATION_ATTEMPT_DISPATCHED", "VERIFICATION_PLAN_CREATED",
  "VERIFICATION_SUBJECT_ATTESTED", "VERIFICATION_REQUIREMENT_PASSED", "VERIFICATION_REQUIREMENT_FAILED",
  "VERIFICATION_COMPLETED", "VERIFICATION_EXECUTION_FAILED", "VERIFICATION_BLOCKED",
  "VERIFICATION_REQUIRES_HUMAN_REVIEW", "EVIDENCE_CREATED", "INDEPENDENT_REVIEW_STARTED",
  "VERIFICATION_RECEIPT_CREATED", "CANDIDATE_READY", "PULL_REQUEST_CREATED",
  "PUBLICATION_REQUESTED", "PUBLICATION_RECONCILED",
  "SANDBOX_REQUESTED", "SANDBOX_ALLOCATED", "SANDBOX_STARTED", "SANDBOX_RESULT_RECEIVED",
  "SANDBOX_CANCELLATION_REQUESTED", "SANDBOX_CREDENTIAL_REVOKED", "SANDBOX_TERMINATION_REQUESTED",
  "SANDBOX_TERMINATED", "SANDBOX_ORPHANED", "ORPHAN_RECONCILED", "SANDBOX_FAILED",
  "RUN_PAUSED", "RUN_RESUMED", "RUN_FAILED", "RUN_COMPLETED",
]);

const ARTIFACT_TYPES = new Set([
  "CODE_DIFF", "TEST_OUTPUT", "BUILD_OUTPUT", "LOG_BUNDLE", "SCREENSHOT",
  "GENERATED_DOCUMENT", "VERIFICATION_EVIDENCE", "PULL_REQUEST", "CHECKPOINT",
  "STRUCTURED_OUTPUT", "AUTOMATION_DESIGN", "AUTOMATION_OUTPUT_SNAPSHOT", "OTHER",
]);

const LOCAL_CANDIDATE_RECOVERY_FAILURE_CODE = "GITHUB_APP_RUNTIME_CREDENTIALS_MISSING";

async function offlineAttemptAuthorityIssues(ctx: any, run: any, args: any, now: number): Promise<string[]> {
  const version = run.factoryDefinitionVersionId ? await ctx.db.get(run.factoryDefinitionVersionId) : null;
  const workOrder = run.workOrderId ? await ctx.db.get(run.workOrderId) : null;
  const [task, plan, mission, factoryDefinition, workflow, repository] = await Promise.all([
    run.parentTaskId ? ctx.db.get(run.parentTaskId) : null,
    workOrder?.missionPlanId ? ctx.db.get(workOrder.missionPlanId) : null,
    workOrder?.missionId ? ctx.db.get(workOrder.missionId) : null,
    version?.factoryDefinitionId ? ctx.db.get(version.factoryDefinitionId) : null,
    version?.workflowId ? ctx.db.get(version.workflowId) : null,
    run.repositoryId ? ctx.db.get(run.repositoryId) : null,
  ]);
  const worker = mutationWorkerIdentity(args);
  if (!worker) return ["OFFLINE_WORKER_IDENTITY_REQUIRED"];
  const sourceAttempt = run.attemptPurpose === "VERIFICATION" && run.verificationAttemptBinding?.sourceAttemptId
    ? await ctx.db.get(run.verificationAttemptBinding.sourceAttemptId) : undefined;
  const issues = offlineAttemptSourceCurrentnessIssues({ run, workOrder, task, plan, mission, factoryDefinition, sourceAttempt,
    factoryVersion: version, workflow, repository, leaseId: args.leaseId, ownerId: args.ownerId, worker, now });
  const manifest = run.executionManifest;
  const budget = run.executionCostAuthorization;
  if (!budget || budget.schema !== "work-order-offline-cost-authorization/v1"
    || budget.reservationId !== run.runId || manifest?.budgetReservationId !== run.runId
    || budget.factoryConfigurationDigest !== run.factoryConfigurationDigest || budget.executionProfileDigest !== run.executionProfileDigest
    || budget.maxProviderCalls !== 0 || budget.maxProviderLiabilityUsd !== 0
    || !Number.isFinite(budget.reservedCostUsd) || budget.reservedCostUsd <= 0
    || !Number.isFinite(budget.hardLimitUsd) || budget.hardLimitUsd < budget.reservedCostUsd
    || budget.hardLimitUsd > (version?.budget?.maxCostUsd ?? 0)
    || !Number.isFinite(run.startedAt) || now - run.startedAt > (manifest?.retryPolicy?.maxTotalWallClockMs ?? 0)) issues.push("OFFLINE_BUDGET_AUTHORITY_INVALID");
  const policy = version?.policyEnvelopeId ? await ctx.db.get(version.policyEnvelopeId) : null;
  if (!policy?.active || policy.projectId !== run.projectId) issues.push("OFFLINE_POLICY_NOT_CURRENT");
  if (budget) {
    const { authorizationDigest, ...frozen } = budget;
    if (computeCanonicalHash(frozen) !== authorizationDigest || budget.policyEnvelopeId !== policy?._id
      || budget.policyEnvelopeDigest !== computeCanonicalHash(policy)
      || budget.workOrderPolicyDigest !== computeCanonicalHash(workOrder?.metadata?.implementationPolicy ?? null)) issues.push("OFFLINE_BUDGET_DIGEST_INVALID");
  }
  if (workOrder) {
    const approvals = await ctx.db.query("approvalDecisions").withIndex("by_work_order_revision", (q: any) => q
      .eq("workOrderId", workOrder._id).eq("workOrderRevisionNumber", workOrder.currentRevisionNumber ?? 1)).collect();
    const latest = latestApprovalByType(approvals);
    if (requiredApprovalTypes({ riskLevel: workOrder.riskLevel, requiredApprovals: workOrder.requiredApprovals,
      isMutating: workOrder.isMutating }).some(type => {
        const decision = latest.get(type) as any;
        return !decision || decision.workOrderRevisionNumber !== workOrder.currentRevisionNumber || !isApprovalUsable(decision, now);
      })) issues.push("OFFLINE_HUMAN_APPROVAL_NOT_CURRENT");
  }
  try {
    assertQualificationActivation({ definition: factoryDefinition, version,
      environment: version?.environmentId ? await ctx.db.get(version.environmentId) : null,
      configuredEnvironmentId: process.env.MC_OFFLINE_QUALIFICATION_ENVIRONMENT_ID, now });
  } catch { issues.push("OFFLINE_QUALIFICATION_ACTIVATION_INVALID"); }
  try { await resolveCurrentAttemptExecutionProfile(ctx, version, run, manifest, now); }
  catch { issues.push("OFFLINE_PROFILE_NOT_CURRENT"); }
  return [...new Set(issues)];
}

function factoryExecutionManifestBackend(manifest: any): string | undefined {
  return isDecomposedExecutionManifest(manifest)
    ? manifest.executionBackend
    : manifest?.harness?.executionBackend;
}

function factoryExecutionManifestModelRoute(manifest: any) {
  return isDecomposedExecutionManifest(manifest)
    ? manifest.modelRoute
    : manifest?.version === "factory-execution-manifest/v1"
      ? {
          catalogId: manifest.harness?.modelCatalogId,
          routeDigest: manifest.harness?.modelRouteDigest,
          routeSnapshot: manifest.harness?.modelRouteSnapshot,
          qualificationDigest: manifest.harness?.modelQualificationDigest,
        }
      : undefined;
}

function isDecomposedExecutionManifest(manifest: any) {
  return manifest?.version === "factory-execution-manifest/v2"
    || manifest?.version === "factory-execution-manifest/v3"
    || manifest?.version === "factory-execution-manifest/v4";
}


function factoryExecutionStepMatchesModelRoute(step: any, routeSnapshot: Record<string, any> | undefined) {
  if (!routeSnapshot
    || step?.modelConfiguration?.provider !== routeSnapshot.provider
    || step?.modelRoute !== routeSnapshot.modelId) {
    return false;
  }
  if (routeSnapshot.schema !== "factory-model-route/v2") return true;
  return step.modelConfiguration?.temperature === routeSnapshot.reasoningConfig?.temperature
    && step.modelConfiguration?.maxTokens === routeSnapshot.reasoningConfig?.maxTokens;
}
export const resolveScope = serviceInternalQuery(Object.keys(serviceAttemptEffects))({
  args: { workflowRunId: v.id("workflowRuns") },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.workflowRunId);
    if (!run?.projectId || !run.repositoryId || !run.workOrderId || !run.factoryDefinitionVersionId) {
      throw new Error("Factory attempt is unavailable or unbound.");
    }
    return {
      projectId: String(run.projectId),
      repositoryId: String(run.repositoryId),
      workOrderId: run.workOrderId,
      factoryDefinitionVersionId: run.factoryDefinitionVersionId,
    };
  },
});

export const listSandboxReconcileCandidatesInternal = internalQuery({
  args: {
    projectId: v.id("projects"),
    repositoryId: v.id("workspaceRepositories"),
  },
  handler: async (ctx, args) => {
    const liveStates = [
      "REQUESTED", "ALLOCATING", "READY", "RUNNING", "RESULT_READY", "CANCELING",
      "TERMINATING", "FAILED", "ORPHANED",
    ] as const;
    const scoped = (await Promise.all(liveStates.map((state) => ctx.db.query("sandboxAllocations")
      .withIndex("by_project_state", (q) => q.eq("projectId", args.projectId).eq("state", state))
      .collect()))).flat();
    const now = Date.now();
    const candidates = [];
    for (const allocation of scoped) {
      const run = await ctx.db.get(allocation.workflowRunId);
      if (!run || run.repositoryId !== args.repositoryId) continue;
      const host = run.hostBindingId ? await ctx.db.get(run.hostBindingId) : null;
      const restriction = await capabilityWorkRestriction(ctx, run);
      const attemptLeaseCurrent = run.status === "RUNNING"
        && Boolean(run.lease && run.lease.expiresAt > now)
        && factoryLeaseMatchesCurrentRegistration(run.lease, host ?? undefined)
        && restriction !== "CAPABILITY_AUTHORITY_FENCED";
      if (attemptLeaseCurrent) continue;
      const credential = await ctx.db.query("sandboxCredentialGrants")
        .withIndex("by_allocation", (q) => q.eq("sandboxAllocationId", allocation._id))
        .filter((q) => q.neq(q.field("state"), "REVOKED"))
        .first();
      candidates.push({
        allocation,
        attemptLeaseCurrent,
        credential: credential ? {
          grantKey: credential.grantKey,
          provider: credential.provider,
          externalCredentialId: credential.externalCredentialId,
          environmentVariable: credential.environmentVariable,
          issuedAt: credential.issuedAt,
          expiresAt: credential.expiresAt,
          maxCostUsd: credential.maxCostUsd,
          secretFingerprint: credential.secretFingerprint,
        } : undefined,
      });
    }
    return candidates.slice(0, 100);
  },
});

export const markSandboxOrphansInternal = internalMutation({
  args: {
    projectId: v.id("projects"),
    repositoryId: v.id("workspaceRepositories"),
    allocationIds: v.array(v.id("sandboxAllocations")),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    let marked = 0;
    for (const allocationId of args.allocationIds.slice(0, 100)) {
      const allocation = await ctx.db.get(allocationId);
      if (!allocation || allocation.projectId !== args.projectId || allocation.state === "TERMINATED") continue;
      const run = await ctx.db.get(allocation.workflowRunId);
      if (!run || run.repositoryId !== args.repositoryId) continue;
      const host = run.hostBindingId ? await ctx.db.get(run.hostBindingId) : null;
      const restriction = await capabilityWorkRestriction(ctx, run);
      const attemptLeaseCurrent = run.status === "RUNNING"
        && Boolean(run.lease && run.lease.expiresAt > now)
        && factoryLeaseMatchesCurrentRegistration(run.lease, host ?? undefined)
        && restriction !== "CAPABILITY_AUTHORITY_FENCED";
      if (attemptLeaseCurrent) continue;
      if (allocation.state !== "ORPHANED") {
        await ctx.db.patch(allocation._id, {
          state: "ORPHANED",
          failureReason: "The canonical Attempt lease or worker registration no longer owns this live sandbox.",
          updatedAt: now,
        });
        await insertEvent(ctx, run, {
          idempotencyKey: `factory:${run.runId}:sandbox:orphaned:${allocation.resourceName}`,
          eventType: "SANDBOX_ORPHANED",
          workflowStep: "remote-sandbox-execution",
          actor: "service:factory-control-plane",
          status: "FAILED",
          startedAt: now,
          endedAt: now,
          commandSummary: "Live sandbox marked orphaned after canonical ownership loss",
          metadata: { resourceName: allocation.resourceName, providerResourceId: allocation.providerResourceId, secretValuesIncluded: false },
        });
      }
      marked += 1;
    }
    return { marked };
  },
});

export const reportSandboxReconcileInternal = internalMutation({
  args: {
    workflowRunId: v.id("workflowRuns"),
    resourceName: v.string(),
    ownerId: v.string(),
    termination: v.any(),
    credentialRevocation: v.optional(v.any()),
  },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.workflowRunId);
    if (!run || factoryExecutionManifestBackend(run.executionManifest) !== "remote-sandbox") {
      throw new Error("Remote Factory Attempt is unavailable for reconciliation.");
    }
    const host = run.hostBindingId ? await ctx.db.get(run.hostBindingId) : null;
    const restriction = await capabilityWorkRestriction(ctx, run);
    const attemptLeaseCurrent = run.status === "RUNNING"
      && Boolean(run.lease && run.lease.expiresAt > Date.now())
      && factoryLeaseMatchesCurrentRegistration(run.lease, host ?? undefined)
      && restriction !== "CAPABILITY_AUTHORITY_FENCED";
    if (attemptLeaseCurrent) throw new Error("A current canonical Attempt lease cannot be reconciled as an orphan.");
    const allocation = await ctx.db.query("sandboxAllocations")
      .withIndex("by_run", (q) => q.eq("workflowRunId", run._id))
      .filter((q) => q.eq(q.field("resourceName"), args.resourceName))
      .first();
    if (!allocation || allocation.state === "TERMINATED") return { reconciled: false as const, reason: "already-absent" };
    if (args.termination?.resourceName !== allocation.resourceName
      || (args.termination?.providerResourceId !== allocation.providerResourceId && !dockerRequestRecoveryMatches(allocation, args.termination))
      || (!allocation.providerResourceId && !dockerRequestRecoveryMatches(allocation, args.termination))
      || args.termination?.resourceAbsent !== true
      || !Number.isFinite(args.termination?.confirmedAbsentAt)) throw new Error("Orphan reconciliation lacks exact provider resource-absence evidence.");
    if (args.credentialRevocation) {
      const credential = await ctx.db.query("sandboxCredentialGrants")
        .withIndex("by_grant_key", (q) => q.eq("grantKey", args.credentialRevocation.grantKey))
        .first();
      if (!credential || credential.workflowRunId !== run._id
        || credential.externalCredentialId !== args.credentialRevocation.externalCredentialId
        || args.credentialRevocation.revoked !== true) throw new Error("Orphan credential revocation receipt is invalid.");
      await ctx.db.patch(credential._id, {
        state: "REVOKED",
        revocationRequestedAt: finiteNumber(args.credentialRevocation.requestedAt),
        revokedAt: finiteNumber(args.credentialRevocation.revokedAt) ?? Date.now(),
        updatedAt: Date.now(),
      });
    }
    const activeCredentials = await ctx.db.query("sandboxCredentialGrants")
      .withIndex("by_allocation", (q) => q.eq("sandboxAllocationId", allocation._id))
      .filter((q) => q.neq(q.field("state"), "REVOKED"))
      .collect();
    if (activeCredentials.length > 0) throw new Error("Orphan sandbox cannot close while a credential remains active.");
    await ctx.db.patch(allocation._id, {
      state: "TERMINATED",
      terminationRequestedAt: finiteNumber(args.termination.requestedAt),
      terminatedAt: args.termination.confirmedAbsentAt,
      resourceAbsentAt: args.termination.confirmedAbsentAt,
      teardownReceipt: args.termination,
      ...(!allocation.providerResourceId && args.termination.providerResourceId ? { providerResourceId: args.termination.providerResourceId } : {}),
      updatedAt: Date.now(),
    });
    await ctx.db.patch(run._id, { sandboxTeardownVerifiedAt: args.termination.confirmedAbsentAt });
    await insertEvent(ctx, run, {
      idempotencyKey: `factory:${run.runId}:sandbox:orphan-reconciled:${allocation.resourceName}`,
      eventType: "ORPHAN_RECONCILED",
      workflowStep: "remote-sandbox-execution",
      actor: `service:${args.ownerId}`,
      status: "COMPLETED",
      startedAt: Date.now(),
      endedAt: Date.now(),
      commandSummary: "Orphaned sandbox credentials and resource reconciled",
      metadata: { resourceName: allocation.resourceName, providerResourceId: allocation.providerResourceId, secretValuesIncluded: false },
    });
    return { reconciled: true as const, allocationId: allocation._id };
  },
});

async function validateReadOnlyCandidateRecovery(ctx: any, run: any): Promise<boolean> {
  const recovery = run.metadata?.localCandidateRecovery;
  if (!recovery) return false;
  const source = recovery.sourceAttemptId ? await ctx.db.get(recovery.sourceAttemptId) : null;
  const sourceArtifact = source ? await ctx.db.query("runArtifacts")
    .withIndex("by_run_type", (q: any) => q.eq("workflowRunId", source._id).eq("artifactType", "CODE_DIFF")).first() : null;
  const sourceResultArtifact = source ? await ctx.db.query("runArtifacts")
    .withIndex("by_idempotency", (q: any) => q.eq("idempotencyKey", `factory:${source.runId}:structured-result`)).first() : null;
  const sourceResultClaim = source && recovery.structuredResultClaimLeaseId ? await ctx.db.query("runEvents")
    .withIndex("by_idempotency", (q: any) => q.eq("idempotencyKey", `factory-lease:${source.runId}:${recovery.structuredResultClaimLeaseId}:claimed`)).first() : null;
  const sourcePublication = source ? await ctx.db.query("runArtifacts")
    .withIndex("by_run_type", (q: any) => q.eq("workflowRunId", source._id).eq("artifactType", "PULL_REQUEST")).first() : null;
  const expectedManifest = source?.executionManifest ? { ...source.executionManifest,
    causation: { ...source.executionManifest.causation, workflowRunId: run.runId } } : null;
  const same = ["tenantId", "projectId", "workOrderId", "workOrderRevisionNumber", "repositoryId", "hostBindingId", "branch", "worktree",
    "factoryDefinitionVersionId", "factoryConfigurationDigest", "verificationContractDigest", "qualityContractDigest"];
  const previous = recovery.previousLease;
  if (!source || source._id === run._id || source.status !== "FAILED"
    || source.failureCode !== LOCAL_CANDIDATE_RECOVERY_FAILURE_CODE
    || source.verificationSubject || source.candidateReadyAt || sourcePublication
    || same.some(field => run[field] !== source[field])
    || (run.attemptPurpose ?? "IMPLEMENTATION") !== "IMPLEMENTATION"
    || (source.attemptPurpose ?? "IMPLEMENTATION") !== "IMPLEMENTATION"
    || run.verificationSubject || run.candidateReadyAt || run.factoryContinuation || run.subjectPublicationBinding
    || !["PENDING", "RUNNING"].includes(run.status)
    || factoryExecutionManifestBackend(run.executionManifest) !== "persistent-worker"
    || run.executionManifest?.repository?.verificationPublicationOrder === "VERIFY_BEFORE_PUBLICATION"
    || run.executionManifest?.workOrderSpecification?.verificationContract?.schemaVersion !== 2
    || run.executionManifest?.workOrderSpecification?.verificationContract?.enforcementMode !== "ENFORCED"
    || recovery.sourceExecutionManifestDigest !== source.executionManifestDigest
    || `sha256:${computeCanonicalHash(source.executionManifest)}` !== source.executionManifestDigest
    || `sha256:${computeCanonicalHash(expectedManifest)}` !== run.executionManifestDigest
    || `sha256:${computeCanonicalHash(run.executionManifest)}` !== run.executionManifestDigest
    || !/^[0-9a-f]{40,64}$/.test(recovery.sourceCandidateSha ?? "")
    || !/^[0-9a-f]{40,64}$/.test(recovery.sourceTreeSha ?? "")
    || recovery.sourceRevision !== source.executionManifest?.repository?.baseSha
    || sourceArtifact?.metadata?.headSha !== recovery.sourceCandidateSha
    || sourceArtifact?.metadata?.treeSha !== recovery.sourceTreeSha
    || sourceArtifact?.metadata?.sourceRevision !== recovery.sourceRevision
    || sourceArtifact?.metadata?.branch !== run.branch
    || sourceResultArtifact?.metadata?.schema !== "factory-result/v1"
    || sourceResultArtifact?.workflowRunId !== source._id
    || sourceResultArtifact?.tenantId !== source.tenantId
    || sourceResultArtifact?.projectId !== source.projectId
    || sourceResultArtifact?.workOrderId !== source.workOrderId
    || String(sourceResultArtifact?._id) !== recovery.structuredResultArtifactId
    || !/^sha256:[a-f0-9]{64}$/.test(sourceResultArtifact?.contentHash ?? "")
    || sourceResultArtifact?.contentHash !== recovery.structuredResultContentHash
    || sourceResultArtifact?.contentHash !== `sha256:${sha256Hex(JSON.stringify(sourceResultArtifact?.metadata?.result))}`
    || sourceResultArtifact?.producer !== sourceResultClaim?.actor
    || sourceResultArtifact?.metadata?.leaseId !== recovery.structuredResultClaimLeaseId
    || sourceResultArtifact?.metadata?.executionManifestDigest !== source.executionManifestDigest
    || sourceResultClaim?.workflowRunId !== source._id
    || sourceResultClaim?.tenantId !== source.tenantId
    || sourceResultClaim?.projectId !== source.projectId
    || sourceResultClaim?.actor !== sourceResultArtifact?.producer
    || !["CHECKPOINT_CREATED", "RUN_RESUMED"].includes(sourceResultClaim?.eventType ?? "")
    || sourceResultClaim?.metadata?.leaseId !== recovery.structuredResultClaimLeaseId
    || sourceResultClaim?.metadata?.executionManifestDigest !== source.executionManifestDigest
    || sourceResultClaim?.metadata?.workerId !== recovery.structuredResultClaimWorkerId
    || sourceResultClaim?.metadata?.workerSessionId !== recovery.structuredResultClaimWorkerSessionId
    || sourceResultClaim?.metadata?.workerGeneration !== recovery.structuredResultClaimWorkerGeneration
    || recovery.structuredResult?.schema !== "factory-result/v1"
    || computeCanonicalHash(sourceResultArtifact.metadata.result) !== computeCanonicalHash(recovery.structuredResult)
    || !previous?.leaseId || !previous.workerId || !previous.workerSessionId
    || !Number.isSafeInteger(previous.workerGeneration) || previous.workerGeneration < 1) {
    throw new Error("Read-only candidate recovery does not match its immutable failed source and exact unpublished checkpoint.");
  }
  return true;
}

export const claimInternal = serviceInternalMutation(["attempts.claim", "verification:claim"])({
  args: {
    workflowRunId: v.id("workflowRuns"),
    leaseId: v.string(),
    ownerId: v.string(),
    leaseDurationMs: v.number(),
    requiredAttemptPurpose: v.optional(v.union(v.literal("IMPLEMENTATION"), v.literal("VERIFICATION"))),
    workerId: v.optional(v.string()),
    workerSessionId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const run = await ctx.db.get(args.workflowRunId);
    if (!run) throw new Error("Factory attempt not found.");
    await assertCapabilityWorkAuthority(ctx, run);
    await assertEnterpriseAttemptExecution(ctx, run, "isolated-container");
    if (args.requiredAttemptPurpose && (run.attemptPurpose ?? "IMPLEMENTATION") !== args.requiredAttemptPurpose) {
      throw new Error(`Attempt capability is not valid for ${run.attemptPurpose ?? "IMPLEMENTATION"}.`);
    }
    if (run.cancellationRequestedAt) {
      return { claimed: false as const, reason: "cancellation-requested", disposition: "CANCELLED" as const };
    }
    if (
      !run.projectId || !run.repositoryId || !run.workOrderId
      || !run.factoryDefinitionVersionId || !run.factoryConfigurationDigest
      || !run.hostBindingId || !run.branch || !run.worktree
      || !validFactoryExecutorBinding({ adapter: run.executorAdapter ?? "", version: run.executorVersion ?? "" })
      || !run.executionManifest || !run.executionManifestDigest
    ) {
      throw new Error("Factory attempt is missing its immutable execution binding.");
    }
    const [version, repository, workOrder, host, installation] = await Promise.all([
      ctx.db.get(run.factoryDefinitionVersionId),
      ctx.db.get(run.repositoryId),
      ctx.db.get(run.workOrderId),
      ctx.db.get(run.hostBindingId),
      ctx.db.query("githubAppInstallations")
        .withIndex("by_repository", (q) => q.eq("repositoryId", run.repositoryId!))
        .first(),
    ]);
    if (!version || version.configurationDigest !== run.factoryConfigurationDigest) {
      throw new Error("Factory attempt configuration digest no longer matches its version.");
    }
    const frozenManifest = run.executionManifest as any;
    const executionBackend = version.executionBackend ?? "persistent-worker";
    const offline = executionBackend === "isolated-container";
    if (offline && (frozenManifest.version !== "factory-execution-manifest/v4"
      || !isNoInferenceConstraint(frozenManifest.inferenceConstraint) || frozenManifest.modelRoute !== undefined
      || version.modelCatalogId !== undefined || !args.workerId || !args.workerSessionId)) {
      throw new Error("Offline claim requires the exact deterministic composition and canonical worker identity.");
    }
    const verificationSourceAttempt = run.attemptPurpose === "VERIFICATION"
      && run.verificationAttemptBinding?.sourceAttemptId
      ? await ctx.db.get(run.verificationAttemptBinding.sourceAttemptId)
      : null;
    const frozenHarness = resolveFrozenHarnessBinding(version);
    const versionProfileSnapshot = version.executionProfileSnapshot as Record<string, any> | undefined;
    const adapterRuntimeArtifact = resolveHarnessAdapterRuntimeArtifact(
      version.executor,
      versionProfileSnapshot?.harness?.source === "EXTERNAL_FROZEN"
        ? frozenHarness.runtimeArtifact
        : undefined,
    );
    const manifestModelRoute = factoryExecutionManifestModelRoute(frozenManifest);
    const modelRoute = version.modelCatalogId ? await ctx.db.get(version.modelCatalogId) : null;
    const routeSnapshot = manifestModelRoute?.routeSnapshot as Record<string, any> | undefined;
    const executableSteps = (frozenManifest?.workflow?.steps ?? []).filter((step: any) => step?.kind !== "GATE");
    const decomposedManifest = isDecomposedExecutionManifest(frozenManifest);
    let manifestRouteDigestValid = false;
    let manifestQualificationDigestValid = !decomposedManifest;
    try {
      manifestRouteDigestValid = Boolean(
        routeSnapshot
        && exactModelRouteDigest(routeSnapshot) === manifestModelRoute?.routeDigest,
      );
      manifestQualificationDigestValid = !decomposedManifest || Boolean(
        manifestModelRoute?.qualificationSnapshot
        && modelRouteQualificationDigest(manifestModelRoute.qualificationSnapshot)
          === manifestModelRoute.qualificationDigest,
      );
    } catch {
      manifestRouteDigestValid = false;
      manifestQualificationDigestValid = false;
    }
    if ((!decomposedManifest && frozenManifest?.version !== "factory-execution-manifest/v1")
      || frozenManifest?.harness?.adapter !== run.executorAdapter
      || frozenManifest?.harness?.version !== run.executorVersion
      || frozenManifest?.harness?.capabilityManifestSha256 !== frozenHarness.capabilityManifestSha256
      || frozenManifest?.harness?.effectiveConfigSha256 !== frozenHarness.effectiveConfigSha256
      || (decomposedManifest && (
        frozenManifest?.harness?.runtimeArtifactDigest !== frozenHarness.runtimeArtifactSha256
        || harnessRuntimeArtifactIssues(frozenManifest?.harness?.runtimeArtifact).length > 0
        || harnessRuntimeArtifactDigest(frozenManifest.harness.runtimeArtifact)
          !== frozenManifest.harness.runtimeArtifactDigest
      ))
      || version.executor.adapter !== run.executorAdapter
      || version.executor.version !== run.executorVersion
      || (!offline && (!version.modelCatalogId
      || !modelRoute
      || manifestModelRoute?.catalogId !== String(version.modelCatalogId)
      || manifestModelRoute?.routeDigest !== version.modelRouteDigest
      || manifestModelRoute?.qualificationDigest !== version.modelQualificationDigest
      || !manifestRouteDigestValid
      || !manifestQualificationDigestValid
      || routeSnapshot?.provider !== (version.modelRouteSnapshot as any)?.provider
      || routeSnapshot?.modelId !== (version.modelRouteSnapshot as any)?.modelId
      || executableSteps.length < 1
      || executableSteps.some((step: any) => !factoryExecutionStepMatchesModelRoute(step, routeSnapshot))
      || !frozenFactoryModelRouteEligible({
        route: modelRoute,
        version,
        harness: frozenHarness,
        executionBackend,
      })))
      || factoryExecutionManifestBackend(frozenManifest) !== executionBackend
      || !factoryAttemptSourceBindingMatches({
        attemptPurpose: run.attemptPurpose,
        manifestBaseSha: frozenManifest?.repository?.baseSha,
        hostBaseCommit: host?.baseCommit,
        repositoryId: run.repositoryId,
        workOrderId: run.workOrderId,
        workOrderRevisionNumber: run.workOrderRevisionNumber,
        verificationContractDigest: run.verificationContractDigest,
        branch: run.branch,
        verificationAttemptBinding: run.verificationAttemptBinding,
        verificationSourceAttempt,
      })) {
      throw new Error("Factory Attempt does not match its frozen backend and source binding.");
    }
    const executionProfile = await resolveCurrentAttemptExecutionProfile(
      ctx,
      version,
      run,
      frozenManifest,
      now,
    );
    if (executionBackend === "remote-sandbox") {
      if (!version.sandboxProfileId
        || !version.sandboxProfileDigest
        || frozenManifest.sandbox?.profileId !== String(version.sandboxProfileId)
        || frozenManifest.sandbox?.profileDigest !== version.sandboxProfileDigest
        || frozenManifest.sandbox?.supervisorVersion !== "mission-control-supervisor/v1"
        || !/^mc-attempt-[a-f0-9]{16}$/.test(frozenManifest.sandbox?.resourceName ?? "")
        || frozenManifest.sandbox?.resultContract?.schema !== "factory-sandbox-result/v1"
        || frozenManifest.sandbox?.resultContract?.independentHostValidationRequired !== true
        || frozenManifest.sandbox?.teardown?.credentialsRevokedBeforePublication !== true
        || frozenManifest.sandbox?.teardown?.resourceAbsenceRequiredBeforePublication !== true
        || frozenManifest.sandbox?.credentialGrants?.some((grant: any) => grant?.secretValueIncluded !== false
          || grant?.githubAuthority !== "NONE" || grant?.providerAuthority !== "NONE")) {
        throw new Error("Remote Factory Attempt exceeds sandbox authority or lacks its exact frozen Sandbox Profile.");
      }
    } else if (frozenManifest.sandbox) {
      throw new Error("Persistent-worker Attempt cannot contain a remote Sandbox Profile binding.");
    }
    const definition = await ctx.db.get(version.factoryDefinitionId);
    if (!definition || definition.status !== "ACTIVE" || definition.activeVersionId !== version._id) {
      throw new Error("Factory attempt requires the exact active Factory version.");
    }
    if (!repository || repository.status !== "READY" || repository.projectId !== run.projectId) {
      throw new Error("Factory attempt repository is not ready.");
    }
    const localRepositoryAdmission = offline && isLocalQualificationRepository(repository)
      ? await loadLocalRepositoryAdmission(ctx, repository, now, version)
      : null;
    if (localRepositoryAdmission) {
      assertLocalRepositoryHost(localRepositoryAdmission.admission, localRepositoryAdmission.digest, host, now);
      if (frozenManifest.repository?.mode !== "LOCAL_SYNTHETIC_QUALIFICATION"
        || frozenManifest.repository?.admissionDigest !== localRepositoryAdmission.digest) {
        throw new Error("Offline Factory Attempt does not match its exact local repository admission.");
      }
    }
    if (!workOrder || workOrder.currentExecutionRunId !== run._id || workOrder.currentRevisionNumber !== run.workOrderRevisionNumber) {
      if (workOrder && run.status === "PENDING" && !run.lease) {
        // A never-claimed Attempt bound to a superseded Work Order revision can never run:
        // retire it terminally instead of failing every worker poll forever.
        const supersededReason = "Factory attempt was superseded by a newer Work Order revision before it was claimed.";
        await ctx.db.patch(run._id, {
          status: "CANCELED",
          completedAt: now,
          failureReason: supersededReason,
          lease: undefined,
          executionPhase: "TERMINAL",
          steps: reconcileTerminalWorkflowSteps(run.steps, "CANCELED", supersededReason, now),
        });
        await insertEvent(ctx, run, {
          idempotencyKey: `attempt-superseded:${run.runId}`,
          eventType: "RUN_CANCELED",
          workflowStep: "claim",
          actor: `service:${args.ownerId}`,
          status: "CANCELED",
          startedAt: run.startedAt,
          endedAt: now,
          errorSummary: supersededReason,
          commandSummary: supersededReason,
        });
        await finishAttemptTrace(ctx, run, { status: "CANCELED", completedAt: now, failureReason: supersededReason });
        return { claimed: false as const, reason: "superseded-by-revision", disposition: "CANCELLED" as const };
      }
      throw new Error("Factory attempt is no longer the current Work Order revision.");
    }
    const repositoryDataClassification = normalizeRepositoryDataClassification(repository.dataClassification);
    if (repositoryDataClassification === "UNCLASSIFIED"
      || repositoryDataClassification !== (version.repositoryDataClassification ?? "UNCLASSIFIED")
      || frozenManifest.repository?.dataClassification !== repositoryDataClassification) {
      throw new Error("Factory attempt repository classification no longer matches its immutable Factory version.");
    }
    const remoteExecutionPolicy = evaluateRepositoryRemoteExecutionPolicy({
      executionBackend,
      repositoryDataClassification,
      sandboxProfileSnapshot: offline ? version.sandboxProfileSnapshot : frozenManifest.sandbox?.profileSnapshot,
      dataBoundaryCount: workOrder.dataBoundaries?.length ?? 0,
    });
    if (!remoteExecutionPolicy.allowed) {
      throw new Error("Sensitive repository remote execution requires provider-enforced egress evidence.");
    }
    const frozenWorktree = (run.executionManifest as any).repository?.worktree;
    const checkoutPrefix = `${host?.checkoutRoot?.replace(/\/+$/, "")}/`;
    if (!host || host.status !== "READY" || host.dirty || frozenWorktree !== run.worktree || !run.worktree.startsWith(checkoutPrefix)) {
      throw new Error("Factory attempt host binding is no longer ready or does not own the frozen worktree.");
    }
    if (!localRepositoryAdmission && (!installation || installation.status !== "CONNECTED" || installation.projectId !== run.projectId)) {
      throw new Error("Factory attempt GitHub App installation is not connected.");
    }

    const readOnlyCandidateRecovery = await validateReadOnlyCandidateRecovery(ctx, run);
    if (factoryAttemptRequiresReplacementOnClaim({
      status: run.status,
      lease: run.lease,
      continuationStatus: run.factoryContinuation?.status,
      validatedReadOnlyCandidateRecovery: readOnlyCandidateRecovery,
      now,
    })) {
      return await failLostAttempt(ctx, run, "The prior execution lease is missing or expired without a recoverable publication checkpoint.");
    }
    if (run.factoryContinuation?.status === "AWAITING_HUMAN_REVIEW") {
      return { claimed: false as const, reason: "human-review-pending" };
    }
    if (expiredFactoryLeaseIdIsReplay({ lease: run.lease, leaseId: args.leaseId, now })) {
      return { claimed: false as const, reason: "lease-id-replay" };
    }
    let worker: { workerId: string; sessionId: string; generation: number } | undefined;
    // D-5 (owner-approved 2026-11-29): a retried claim for the same live lease,
    // worker and session may take back that lease only if nothing ran under it.
    const ownLeaseRetry = isOwnActiveLeaseRetry({ lease: run.lease, leaseId: args.leaseId, ownerId: args.ownerId,
      workerId: args.workerId, workerSessionId: args.workerSessionId, now });
    // Enforcement input, reduced to a boolean: read it through the authoritative
    // database so evidence linked outside the service's Mission view still counts.
    const executionEvidence = ownLeaseRetry
      ? await factoryLeaseHasExecutionEvidence({ db: missionAuthorityDatabase(ctx) }, run) : undefined;
    if (host.workerRuntime && !args.workerId && !args.workerSessionId) {
      return { claimed: false as const, reason: "worker-session-identity-required" };
    }
    if (args.workerId || args.workerSessionId) {
      if (!args.workerId || !args.workerSessionId || host.hostId !== args.workerId) {
        return { claimed: false as const, reason: "worker-identity-mismatch" };
      }
      // Every claim for every repository reads the same RUNNING index range.
      // Convex serializable transactions therefore retry concurrent phantoms,
      // while the stable worker ID makes capacity global across sessions.
      const runningAttempts = await loadActiveFactoryWorkerRuns(ctx);
      const activeWorkerLeaseCount = countActiveFactoryWorkerLeases({
        // The lease being taken back is the same slot, not an additional one.
        runs: ownLeaseRetry ? runningAttempts.filter((attempt) => attempt._id !== run._id) : runningAttempts,
        workerId: args.workerId,
        now,
      });
      const manifest = run.executionManifest as any;
      const eligibility = factoryWorkerEligibility({
        worker: {
          workerId: host.hostId,
          status: host.status,
          dirty: host.dirty,
          capacity: host.capacity,
          workerRuntime: host.workerRuntime ? {
            ...host.workerRuntime,
            repositoryAccess: host.workerRuntime.repositoryAccess.map((item) => ({
              ...item,
              repositoryId: String(item.repositoryId),
            })),
            factoryVersionBindings: host.workerRuntime.factoryVersionBindings?.map((item) => ({
              ...item,
              factoryDefinitionVersionId: String(item.factoryDefinitionVersionId),
              repositoryId: String(item.repositoryId),
            })),
          } : undefined,
        },
        requirements: {
          repositoryId: String(repository._id),
          executor: {
            adapter: run.executorAdapter,
            version: run.executorVersion,
            capabilityManifestSha256: frozenHarness.capabilityManifestSha256,
            effectiveConfigSha256: frozenHarness.effectiveConfigSha256,
            runtimeArtifactSha256: adapterRuntimeArtifact.runtimeArtifactSha256,
            requireFactoryVersionRuntimeArtifactBinding: Boolean(version.harnessRuntimeArtifactDigest),
          },
          executionRuntimeArtifactSha256: frozenHarness.runtimeArtifactSha256,
          provider: routeSnapshot?.provider ?? null,
          model: routeSnapshot?.modelId ?? null,
          harnessCapabilities: manifest.harness?.requiredHarnessCapabilities ?? [],
          isolation: manifest.harness?.isolation,
          sandboxCapabilities: manifest.harness?.requiredCapabilities ?? [],
          executionBackend,
          ...(offline ? { inferenceConstraint: NO_INFERENCE_CONSTRAINT } : {}),
          factoryDefinitionVersionId: manifest.causation?.factoryDefinitionVersionId,
          factoryConfigurationDigest: manifest.causation?.factoryConfigurationDigest,
          modelRouteDigest: manifestModelRoute?.routeDigest,
          sandboxProfileDigest: offline ? version.sandboxProfileDigest : manifest.sandbox?.profileDigest,
        },
        activeWorkerLeaseCount,
        now,
      });
      if (!eligibility.eligible || eligibility.sessionId !== args.workerSessionId) {
        return { claimed: false as const, reason: eligibility.eligible ? "worker-session-mismatch" : eligibility.reason };
      }
      worker = { workerId: eligibility.workerId, sessionId: eligibility.sessionId, generation: eligibility.generation };
    }
    const decision = evaluateAttemptClaim({
      status: run.status,
      lease: run.lease,
      leaseId: args.leaseId,
      ownerId: args.ownerId,
      worker,
      leaseDurationMs: args.leaseDurationMs,
      now,
      executionEvidence,
    });
    if (!decision.ok) return { claimed: false as const, reason: decision.reason };
    const resumedOwnLease = "resumed" in decision && decision.resumed === true;
    if (offline) {
      if (run.factoryContinuation) throw new Error("Offline claims cannot carry publication continuations.");
      if (offlineAttemptClaimWindowExpired({
        status: run.status,
        startedAt: run.startedAt,
        lease: run.lease,
        maxTotalWallClockMs: frozenManifest.retryPolicy?.maxTotalWallClockMs,
      }, now)) {
        return await failExpiredUnclaimedOfflineAttempt(ctx, run);
      }
      const governedTaskId = run.parentTaskId;
      const task = governedTaskId ? await ctx.db.get(governedTaskId) : null;
      if (!task || task.projectId !== run.projectId || task.tenantId !== run.tenantId
        || task.workOrderId !== run.workOrderId || !["READY", "IN_PROGRESS"].includes(task.status)
        || frozenManifest.causation?.taskId !== String(task._id)
        || workOrderTaskAuthorityIssue({ scope: task.metadata?.authorityScope, workOrder })) {
        throw new Error("Offline claim requires its exact governed ready or running Task.");
      }
      // Enforcement input, reduced to a boolean: the service's Mission view hides
      // every other Attempt, so read Task exclusivity through the authoritative database.
      const taskAttempts = await missionAuthorityDatabase(ctx).query("workflowRuns")
        .withIndex("by_parent_task", (q: any) => q.eq("parentTaskId", task._id)).collect();
      if (taskAttempts.some((attempt: any) => attempt._id !== run._id
        && ["PENDING", "RUNNING", "PAUSED", "WAITING_APPROVAL"].includes(attempt.status))) {
        throw new Error("Offline Task has another active Attempt.");
      }
      if (task.status === "READY") {
        // The enclosing mutation owns both Task transition and Attempt lease.
        // All later integrity failures throw and roll back both writes.
        await ctx.db.patch(task._id, { status: "IN_PROGRESS", stateEnteredAt: now, startedAt: task.startedAt ?? now });
        await ctx.db.insert("taskTransitions", { tenantId: task.tenantId, projectId: task.projectId,
          idempotencyKey: `offline-task-claim:${String(run._id)}:${args.leaseId}`, taskId: task._id,
          fromStatus: "READY", toStatus: "IN_PROGRESS", actorType: "SYSTEM", actorUserId: `service:${args.ownerId}`,
          reason: `Exact offline Attempt ${run.runId} claimed.`, validationResult: { valid: true },
          artifactsSnapshot: { workflowRunId: run._id, executionManifestDigest: run.executionManifestDigest,
            authorityScope: task.metadata?.authorityScope } });
      }
      const issues = await offlineAttemptAuthorityIssues(ctx, { ...run, parentTaskId: task._id, status: "RUNNING", lease: decision.lease },
        { ...args, workerGeneration: decision.lease.workerGeneration }, now);
      if (issues.length) throw new Error(`Offline claim authority is invalid (${issues.join(",")}).`);
    }

    let publicationCheckpoint: any;
    if (run.verificationSubject?.version === 2 && run.factoryContinuation?.status === "PUBLICATION_AUTHORIZED"
      && !run.subjectPublicationBinding) {
      // A v2 worker records PUBLICATION_REQUESTED before any provider write. Without that
      // intent no write can have happened, so the unused permit is released for a fresh,
      // lease-bound authorization instead of forcing read-only reconciliation forever.
      const permitId = run.factoryContinuation.publicationPermitId;
      const intent = permitId ? await ctx.db.query("runEvents")
        .withIndex("by_idempotency", (q) => q.eq("idempotencyKey", `publication-request:${run.runId}:${permitId}`))
        .first() : null;
      if (!intent) {
        const { publicationPermitId: _permit, publicationPermitLeaseId: _permitLease, publicationAuthorizedAt: _authorizedAt, publicationValidUntil: _validUntil,
          ...unconsumed } = run.factoryContinuation as any;
        run.factoryContinuation = { ...unconsumed, status: "READY_TO_PUBLISH" };
        await ctx.db.patch(run._id, { factoryContinuation: run.factoryContinuation });
      }
    }
    if (["READY_TO_PUBLISH", "PUBLICATION_AUTHORIZED"].includes(run.factoryContinuation?.status ?? "")) {
      const continuation = run.factoryContinuation!;
      const publicationSource = run.metadata?.verificationCandidateContinuation
        ? await resolveVerificationCandidateProducerAttempt(ctx, run) : run;
      const reconciliationOnly = run.verificationSubject?.version === 2 && continuation.status === "PUBLICATION_AUTHORIZED";
      if (run.verificationSubject?.version === 2 && !reconciliationOnly) {
        const current = await getCurrentVerificationRoutingOutcome(ctx, workOrder, now, "PREPUBLICATION");
        if (!current.eligible || current.sourceAttemptId !== String(run._id)
          || current.verificationReceiptId !== String(continuation.resolvedVerificationReceiptId ?? "")) {
          return await failInvalidPublicationContinuation(ctx, run, "Pre-publication evidence is no longer the latest exact independent result.");
        }
      }
      const [approval, sourceReceipt, resolvedReceipt, structuredArtifact, codeDiffArtifact, approvals] = await Promise.all([
        continuation.approvalDecisionId ? ctx.db.get(continuation.approvalDecisionId) : null,
        ctx.db.get(continuation.verificationReceiptId),
        continuation.resolvedVerificationReceiptId ? ctx.db.get(continuation.resolvedVerificationReceiptId) : null,
        ctx.db.query("runArtifacts")
          .withIndex("by_idempotency", (q) => q.eq("idempotencyKey", `factory:${publicationSource.runId}:structured-result`))
          .first(),
        ctx.db.query("runArtifacts")
          .withIndex("by_idempotency", (q) => q.eq("idempotencyKey", `factory:${publicationSource.runId}:code-diff:${continuation.candidateRevision}`))
          .first(),
        ctx.db.query("approvalDecisions")
          .withIndex("by_work_order_revision", (q) => q
            .eq("workOrderId", workOrder._id)
            .eq("workOrderRevisionNumber", workOrder.currentRevisionNumber ?? 1))
          .collect(),
      ]);
      if (continuation.status === "READY_TO_PUBLISH") {
        const validation = validatePublishContinuation({
          run: run as any,
          workOrderRevisionNumber: workOrder.currentRevisionNumber ?? 1,
          approval: approval as any,
          sourceReceipt: sourceReceipt as any,
          resolvedReceipt: resolvedReceipt as any,
        });
        if (!validation.ok) {
          return await failInvalidPublicationContinuation(ctx, run, `Factory publication checkpoint is invalid (${validation.reason}).`);
        }

        const approvalsByType = latestApprovalByType(approvals as any[]);
        const missingApproval = requiredApprovalTypes({
          riskLevel: workOrder.riskLevel as any,
          requiredApprovals: workOrder.requiredApprovals,
          isMutating: workOrder.isMutating,
        }).find((approvalType) => {
          const candidate = approvalsByType.get(approvalType) as any;
          return !candidate
            || candidate.workOrderRevisionNumber !== (workOrder.currentRevisionNumber ?? 1)
            || !isApprovalUsable(candidate);
        });
        if (missingApproval) {
          return await failInvalidPublicationContinuation(ctx, run, `Required approval ${missingApproval} is not current for publication.`);
        }
      } else if (!continuation.publicationPermitId
        || !continuation.publicationValidUntil
        || (!reconciliationOnly && continuation.publicationValidUntil <= Date.now())) {
        return await failInvalidPublicationContinuation(ctx, run, "Factory publication permit expired before recovery completed.");
      }

      const structuredResult = structuredArtifact?.metadata?.result;
      const changedFiles = codeDiffArtifact?.metadata?.changedFiles;
      if (structuredArtifact?.workflowRunId !== publicationSource._id
        || codeDiffArtifact?.workflowRunId !== publicationSource._id
        || codeDiffArtifact?.metadata?.headSha !== continuation.candidateRevision
        || !structuredResult || typeof structuredResult.summary !== "string"
        || !Array.isArray(changedFiles) || changedFiles.some((file: unknown) => typeof file !== "string")) {
        return await failInvalidPublicationContinuation(ctx, run, "Factory publication checkpoint is missing its immutable result artifacts.");
      }
      const authorizationExpiries: number[] = continuation.status === "PUBLICATION_AUTHORIZED"
        ? typeof continuation.publicationValidUntil === "number" ? [continuation.publicationValidUntil] : []
        : [approval?.expiresAt, resolvedReceipt?.validUntil]
          .filter((value): value is number => typeof value === "number");
      if (authorizationExpiries.length === 0) {
        return await failInvalidPublicationContinuation(ctx, run, "Factory publication checkpoint is missing its authorization expiry.");
      }
      publicationCheckpoint = {
        reconciliationOnly,
        ...(publicationSource._id !== run._id ? { workspaceSource: {
          workflowRunId: String(publicationSource._id), executionManifestDigest: publicationSource.executionManifestDigest,
        } } : {}),
        ...(run.subjectPublicationBinding ? { publicationBinding: run.subjectPublicationBinding } : {}),
        candidateRevision: continuation.candidateRevision,
        sourceRevision: continuation.sourceRevision,
        authorizationValidUntil: Math.min(...authorizationExpiries),
        verification: {
          verdict: resolvedReceipt?.verdict,
          verificationRunId: resolvedReceipt?.verificationRunId,
          verificationReceiptId: resolvedReceipt?._id,
          verdictReasons: resolvedReceipt?.verdictReasons,
        },
        structuredResult,
        changedFiles,
        ...(run.verificationSubject?.version === 2 ? { verificationSubject: run.verificationSubject } : {}),
        publicationPermit: continuation.status === "PUBLICATION_AUTHORIZED"
          ? {
              id: continuation.publicationPermitId,
              leaseId: reconciliationOnly ? continuation.publicationPermitLeaseId : decision.lease.leaseId,
              validUntil: continuation.publicationValidUntil,
            }
          : undefined,
      };
    }

    const recovery = run.metadata?.localCandidateRecovery;
    if (!publicationCheckpoint && readOnlyCandidateRecovery && recovery?.reconciliationOnly === true) {
      const recoverySource: any = await ctx.db.get(recovery.sourceAttemptId);
      const sourceCodeDiff = await ctx.db.query("runArtifacts")
        .withIndex("by_idempotency", (q: any) => q.eq("idempotencyKey",
          `factory:${recoverySource?.runId}:code-diff:${recovery.sourceCandidateSha}`))
        .first();
      if (!recovery.publicationPermitId || !recovery.publicationPermitLeaseId
        || !Number.isFinite(recovery.publicationValidUntil)
        || sourceCodeDiff?.workflowRunId !== recovery.sourceAttemptId
        || sourceCodeDiff?.metadata?.headSha !== recovery.sourceCandidateSha
        || sourceCodeDiff?.metadata?.treeSha !== recovery.sourceTreeSha
        || sourceCodeDiff?.metadata?.sourceRevision !== recovery.sourceRevision
        || !Array.isArray(sourceCodeDiff?.metadata?.changedFiles)) {
        throw new Error("Recovery publication reconciliation is missing its exact immutable checkpoint.");
      }
      publicationCheckpoint = {
        reconciliationOnly: true,
        recoveryPublication: true,
        candidateRevision: recovery.sourceCandidateSha,
        sourceRevision: recovery.sourceRevision,
        authorizationValidUntil: recovery.publicationValidUntil,
        changedFiles: sourceCodeDiff.metadata.changedFiles,
        verification: undefined,
        structuredResult: recovery.structuredResult,
        publicationPermit: {
          id: recovery.publicationPermitId,
          leaseId: recovery.publicationPermitLeaseId,
          validUntil: recovery.publicationValidUntil,
        },
      };
    }

    const continuationPatch = run.factoryContinuation?.status === "PUBLICATION_AUTHORIZED" && run.verificationSubject?.version !== 2
      ? { ...run.factoryContinuation, publicationPermitLeaseId: decision.lease.leaseId }
      : run.factoryContinuation;
    const claimedAt = now;
    // A resumed own lease changes nothing: the committed claim state is returned as-is.
    if (!resumedOwnLease) await ctx.db.patch(run._id, {
      status: "RUNNING",
      lease: decision.lease,
      runtimeDisposition: decision.reclaimed ? "RECOVERABLE" : undefined,
      runtimeDispositionReason: decision.reclaimed ? readOnlyCandidateRecovery
        ? "Exact read-only local candidate attestation reclaimed after lease expiry; executor replay remains prohibited."
        : "Immutable publication checkpoint reclaimed after lease expiry." : undefined,
      runtimeReconciledAt: decision.reclaimed ? now : undefined,
      executionPhase: publicationCheckpoint ? "PUBLISHING" : run.executionPhase,
      factoryContinuation: continuationPatch,
      executionClaimId: args.leaseId,
      executionClaimedBy: factoryExecutorIdentity({
        ownerId: args.ownerId,
        executorAdapter: run.executorAdapter,
        executorVersion: run.executorVersion,
        executorHostId: run.executorHostId!,
      }),
      executionClaimedAt: run.executionClaimedAt ?? claimedAt,
      executionHeartbeatAt: claimedAt,
      executionLeaseExpiresAt: decision.lease.expiresAt,
      executionAttemptNumber: Math.max(1, (run.executionAttemptNumber ?? 0) + (decision.reclaimed ? 0 : 1)),
      executionBindingDigest: run.executionManifestDigest,
      executorInvocationId: run.executorInvocationId ?? `${run.runId}:${args.leaseId}`,
    });
    if (run.attemptPurpose === "VERIFICATION" && !resumedOwnLease) {
      const verificationRun = await ctx.db.query("verificationRuns")
        .withIndex("by_run", (q: any) => q.eq("workflowRunId", run._id))
        .first();
      if (!verificationRun?.verificationPlan || verificationRun.status !== "PLANNED") {
        throw new Error("Verification Attempt cannot start without its frozen PLANNED Verification Plan.");
      }
      await ctx.db.patch(verificationRun._id, { status: "RUNNING", startedAt: claimedAt });
    }
    await insertEvent(ctx, run, {
      idempotencyKey: `factory-lease:${run.runId}:${args.leaseId}:claimed`,
      eventType: decision.reclaimed ? "RUN_RESUMED" : "CHECKPOINT_CREATED",
      workflowStep: run.steps[run.currentStepIndex]?.stepId,
      actor: `service:${args.ownerId}`,
      status: "RUNNING",
      startedAt: Date.now(),
      commandSummary: publicationCheckpoint
        ? "Approved human-review checkpoint claimed for publication"
        : decision.reclaimed
          ? "Expired attempt lease reconciled and reclaimed"
          : "Factory attempt lease claimed",
      metadata: {
        leaseId: args.leaseId,
        expiresAt: decision.lease.expiresAt,
        workerId: decision.lease.workerId,
        workerSessionId: decision.lease.workerSessionId,
        workerGeneration: decision.lease.workerGeneration,
        executionManifestDigest: run.executionManifestDigest,
        executionProfile: executionProfileEvidence(run),
      },
    });
    // A resumed own lease already recorded this selection; re-upserting it would rewrite history.
    if (!resumedOwnLease) await recordTraceObservation(ctx, await ensureAttemptTrace(ctx, run), {
      idempotencyKey: `executor-selection:${run.runId}:${args.leaseId}`,
      type: "EVENT",
      name: "Executor selected",
      startedAt: Date.now(),
      endedAt: Date.now(),
      status: "SUCCESS",
      input: {
        adapter: run.executorAdapter,
        version: run.executorVersion,
        provider: routeSnapshot?.provider,
        model: routeSnapshot?.modelId,
        environment: run.executionEnvironment,
        allowedTools: run.allowedTools,
        executionManifestDigest: run.executionManifestDigest,
        executionProfile: executionProfileEvidence(run),
      },
      output: {
        ownerId: args.ownerId,
        leaseId: args.leaseId,
        workerId: decision.lease.workerId,
        workerSessionId: decision.lease.workerSessionId,
        workerGeneration: decision.lease.workerGeneration,
      },
      metadata: { configurationSnapshot: true, secretValuesIncluded: false },
    });
    // Event-driven lost-lease sweep: one check at expiry (rescheduled only if renewed), so an
    // Attempt whose worker never returns is still closed. No polling and no cron.
    if (!resumedOwnLease) await armLeaseSweep(ctx, run._id, decision.lease);
    return {
      claimed: true as const,
      reclaimed: decision.reclaimed,
      previousLease: publicationCheckpoint
        ? (run.checkpointLease ?? run.lease)?.leaseId !== decision.lease.leaseId ? (run.checkpointLease ?? run.lease) : undefined
        : decision.reclaimed ? run.lease : undefined,
      workflowRunId: run._id,
      runId: run.runId,
      lease: decision.lease,
      parentTaskId: run.parentTaskId,
      executionProfileId: run.executionProfileId,
      executionProfileDigest: run.executionProfileDigest,
      projectId: run.projectId,
      repositoryId: repository._id,
      repository: repository.repository,
      repositoryMode: localRepositoryAdmission?.admission.mode,
      localRepositoryAdmission: localRepositoryAdmission ? {
        digest: localRepositoryAdmission.digest,
        root: localRepositoryAdmission.admission.root,
        baselineCommit: localRepositoryAdmission.admission.baselineCommit,
        publicationAuthority: localRepositoryAdmission.admission.publicationAuthority,
        productionAuthority: localRepositoryAdmission.admission.productionAuthority,
      } : undefined,
      providerRepositoryId: repository.providerRepositoryId,
      defaultBranch: repository.defaultBranch,
      workOrderId: run.workOrderId,
      branch: run.branch,
      worktree: run.worktree,
      checkoutRoot: host.checkoutRoot,
      installation: installation ? {
        installationId: installation.installationId,
        appId: installation.appId,
      } : undefined,
      model: routeSnapshot?.modelId,
      executorAdapter: run.executorAdapter,
      executorVersion: run.executorVersion,
      executionManifest: run.executionManifest,
      executionManifestDigest: run.executionManifestDigest,
      executionProfile: executionProfile ? executionProfileEvidence(run) : undefined,
      publicationCheckpoint,
      attemptPurpose: run.attemptPurpose ?? "IMPLEMENTATION",
      verificationSubject: run.verificationAttemptBinding?.verificationSubject,
      verificationPlan: run.attemptPurpose === "VERIFICATION"
        ? (await ctx.db.query("verificationRuns").withIndex("by_run", (q: any) => q.eq("workflowRunId", run._id)).first())?.verificationPlan
        : undefined,
      sourceWorktree: run.attemptPurpose === "VERIFICATION" && run.verificationAttemptBinding?.sourceAttemptId
        ? verificationSourceAttempt?.worktree
        : undefined,
      sourceRevision: verificationSourceAttempt?.executionBaseSha,
      localCandidateRecovery: run.metadata?.localCandidateRecovery,
    };
  },
});

export const authorizePublicationInternal = internalMutation({
  args: {
    workflowRunId: v.id("workflowRuns"),
    leaseId: v.string(),
    ownerId: v.string(),
    candidateRevision: v.string(),
    workerId: v.optional(v.string()),
    workerSessionId: v.optional(v.string()),
    workerGeneration: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const run = await ctx.db.get(args.workflowRunId);
    if (!run || (!factoryAttemptMutationIsAuthorized(run) || !!await capabilityWorkRestriction(ctx, run))
      || !activeLeaseMatches({
        lease: run.lease,
        leaseId: args.leaseId,
        ownerId: args.ownerId,
        worker: mutationWorkerIdentity(args),
        now,
      })
      || !await factoryLeaseRegistrationIsCurrent(ctx, run)) {
      throw new Error("Factory publication authorization requires the active matching lease.");
    }
    const repository = run.repositoryId ? await ctx.db.get(run.repositoryId) : null;
    assertRepositoryPublicationAllowed(repository);
    if (!run.workOrderId) throw new Error("Factory publication requires a WorkOrder-bound Attempt.");
    const workOrder = await ctx.db.get(run.workOrderId);
    if (!workOrder || workOrder.currentExecutionRunId !== run._id
      || workOrder.currentRevisionNumber !== run.workOrderRevisionNumber) {
      throw new Error("Factory publication WorkOrder authority changed before publication.");
    }
    const recoveryPublication = Boolean(run.metadata?.localCandidateRecovery)
      ? await validateReadOnlyCandidateRecovery(ctx, run)
      : false;
    if (recoveryPublication
      && args.candidateRevision !== run.metadata.localCandidateRecovery.sourceCandidateSha) {
      throw new Error("Recovery publication candidate differs from the exact durable source checkpoint.");
    }
    if (!recoveryPublication && workOrder.verificationContract?.schemaVersion === 2
      && workOrder.verificationContract.enforcementMode === "ENFORCED") {
      const current = await getCurrentVerificationRoutingOutcome(ctx, workOrder, now, "PREPUBLICATION");
      if (run.verificationSubject?.version !== 2 || !current.eligible || current.sourceAttemptId !== String(run._id)
        || current.candidateRevision !== args.candidateRevision
        || current.verificationReceiptId !== String(run.factoryContinuation?.resolvedVerificationReceiptId ?? "")) {
        throw new Error("Policy-v2 publication requires current independent pre-publication evidence and exact human review.");
      }
    }
    const revisionNumber = workOrder.currentRevisionNumber ?? 1;
    let continuation = run.factoryContinuation;
    let approval: any = null;
    let sourceReceipt: any = null;
    let resolvedReceipt: any = null;
    const [approvals, latestReceipt] = await Promise.all([
      ctx.db.query("approvalDecisions")
        .withIndex("by_work_order_revision", (q) => q
          .eq("workOrderId", workOrder._id)
          .eq("workOrderRevisionNumber", revisionNumber))
        .collect(),
      ctx.db.query("verificationReceipts")
        .withIndex("by_work_order_scope", (q) => q.eq("workOrderId", workOrder._id).eq("receiptScope", "WORK_ORDER"))
        .order("desc")
        .first(),
    ]);
    if (recoveryPublication) {
      const recovery = run.metadata.localCandidateRecovery;
      if (recovery.publicationPermitId) {
        throw new Error("Recovery publication permit has already been consumed.");
      }
      const approvalsByType = latestApprovalByType(approvals as any[]);
      const required = requiredApprovalTypes({
        riskLevel: workOrder.riskLevel as any,
        requiredApprovals: workOrder.requiredApprovals,
        isMutating: workOrder.isMutating,
      });
      const approved = required.map((approvalType) => approvalsByType.get(approvalType) as any);
      const missingApproval = approved.find((candidate) => !candidate
        || candidate.workOrderRevisionNumber !== revisionNumber
        || !isApprovalUsable(candidate, now));
      if (missingApproval || approved.length !== required.length) {
        throw new Error("Required approval changed before recovery publication.");
      }
      const publicationValidUntil = Math.min(
        run.lease?.expiresAt ?? now,
        ...approved.map((candidate) => candidate.expiresAt).filter((value): value is number => typeof value === "number"),
      );
      if (publicationValidUntil <= now + PUBLICATION_SAFETY_WINDOW_MS) {
        throw new Error("Recovery publication authority expires too soon for a safe provider write.");
      }
      const publicationPermitId = `factory-recovery-publication:${run.runId}:${args.leaseId}:${now}`;
      await ctx.db.patch(run._id, {
        metadata: { ...run.metadata, localCandidateRecovery: { ...recovery,
          publicationPermitId, publicationPermitLeaseId: args.leaseId,
          publicationAuthorizedAt: now, publicationValidUntil } },
      });
      await insertEvent(ctx, run, {
        idempotencyKey: `${publicationPermitId}:event`,
        eventType: "COMMAND_APPROVED",
        workflowStep: "pull-request-publication",
        actor: `service:${args.ownerId}`,
        status: "APPROVED",
        startedAt: now,
        commandSummary: `Single-use recovery publication permit consumed for ${args.candidateRevision.slice(0, 12)}`,
        metadata: { publicationPermitId, candidateRevision: args.candidateRevision,
          sourceAttemptId: recovery.sourceAttemptId, sourceTreeSha: recovery.sourceTreeSha,
          structuredResultArtifactId: recovery.structuredResultArtifactId, validUntil: publicationValidUntil },
      });
      return { authorized: true as const, publicationPermitId, candidateRevision: args.candidateRevision, validUntil: publicationValidUntil };
    }
    if (continuation) {
      if (continuation.status !== "READY_TO_PUBLISH" || continuation.candidateRevision !== args.candidateRevision) {
        throw new Error("Factory publication checkpoint is not ready for authorization.");
      }
      [approval, sourceReceipt, resolvedReceipt] = await Promise.all([
        continuation.approvalDecisionId ? ctx.db.get(continuation.approvalDecisionId) : null,
        ctx.db.get(continuation.verificationReceiptId),
        continuation.resolvedVerificationReceiptId ? ctx.db.get(continuation.resolvedVerificationReceiptId) : null,
      ]);
      const validation = validatePublishContinuation({
        run: run as any,
        workOrderRevisionNumber: revisionNumber,
        approval,
        sourceReceipt,
        resolvedReceipt,
        now,
      });
      if (!validation.ok) throw new Error(`Factory publication authority is invalid (${validation.reason}).`);
    } else {
      resolvedReceipt = latestReceipt;
      sourceReceipt = latestReceipt;
      if (!resolvedReceipt
        || resolvedReceipt.workflowRunId !== run._id
        || resolvedReceipt.workOrderRevisionNumber !== revisionNumber
        || resolvedReceipt.status !== "PASSED"
        || resolvedReceipt.verdict !== "VERIFIED"
        || resolvedReceipt.candidateRevision !== args.candidateRevision
        || typeof resolvedReceipt.validUntil !== "number") {
        throw new Error("Factory publication requires a current VERIFIED receipt for the exact candidate.");
      }
      continuation = {
        status: "READY_TO_PUBLISH" as const,
        verificationRunId: resolvedReceipt.verificationRunId,
        verificationReceiptId: resolvedReceipt._id,
        resolvedVerificationReceiptId: resolvedReceipt._id,
        workOrderRevisionNumber: revisionNumber,
        sourceRevision: resolvedReceipt.sourceRevision,
        candidateRevision: resolvedReceipt.candidateRevision,
        pausedAt: now,
      };
    }
    const approvalsByType = latestApprovalByType(approvals as any[]);
    const missingApproval = requiredApprovalTypes({
      riskLevel: workOrder.riskLevel as any,
      requiredApprovals: workOrder.requiredApprovals,
      isMutating: workOrder.isMutating,
    }).find((approvalType) => {
      const candidate = approvalsByType.get(approvalType) as any;
      return !candidate
        || candidate.workOrderRevisionNumber !== revisionNumber
        || !isApprovalUsable(candidate, now);
    });
    if (missingApproval) throw new Error(`Required approval ${missingApproval} changed before publication.`);
    const expiries = [approval?.expiresAt, resolvedReceipt?.validUntil]
      .filter((value): value is number => typeof value === "number");
    if (expiries.length === 0) throw new Error("Factory publication authority has no bounded validity window.");
    const publicationValidUntil = Math.min(...expiries, ...(run.verificationSubject?.version === 2 ? [run.lease?.expiresAt ?? now] : []));
    if (publicationValidUntil <= now + PUBLICATION_SAFETY_WINDOW_MS) {
      throw new Error("Factory publication authority expires too soon for a safe provider write.");
    }
    const publicationPermitId = `factory-publication:${run.runId}:${args.leaseId}:${now}`;
    await ctx.db.patch(run._id, {
      factoryContinuation: {
        ...continuation,
        status: "PUBLICATION_AUTHORIZED",
        publicationPermitId,
        publicationPermitLeaseId: args.leaseId,
        publicationAuthorizedAt: now,
        publicationValidUntil,
      },
    });
    await insertEvent(ctx, run, {
      idempotencyKey: `${publicationPermitId}:event`,
      eventType: "COMMAND_APPROVED",
      workflowStep: "pull-request-publication",
      actor: `service:${args.ownerId}`,
      status: "APPROVED",
      startedAt: now,
      commandSummary: `Publication permit consumed for ${args.candidateRevision.slice(0, 12)}`,
      metadata: { publicationPermitId, candidateRevision: args.candidateRevision, validUntil: publicationValidUntil },
    });
    return { authorized: true as const, publicationPermitId, candidateRevision: args.candidateRevision, validUntil: publicationValidUntil };
  },
});

export const renewInternal = serviceInternalMutation(["attempts.renew", "verification:renew"])({
  args: {
    workflowRunId: v.id("workflowRuns"),
    leaseId: v.string(),
    ownerId: v.string(),
    leaseDurationMs: v.number(),
    requiredAttemptPurpose: v.optional(v.union(v.literal("IMPLEMENTATION"), v.literal("VERIFICATION"))),
    workerId: v.optional(v.string()),
    workerSessionId: v.optional(v.string()),
    workerGeneration: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.workflowRunId);
    if (run && args.requiredAttemptPurpose && (run.attemptPurpose ?? "IMPLEMENTATION") !== args.requiredAttemptPurpose) {
      return { renewed: false as const, reason: "attempt-purpose-mismatch" };
    }
    if (!run || (!factoryAttemptMutationIsAuthorized(run) || !!await capabilityWorkRestriction(ctx, run))) {
      return { renewed: false as const, reason: run?.cancellationRequestedAt ? "cancellation-requested" : "attempt-not-running" };
    }
    if (!await factoryLeaseRegistrationIsCurrent(ctx, run)) {
      return { renewed: false as const, reason: "worker-registration-stale" };
    }
    if ((run.executionManifest as any)?.version === "factory-execution-manifest/v4") {
      const issues = await offlineAttemptAuthorityIssues(ctx, run, args, Date.now());
      if (issues.length) return { renewed: false as const, reason: issues.join(",") };
    }
    const result = renewAttemptLease({
      lease: run.lease,
      leaseId: args.leaseId,
      ownerId: args.ownerId,
      worker: mutationWorkerIdentity(args),
      leaseDurationMs: args.leaseDurationMs,
      now: Date.now(),
    });
    if (!result.ok) return { renewed: false as const, reason: result.reason };
    await ctx.db.patch(run._id, {
      lease: result.lease,
      executionHeartbeatAt: result.lease.heartbeatAt,
      executionLeaseExpiresAt: result.lease.expiresAt,
    });
    return { renewed: true as const, lease: result.lease };
  },
});


export const reportInternal = serviceInternalMutation(["attempts.report"])({
  args: {
    workflowRunId: v.id("workflowRuns"),
    leaseId: v.string(),
    ownerId: v.string(),
    workerId: v.optional(v.string()),
    workerSessionId: v.optional(v.string()),
    workerGeneration: v.optional(v.number()),
    packet: v.any(),
  },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.workflowRunId);
    // Worker-authored reports cannot impersonate server-authored lease or
    // validated response records, including records belonging to other runs.
    for (const artifact of Array.isArray(args.packet?.artifacts) ? args.packet.artifacts : []) {
      if (String(artifact?.idempotencyKey ?? "").endsWith(":offline-response")
        || artifact?.metadata?.schema === "factory-offline-attempt-evidence/v1") {
        throw new Error("Offline response records require dedicated validated ingestion.");
      }
    }
    for (const event of Array.isArray(args.packet?.events) ? args.packet.events : []) {
      if (String(event?.idempotencyKey ?? "").startsWith("factory-lease:")) {
        throw new Error("Factory lease events are server-authored records.");
      }
    }
    if (run && (run.executionManifest as any)?.version === "factory-execution-manifest/v4"
      && args.packet?.offlineExecution !== undefined) {
      // This endpoint already authenticates the scoped service. An immutable
      // claim event additionally binds its historical lease, even after expiry.
      if ((run.attemptPurpose ?? "IMPLEMENTATION") !== "IMPLEMENTATION"
        || run.factoryPurpose !== "SOFTWARE"
        || run.executionManifest?.causation?.factoryPurpose !== "SOFTWARE"
        || Object.keys(args.packet).join(",") !== "offlineExecution" || !mutationWorkerIdentity(args)) {
        throw new Error("Offline evidence retention requires an evidence-only packet and complete worker identity.");
      }
      const claimEvent = await ctx.db.query("runEvents")
        .withIndex("by_idempotency", q => q.eq("idempotencyKey", `factory-lease:${run.runId}:${args.leaseId}:claimed`)).first();
      const claimed = claimEvent?.metadata as any;
      if (!claimEvent || claimEvent.workflowRunId !== run._id || claimEvent.projectId !== run.projectId
        || claimEvent.tenantId !== run.tenantId || claimEvent.actor !== `service:${args.ownerId}`
        || !["CHECKPOINT_CREATED", "RUN_RESUMED"].includes(claimEvent.eventType)
        || claimed?.leaseId !== args.leaseId || claimed.workerId !== args.workerId
        || claimed.workerSessionId !== args.workerSessionId || claimed.workerGeneration !== args.workerGeneration
        || claimed.executionManifestDigest !== run.executionManifestDigest) {
        throw new Error("Offline evidence does not belong to an authenticated historical Attempt claim.");
      }
      const request = canonicalIsolatedInvocation({ ...run, executionManifest: run.executionManifest, _id: String(run._id), workOrderId: String(run.workOrderId),
        parentTaskId: String(run.parentTaskId), executionProfileId: String(run.executionProfileId),
        executionProfileDigest: run.executionProfileDigest!, executionManifestDigest: run.executionManifestDigest!,
        lease: { leaseId: args.leaseId, ownerId: args.ownerId, workerId: args.workerId!,
          workerSessionId: args.workerSessionId!, workerGeneration: args.workerGeneration! } });
      const parsed = validateOfflineAttemptEvidence(args.packet.offlineExecution, request);
      const idempotencyKey = `factory:${run.runId}:${args.leaseId}:offline-response`;
      const existing = await ctx.db.query("runArtifacts").withIndex("by_idempotency", q => q.eq("idempotencyKey", idempotencyKey)).first();
      if (existing) {
        validateStoredOfflineResponse(existing, request, run, args);
        if (existing.workflowRunId !== run._id || existing.contentHash !== parsed.packetDigest) {
          throw new Error("Conflicting offline completion replay.");
        }
        return { retained: true, duplicate: true, authoritative: false, artifactId: existing._id };
      }
      const issues = await offlineAttemptAuthorityIssues(ctx, run, args, Date.now());
      const capabilityRestriction = await capabilityWorkRestriction(ctx, run);
      if (capabilityRestriction) issues.push(capabilityRestriction);
      if (!await factoryLeaseRegistrationIsCurrent(ctx, run)) issues.push("WORKER_REGISTRATION_NOT_CURRENT");
      const artifactId = await ctx.db.insert("runArtifacts", {
        tenantId: run.tenantId, projectId: run.projectId, missionId: run.missionId,
        workOrderId: run.workOrderId, workflowRunId: run._id, idempotencyKey,
        artifactType: "STRUCTURED_OUTPUT", name: "Offline runtime response",
        description: issues.length ? "Retained response from a stale or fenced Attempt; no completion authority." : "Captured deterministic runtime response; independent candidate verification required.",
        contentHash: parsed.packetDigest, producer: `service:${args.ownerId}`, createdAt: Date.now(),
        metadata: { schema: "factory-offline-attempt-evidence/v1", evidenceOrigin: "CONTROL_FIXTURE", authority: "NONE",
          behavioralPass: false, leaseId: args.leaseId, workerId: args.workerId, workerSessionId: args.workerSessionId,
          workerGeneration: args.workerGeneration, executionManifestDigest: run.executionManifestDigest,
          executionProfile: executionProfileEvidence(run), disposition: issues.length ? "STALE_FENCED" : "CURRENT_AT_INGESTION",
          currentnessIssues: [...new Set(issues)], packet: args.packet.offlineExecution },
      });
      // Retention is deliberately separate from the existing candidate, verifier
      // and publication mutations. No Task, Attempt or verification state changes.
      return { retained: true, duplicate: false, authoritative: false, artifactId };
    }
    if (!run || (run.attemptPurpose ?? "IMPLEMENTATION") !== "IMPLEMENTATION" || (!factoryAttemptMutationIsAuthorized(run) || !!await capabilityWorkRestriction(ctx, run))
      || !activeLeaseMatches({
        lease: run.lease,
        leaseId: args.leaseId,
        ownerId: args.ownerId,
        worker: mutationWorkerIdentity(args),
        now: Date.now(),
      })
      || !await factoryLeaseRegistrationIsCurrent(ctx, run)) {
      throw new Error("Factory attempt report requires the active matching lease.");
    }
    if (args.packet?.interruption !== undefined) return await recordGracefulInterruption(ctx, run, args.packet);
    if ((run.executionManifest as any)?.version === "factory-execution-manifest/v4") {
      const issues = await offlineAttemptAuthorityIssues(ctx, run, args, Date.now());
      if (issues.length) throw new Error(`Offline Attempt report is not current (${issues.join(",")}).`);
      if (args.packet?.candidateReady || args.packet?.verification || args.packet?.terminal?.status === "COMPLETED") {
        const evidence = await ctx.db.query("runArtifacts")
          .withIndex("by_idempotency", q => q.eq("idempotencyKey", `factory:${run.runId}:${args.leaseId}:offline-response`)).first();
        const request = canonicalIsolatedInvocation({ ...run, _id: String(run._id) } as any);
        const retained = validateStoredOfflineResponse(evidence, request, run, args);
        if (evidence?.metadata?.disposition !== "CURRENT_AT_INGESTION" || retained.result.status !== "SUCCESS") {
          throw new Error("Offline candidate requires a retained current runtime success from this exact lease.");
        }
      }
    }
    const packet = args.packet && typeof args.packet === "object" ? args.packet : {};
    const events = Array.isArray(packet.events) ? packet.events : [];
    const artifacts = Array.isArray(packet.artifacts) ? packet.artifacts : [];
    const observations = Array.isArray(packet.observations) ? packet.observations : [];
    if (events.length > 100 || artifacts.length > 20 || observations.length > 200) {
      throw new Error("Factory attempt report exceeds packet limits.");
    }
    const profileEvidence = executionProfileEvidence(run);
    for (const item of [...events, ...artifacts, ...observations]) {
      assertReportedExecutionProfileEvidence(item?.metadata, profileEvidence);
    }
    if (containsCredentialSecret(packet.sandbox) || containsCredentialSecret(packet.credential)) {
      throw new Error("Factory attempt reports must never contain plaintext sandbox credentials.");
    }
    const sandboxPersistence = await persistSandboxPacket(ctx, run, packet, args.leaseId);
    if (artifacts.filter((artifact: any) => artifact?.artifactType === "PULL_REQUEST").length > 1) {
      throw new Error("Factory attempt report may contain only one pull-request artifact.");
    }
    for (const artifact of artifacts) {
      if (artifact?.artifactType === "PULL_REQUEST") {
        const recovery = run.metadata?.localCandidateRecovery;
        await assertFactoryPullRequestArtifact(ctx, run, artifact, {
          headSha: run.factoryContinuation?.candidateRevision ?? recovery?.sourceCandidateSha ?? artifact?.metadata?.headSha,
          sourceRevision: run.factoryContinuation?.sourceRevision ?? recovery?.sourceRevision,
        });
      }
    }

    const eventResults = [];
    for (const event of events) {
      if (!event?.idempotencyKey || !EVENT_TYPES.has(event.eventType)) throw new Error("Factory attempt event is invalid.");
      eventResults.push(await insertEvent(ctx, run, {
        ...event,
        actor: `service:${args.ownerId}`,
        metadata: {
          ...(event.metadata ?? {}),
          leaseId: args.leaseId,
          executionManifestDigest: run.executionManifestDigest,
        },
      }));
    }

    if (run.executorAdapter === "fab" && run.executorVersion === "v1") {
      await reconcileFabObservedCost(ctx, run);
    }

    const trace = await ensureAttemptTrace(ctx, run);
    const observationResults = [];
    for (const observation of observations) {
      if (!observation?.idempotencyKey || !observation?.type || !observation?.name) {
        throw new Error("Factory trace observation is invalid.");
      }
      observationResults.push(await recordTraceObservation(ctx, trace, {
        ...observation,
        metadata: {
          ...(observation.metadata ?? {}),
          ...(profileEvidence ? { executionProfile: profileEvidence } : {}),
        },
      }));
    }

    const artifactResults = [];
    for (const artifact of artifacts) {
      if (!artifact?.idempotencyKey || !artifact?.name || !ARTIFACT_TYPES.has(artifact.artifactType)) {
        throw new Error("Factory attempt artifact is invalid.");
      }
      const existing = await ctx.db.query("runArtifacts")
        .withIndex("by_idempotency", (q) => q.eq("idempotencyKey", artifact.idempotencyKey))
        .first();
      if (existing) {
        if (existing.workflowRunId !== run._id) {
          throw new Error("Factory artifact idempotency key is already bound to another Attempt.");
        }
        artifactResults.push({ artifact: existing, created: false });
        continue;
      }
      const artifactId = await ctx.db.insert("runArtifacts", {
        tenantId: run.tenantId,
        projectId: run.projectId,
        missionId: run.missionId,
        workOrderId: run.workOrderId,
        workflowRunId: run._id,
        idempotencyKey: artifact.idempotencyKey,
        artifactType: artifact.artifactType,
        name: String(artifact.name).slice(0, 200),
        description: optionalText(artifact.description, 2_000),
        repositoryPath: optionalText(artifact.repositoryPath, 1_000),
        externalLocation: optionalText(artifact.externalLocation, 2_000),
        contentHash: optionalText(artifact.contentHash, 200),
        producer: `service:${args.ownerId}`,
        retentionPolicy: optionalText(artifact.retentionPolicy, 200),
        sensitivity: optionalText(artifact.sensitivity, 100),
        automationDesign: artifact.automationDesign,
        automationOutputSnapshot: artifact.automationOutputSnapshot,
        createdAt: Date.now(),
        metadata: {
          ...(artifact.metadata ?? {}),
          leaseId: args.leaseId,
          executionManifestDigest: run.executionManifestDigest,
          ...(profileEvidence ? { executionProfile: profileEvidence } : {}),
        },
      });
      const artifactRow = await ctx.db.get(artifactId);
      artifactResults.push({ artifact: artifactRow, created: true });
      await insertEvent(ctx, run, {
        idempotencyKey: `${artifact.idempotencyKey}:event`,
        eventType: artifact.artifactType === "CHECKPOINT"
          ? "CHECKPOINT_CREATED"
          : artifact.artifactType === "PULL_REQUEST"
            ? "PULL_REQUEST_CREATED"
            : "ARTIFACT_CREATED",
        workflowStep: run.steps[run.currentStepIndex]?.stepId,
        actor: `service:${args.ownerId}`,
        status: "COMPLETED",
        commandSummary: String(artifact.name).slice(0, 500),
        evidenceArtifactIds: [artifactId],
        metadata: { artifactType: artifact.artifactType, leaseId: args.leaseId },
      });
    }

    for (const result of artifactResults) {
      if (run.verificationSubject?.version === 2 && result.artifact?.artifactType === "PULL_REQUEST") {
        const binding = await assertFactoryPullRequestArtifact(ctx, run, result.artifact, { headSha: run.verificationSubject.candidateSha });
        if (!binding) throw new Error("Pre-publication subject requires an immutable publication binding.");
        await ctx.db.patch(run._id, { subjectPublicationBinding: binding as any });
      }
    }
    if (packet.candidateReady?.version === 2) {
      if (packet.terminal || packet.verification || artifacts.some((item: any) => item.artifactType === "PULL_REQUEST")) {
        throw new Error("Pre-publication candidate checkpoint cannot include publication, inline verification or a terminal outcome.");
      }
      const candidate = await persistPrepublicationCandidate(ctx, run, packet.candidateReady, artifactResults, args.ownerId, args.leaseId);
      return { accepted: true, paused: true, candidateReady: candidate.subject };
    }
    if (packet.candidateReady && run.executionManifest?.repository?.verificationPublicationOrder === "VERIFY_BEFORE_PUBLICATION") {
      throw new Error("This Attempt requires a pre-publication candidate subject.");
    }
    const candidateReady = packet.candidateReady
      ? await persistPolicyV2CandidateReady(ctx, run, packet.candidateReady, artifactResults, args.ownerId, args.leaseId)
      : undefined;

    const verification = packet.verification
      ? await persistVerificationPacket(ctx, run, packet.verification, args.ownerId, args.leaseId)
      : undefined;

    const terminal = packet.terminal;
    if (terminal) {
      if (!["COMPLETED", "FAILED", "CANCELED"].includes(terminal.status)) {
        throw new Error("Factory attempt terminal status is invalid.");
      }
      const recoveryPermit = run.metadata?.localCandidateRecovery?.publicationPermitId
        ? run.metadata.localCandidateRecovery
        : undefined;
      if (terminal.status !== "COMPLETED" && ((run.verificationSubject?.version === 2
        && run.factoryContinuation?.status === "PUBLICATION_AUTHORIZED") || recoveryPermit)) {
        const reason = optionalText(terminal.failureReason, 2000) ?? "Publication outcome is uncertain.";
        await ctx.db.patch(run._id, { status: recoveryPermit ? "PENDING" : "PAUSED", checkpointLease: run.checkpointLease ?? run.lease, lease: undefined,
          executionPhase: "PUBLISHING", runtimeDisposition: "RECOVERABLE", runtimeDispositionReason: reason,
          runtimeReconciledAt: Date.now(), checkpointAt: Date.now(), checkpointSummary: "Publication outcome uncertain; read-only reconciliation required.",
          ...(recoveryPermit ? { metadata: { ...run.metadata, localCandidateRecovery: { ...recoveryPermit,
            reconciliationOnly: true, publicationOutcomeUnknownAt: Date.now() } } } : {}) });
        await ctx.db.patch(run.workOrderId!, { currentExecutionRunId: run._id, state: "AWAITING_VERIFICATION",
          blockingIssue: reason, requiredHumanAction: "Reconcile the exact published candidate. Recovery can inspect GitHub but cannot repeat publication.", updatedAt: Date.now() });
        await insertEvent(ctx, run, { idempotencyKey: `publication-uncertain:${run.runId}:${args.leaseId}`, eventType: "PUBLICATION_OUTCOME_UNCERTAIN",
          workflowStep: "publication", actor: `service:${args.ownerId}`, status: "FAILED", startedAt: Date.now(), errorSummary: reason,
          metadata: { publicationPermitId: run.factoryContinuation?.publicationPermitId ?? recoveryPermit?.publicationPermitId,
            recoveryPublication: Boolean(recoveryPermit), reconciliationOnly: true } });
        return { accepted: true, paused: true, publicationOutcome: "UNKNOWN" };
      }
      if (factoryExecutionManifestBackend(run.executionManifest) === "remote-sandbox") {
        const remoteFailure = terminal.status === "COMPLETED"
          ? undefined
          : normalizeRemoteFailure(terminal.remoteFailure);
        if (terminal.status === "COMPLETED" && terminal.remoteFailure !== undefined) {
          throw new Error("A completed remote Attempt cannot carry a failure classification.");
        }
        if (terminal.status !== "COMPLETED" && !remoteFailure) {
          throw new Error("A failed remote Attempt requires a typed fail-closed classification.");
        }
        const allocation = await ctx.db.query("sandboxAllocations")
          .withIndex("by_run", (q) => q.eq("workflowRunId", run._id))
          .order("desc")
          .first();
        const credentials = await ctx.db.query("sandboxCredentialGrants")
          .withIndex("by_run", (q) => q.eq("workflowRunId", run._id))
          .collect();
        const currentRun = await ctx.db.get(run._id);
        if (credentials.some((credential) => credential.state !== "REVOKED")) {
          throw new Error("Remote Factory Attempt cannot become terminal while an Attempt credential remains active.");
        }
        if (!allocation || allocation.state !== "TERMINATED" || !allocation.resourceAbsentAt || !currentRun?.sandboxTeardownVerifiedAt) {
          throw new Error("Remote Factory Attempt cannot become terminal without exact sandbox resource-absence proof.");
        }
        if (terminal.status === "COMPLETED" && (!allocation.resultDigest || !currentRun.sandboxResultDigest)) {
          throw new Error("Remote Factory Attempt cannot complete without a validated sandbox result digest.");
        }
      }
      const reportedArtifacts = artifactResults.map((result: any) => result.artifact);
      const pullRequestArtifact = reportedArtifacts.find((artifact: any) => artifact?.artifactType === "PULL_REQUEST")
        ?? await ctx.db.query("runArtifacts")
          .withIndex("by_run_type", (q) => q.eq("workflowRunId", run._id).eq("artifactType", "PULL_REQUEST"))
          .first();
      const codeDiffArtifact = reportedArtifacts.find((artifact: any) => artifact?.artifactType === "CODE_DIFF")
        ?? await ctx.db.query("runArtifacts")
          .withIndex("by_run_type", (q) => q.eq("workflowRunId", run._id).eq("artifactType", "CODE_DIFF"))
          .first();
      const exactGateReceipt = run.workOrderId
        ? await ctx.db.query("verificationReceipts")
          .withIndex("by_run", (q) => q.eq("workflowRunId", run._id))
          .filter((q) => q.eq(q.field("receiptScope"), "WORK_ORDER"))
          .order("desc")
          .first()
        : null;
      if (pullRequestArtifact) {
        await assertFactoryPullRequestArtifact(ctx, run, pullRequestArtifact, {
          headSha: exactGateReceipt?.candidateRevision
            ?? run.factoryContinuation?.candidateRevision
            ?? pullRequestArtifact.metadata?.headSha,
          sourceRevision: exactGateReceipt?.sourceRevision ?? run.factoryContinuation?.sourceRevision,
        });
      }
      const localCandidate = candidateReady?.subject?.kind === "GIT_CANDIDATE"
        && candidateReady.subject.provider === "LOCAL_GIT";
      if (terminal.status === "COMPLETED" && run.isMutating !== false) {
        if (!pullRequestArtifact && !localCandidate) throw new Error("A mutating Factory attempt cannot complete without a pull-request artifact or an immutable local candidate.");
      }
      if (terminal.status === "COMPLETED" && run.workOrderId) {
        const workOrder = await ctx.db.get(run.workOrderId);
        if (workOrder?.verificationContract?.enforcementMode === "ENFORCED") {
          if (workOrder.verificationContract.schemaVersion === 2) {
            const source = candidateReady?.run ?? await ctx.db.get(run._id);
            if ((source?.attemptPurpose ?? "IMPLEMENTATION") !== "IMPLEMENTATION"
              || !source?.candidateReadyAt || !source.verificationSubject) {
              throw new Error("An enforced policy-v2 source Attempt cannot complete before exact candidate publication and CANDIDATE_READY.");
            }
            if (source.verificationSubject.version === 2 && !source.subjectPublicationBinding) {
              throw new Error("Completed pre-publication candidate requires a consumed permit bound to the actual PR.");
            }
          } else {
          const latestReceipt = await ctx.db
            .query("verificationReceipts")
            .withIndex("by_work_order_scope", (q) => q.eq("workOrderId", workOrder._id).eq("receiptScope", "WORK_ORDER"))
            .order("desc")
            .first();
          if (!latestReceipt || latestReceipt.workflowRunId !== run._id || latestReceipt.verdict !== "VERIFIED") {
            throw new Error("An enforced Factory attempt cannot complete without a VERIFIED Work Order receipt from the current run.");
          }
          if (run.factoryContinuation?.status === "PUBLICATION_AUTHORIZED") {
            const continuation = run.factoryContinuation;
            const pullRequestArtifact = artifactResults
              .map((result: any) => result.artifact)
              .find((artifact: any) => artifact?.artifactType === "PULL_REQUEST")
              ?? await ctx.db.query("runArtifacts")
                .withIndex("by_run_type", (q) => q.eq("workflowRunId", run._id).eq("artifactType", "PULL_REQUEST"))
                .first();
            const validation = validatePublicationPermit({
              run: run as any,
              leaseId: args.leaseId,
              candidateRevision: pullRequestArtifact?.metadata?.headSha,
              publicationPermitId: pullRequestArtifact?.metadata?.publicationPermitId,
              // Provider writes are allowed only while the permit is current. Once
              // the PR exists, terminal lineage validates the consumed immutable
              // grant even if the wall-clock validity elapsed during the request.
              requireUnexpired: false,
            });
            if (!validation.ok) throw new Error(`Human-review publication permit is invalid (${validation.reason}).`);
          } else if (run.factoryContinuation) {
            throw new Error("Human-review publication did not consume a control-plane permit.");
          }
          const pullRequestArtifact = artifactResults
            .map((result: any) => result.artifact)
            .find((artifact: any) => artifact?.artifactType === "PULL_REQUEST")
            ?? await ctx.db.query("runArtifacts")
              .withIndex("by_run_type", (q) => q.eq("workflowRunId", run._id).eq("artifactType", "PULL_REQUEST"))
              .first();
          if (pullRequestArtifact?.metadata?.headSha !== latestReceipt.candidateRevision) {
            throw new Error("Pull-request head does not match the independently verified candidate revision.");
          }
          }
        }
      }
      const completedAt = Date.now();
      const publicationLineage = deriveFactoryPublicationLineage({
        pullRequestArtifact,
        codeDiffArtifact,
        verifiedSourceRevision: exactGateReceipt?.sourceRevision,
        completedAt: terminal.status === "COMPLETED" ? completedAt : undefined,
        expectedRepositoryIdentity: terminal.status === "COMPLETED" && run.repositoryId
          ? (await ctx.db.get(run.repositoryId))?.repository
          : undefined,
      });
      if (publicationLineage.patch.executionBaseSha !== undefined) {
        publicationLineage.patch.executionBaseSha = frozenFactorySourceRevision(run, publicationLineage.patch.executionBaseSha);
      }
      if (terminal.status === "COMPLETED" && run.isMutating !== false && !localCandidate
        && (!publicationLineage.patch.headSha || !publicationLineage.patch.pullRequestUrl)) {
        throw new Error("A completed mutating Factory attempt requires durable pull-request head and URL lineage.");
      }
      const failureReason = optionalText(terminal.failureReason, 2_000);
      const remoteFailure = terminal.status === "COMPLETED"
        ? undefined
        : normalizeRemoteFailure(terminal.remoteFailure);
      const localFailureCode = terminal.status !== "COMPLETED"
        && !remoteFailure
        && terminal.failureCode === LOCAL_CANDIDATE_RECOVERY_FAILURE_CODE
        && factoryExecutionManifestBackend(run.executionManifest) === "persistent-worker"
        ? LOCAL_CANDIDATE_RECOVERY_FAILURE_CODE
        : undefined;
      const steps = terminal.status === "COMPLETED"
        ? run.steps.map((step) => ({
            ...step,
            status: step.status === "SKIPPED" ? "SKIPPED" as const : "DONE" as const,
            completedAt: step.completedAt ?? completedAt,
          }))
        : reconcileTerminalWorkflowSteps(run.steps, terminal.status, failureReason, completedAt);
      await ctx.db.patch(run._id, {
        status: terminal.status,
        completedAt,
        failureReason,
        failureClass: remoteFailure?.class,
        failureCode: remoteFailure?.code ?? localFailureCode,
        failureStage: remoteFailure?.stage,
        retryable: remoteFailure?.retryable,
        steps,
        lease: undefined,
        executionPhase: "TERMINAL",
        runtimeDisposition: terminal.status === "CANCELED"
          ? "CANCELLED"
          : terminal.status === "FAILED"
            ? "FAILED"
            : undefined,
        runtimeDispositionReason: terminal.status === "COMPLETED" ? undefined : failureReason,
        runtimeReconciledAt: terminal.status === "COMPLETED" ? undefined : completedAt,
        ...(localCandidate ? {} : publicationLineage.patch),
        factoryContinuation: run.factoryContinuation
          ? {
              ...run.factoryContinuation,
              status: terminal.status === "COMPLETED" ? "PUBLISHED" : "CLOSED",
              publishedAt: terminal.status === "COMPLETED" ? completedAt : run.factoryContinuation.publishedAt,
              closedAt: terminal.status === "COMPLETED" ? run.factoryContinuation.closedAt : completedAt,
              closureReason: terminal.status === "COMPLETED" ? run.factoryContinuation.closureReason : failureReason,
            }
          : undefined,
      });
      await insertEvent(ctx, run, {
        idempotencyKey: `factory-terminal:${run.runId}:${terminal.status}`,
        eventType: terminal.status === "COMPLETED" ? "RUN_COMPLETED" : "RUN_FAILED",
        workflowStep: run.steps[run.currentStepIndex]?.stepId,
        actor: `service:${args.ownerId}`,
        status: terminal.status,
        startedAt: run.startedAt,
        endedAt: completedAt,
        errorCategory: terminal.status === "COMPLETED" ? undefined : "FACTORY_ATTEMPT_FAILURE",
        errorSummary: failureReason,
        commandSummary: terminal.status === "COMPLETED"
          ? localCandidate
            ? "Factory attempt completed with an immutable unpublished local candidate"
            : "Factory attempt completed with review-ready pull request"
          : undefined,
        metadata: {
          leaseId: args.leaseId,
          executionManifestDigest: run.executionManifestDigest,
          remoteFailureClass: remoteFailure?.class,
          remoteFailureCode: remoteFailure?.code,
          remoteFailureStage: remoteFailure?.stage,
          remoteRetryable: remoteFailure?.retryable,
        },
      });
      await finishAttemptTrace(ctx, run, {
        status: terminal.status,
        completedAt,
        failureReason,
        output: terminal.output,
      });
      if (run.workOrderId) {
        await ctx.runMutation(internal.workOrders.syncExecutionOutcome, {
          workflowRunId: run._id,
          eventType: terminal.status === "COMPLETED" ? "RUN_COMPLETED" : terminal.status === "CANCELED" ? "RUN_CANCELED" : "RUN_FAILED",
          summary: `Factory attempt ${run.runId} ${String(terminal.status).toLowerCase()}`,
        });
        if (terminal.status === "COMPLETED") {
          const completedRun = await ctx.db.get(run._id);
          const workOrder = await ctx.db.get(run.workOrderId);
          if (completedRun && workOrder?.verificationContract?.schemaVersion === 2
            && workOrder.verificationContract.enforcementMode === "ENFORCED"
            && completedRun.attemptPurpose === "IMPLEMENTATION" && completedRun.verificationSubject?.version !== 2) {
            try {
              // A rejected schedule must not leave partial verifier records
              // while this producer-completion transaction catches its error.
              await ctx.runMutation(internal.factory.attempts.scheduleVerificationInternal, {
                sourceAttemptId: completedRun._id,
              });
            } catch (error) {
              const reason = `Independent verification dispatch is blocked: ${error instanceof Error ? error.message : String(error)}`;
              await ctx.db.patch(workOrder._id, {
                state: "AWAITING_VERIFICATION",
                currentExecutionRunId: undefined,
                verificationStatus: "PENDING",
                blockingIssue: reason,
                requiredHumanAction: "Configure and activate a current purpose-bound Verification Factory, then retry with a new bounded Attempt.",
                updatedAt: Date.now(),
              });
              await insertEvent(ctx, completedRun, {
                idempotencyKey: `verification-dispatch-blocked:${completedRun.runId}:${completedRun.verificationSubject?.digest}`,
                eventType: "VERIFICATION_BLOCKED",
                workflowStep: "independent-verification",
                actor: "service:factory-control-plane",
                status: "BLOCKED",
                startedAt: Date.now(),
                endedAt: Date.now(),
                errorSummary: reason,
                commandSummary: reason,
              });
            }
          }
        }
      }
    }
    return {
      accepted: true,
      eventCount: eventResults.length,
      observationCount: observationResults.length,
      artifactCount: artifactResults.length,
      verification,
      candidateReady,
      terminalStatus: terminal?.status,
      sandbox: sandboxPersistence,
    };
  },
});

export const reportVerificationInternal = serviceInternalMutation(["verification:report"])({
  args: {
    workflowRunId: v.id("workflowRuns"),
    leaseId: v.string(),
    ownerId: v.string(),
    workerId: v.optional(v.string()),
    workerSessionId: v.optional(v.string()),
    workerGeneration: v.optional(v.number()),
    packet: v.any(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const run = await ctx.db.get(args.workflowRunId);
    if (!run || run.attemptPurpose !== "VERIFICATION" || run.factoryPurpose !== "VERIFICATION"
      || !run.workOrderId || !run.verificationAttemptBinding || !run.factoryDefinitionVersionId) {
      throw new Error("Verification Attempt is missing its exact subject binding.");
    }
    if ((run.executionManifest as any)?.version === "factory-execution-manifest/v4"
      && args.packet?.offlineExecution !== undefined) {
      if (Object.keys(args.packet).join(",") !== "offlineExecution" || !mutationWorkerIdentity(args)) {
        throw new Error("Offline verifier retention requires an evidence-only packet and complete worker identity.");
      }
      const claimEvent = await ctx.db.query("runEvents")
        .withIndex("by_idempotency", q => q.eq("idempotencyKey", `factory-lease:${run.runId}:${args.leaseId}:claimed`)).first();
      const claimed = claimEvent?.metadata as any;
      if (!claimEvent || claimEvent.workflowRunId !== run._id || claimEvent.projectId !== run.projectId
        || claimEvent.tenantId !== run.tenantId || claimEvent.actor !== `service:${args.ownerId}`
        || !["CHECKPOINT_CREATED", "RUN_RESUMED"].includes(claimEvent.eventType)
        || claimed?.leaseId !== args.leaseId || claimed.workerId !== args.workerId
        || claimed.workerSessionId !== args.workerSessionId || claimed.workerGeneration !== args.workerGeneration
        || claimed.executionManifestDigest !== run.executionManifestDigest) {
        throw new Error("Offline verifier evidence does not belong to its authenticated historical claim.");
      }
      const request = canonicalIsolatedInvocation({
        ...run,
        executionManifest: run.executionManifest,
        _id: String(run._id),
        workOrderId: String(run.workOrderId),
        parentTaskId: String(run.parentTaskId),
        executionProfileId: String(run.executionProfileId),
        executionProfileDigest: run.executionProfileDigest!,
        executionManifestDigest: run.executionManifestDigest!,
        lease: {
          leaseId: args.leaseId,
          ownerId: args.ownerId,
          workerId: args.workerId!,
          workerSessionId: args.workerSessionId!,
          workerGeneration: args.workerGeneration!,
        },
      } as any);
      const parsed = validateOfflineAttemptEvidence(args.packet.offlineExecution, request);
      const idempotencyKey = `factory:${run.runId}:${args.leaseId}:offline-response`;
      const existing = await ctx.db.query("runArtifacts").withIndex("by_idempotency", q => q.eq("idempotencyKey", idempotencyKey)).first();
      if (existing) {
        validateStoredOfflineResponse(existing, request, run, args);
        if (existing.workflowRunId !== run._id || existing.contentHash !== parsed.packetDigest) {
          throw new Error("Conflicting offline verifier response replay.");
        }
        return { retained: true, duplicate: true, authoritative: false, artifactId: existing._id };
      }
      const issues = await offlineAttemptAuthorityIssues(ctx, run, args, now);
      const capabilityRestriction = await capabilityWorkRestriction(ctx, run);
      if (capabilityRestriction) issues.push(capabilityRestriction);
      if (!await factoryLeaseRegistrationIsCurrent(ctx, run)) issues.push("WORKER_REGISTRATION_NOT_CURRENT");
      const artifactId = await ctx.db.insert("runArtifacts", {
        tenantId: run.tenantId, projectId: run.projectId, missionId: run.missionId,
        workOrderId: run.workOrderId, workflowRunId: run._id, idempotencyKey,
        artifactType: "STRUCTURED_OUTPUT", name: "Offline verifier runtime response",
        description: issues.length ? "Retained verifier response from a stale or fenced Attempt; no result authority."
          : "Captured deterministic verifier response; canonical result mapping remains separate.",
        contentHash: parsed.packetDigest, producer: `service:${args.ownerId}`, createdAt: now,
        metadata: { schema: "factory-offline-attempt-evidence/v1", evidenceOrigin: "CONTROL_FIXTURE", authority: "NONE",
          behavioralPass: false, leaseId: args.leaseId, workerId: args.workerId, workerSessionId: args.workerSessionId,
          workerGeneration: args.workerGeneration, executionManifestDigest: run.executionManifestDigest,
          executionProfile: executionProfileEvidence(run), disposition: issues.length ? "STALE_FENCED" : "CURRENT_AT_INGESTION",
          currentnessIssues: [...new Set(issues)], packet: args.packet.offlineExecution },
      });
      return { retained: true, duplicate: false, authoritative: false, artifactId };
    }
    if ((!factoryAttemptMutationIsAuthorized(run) || !!await capabilityWorkRestriction(ctx, run))
      || !activeLeaseMatches({
        lease: run.lease,
        leaseId: args.leaseId,
        ownerId: args.ownerId,
        worker: mutationWorkerIdentity(args),
        now,
      })
      || !await factoryLeaseRegistrationIsCurrent(ctx, run)) {
      throw new Error("Verification report requires the active matching Verification Attempt lease.");
    }
    if (args.packet?.interruption !== undefined) return await recordGracefulInterruption(ctx, run, args.packet);
    if ((run.executionManifest as any)?.version === "factory-execution-manifest/v4") {
      const issues = await offlineAttemptAuthorityIssues(ctx, run, args, now);
      if (issues.length) throw new Error(`Offline verifier authority is not current (${issues.join(",")}).`);
      const completed = args.packet?.terminal?.status === "COMPLETED";
      if (completed ? (!args.packet.offlineVerification || !args.packet.isolation
        || Object.keys(args.packet).some(key => !["terminal", "offlineVerification", "isolation"].includes(key)))
        : (!["FAILED", "CANCELED"].includes(args.packet?.terminal?.status)
          || Object.keys(args.packet).some(key => key !== "terminal"))) {
        throw new Error("Offline verifier reports require an exact typed result or terminal-only failure.");
      }
    }
    const [workOrder, sourceAttempt, verificationRun, factoryVersion] = await Promise.all([
      ctx.db.get(run.workOrderId),
      ctx.db.get(run.verificationAttemptBinding.sourceAttemptId),
      ctx.db.query("verificationRuns").withIndex("by_run", (q: any) => q.eq("workflowRunId", run._id)).first(),
      ctx.db.get(run.factoryDefinitionVersionId),
    ]);
    if (!workOrder || workOrder.verificationContract?.schemaVersion !== 2
      || workOrder.verificationContract.enforcementMode !== "ENFORCED"
      || !sourceAttempt || !verificationRun?.verificationPlan || !factoryVersion) {
      throw new Error("Verification report is not bound to a complete enforced policy-v2 contract.");
    }
    const profileEvidence = executionProfileEvidence(run);
    const terminal = args.packet?.terminal;
    if (!terminal || !["COMPLETED", "FAILED", "CANCELED"].includes(terminal.status)) {
      throw new Error("Verification report requires a terminal lifecycle status.");
    }
    if (terminal.status !== "COMPLETED") {
      const failureReason = optionalText(terminal.failureReason, 2_000) ?? `Verification execution ${String(terminal.status).toLowerCase()}.`;
      const subject = run.verificationAttemptBinding.verificationSubject;
      const candidateRevision = subject.kind === "GIT_CANDIDATE"
        ? subject.candidateSha
        : subject.outputSnapshotContentHash;
      const failureEvidenceId = await ctx.db.insert("evidenceEnvelopes", {
        tenantId: run.tenantId,
        projectId: run.projectId,
        missionId: run.missionId,
        workOrderId: workOrder._id,
        workflowRunId: run._id,
        verificationRunId: verificationRun._id,
        sourceAttemptId: sourceAttempt._id,
        verificationAttemptId: run._id,
        verificationSubjectId: verificationRun.verificationSubjectId,
        verificationSubjectDigest: verificationRun.verificationSubjectDigest,
        verificationContractDigest: verificationRun.verificationContractDigest,
        verificationPlanId: verificationRun.verificationPlanId,
        verificationPlanDigest: verificationRun.verificationPlanDigest,
        workOrderRevisionNumber: workOrder.currentRevisionNumber ?? 1,
        idempotencyKey: `policy-v2-verification-failure:${String(run._id)}:${terminal.status}`,
        evidenceKey: `verification-execution:${String(run._id)}:${terminal.status}`,
        checkId: "verification-execution",
        category: "POLICY_RESULT",
        result: "ERROR",
        summary: failureReason,
        acceptanceCriterionIds: [],
        requirementIds: [],
        requiredRiskIds: [],
        discoveredRiskIds: [],
        requiredEvidenceIds: [],
        producer: {
          actorType: "SERVICE",
          actorId: args.ownerId,
          role: "VERIFICATION_FACTORY",
          independent: false,
          factoryPurpose: "VERIFICATION",
          factoryDefinitionId: factoryVersion.factoryDefinitionId,
          factoryDefinitionVersionId: factoryVersion._id,
          attemptId: run._id,
          executorInvocationId: run.executorInvocationId,
          executorAdapter: run.executorAdapter,
        },
        artifactIds: [],
        artifactReferences: [],
        sourceRevision: sourceAttempt.executionBaseSha ?? "unknown",
        candidateRevision,
        provenance: (run.executionManifest as any)?.version === "factory-execution-manifest/v4" ? "SYNTHETIC" : "LIVE",
        recordedAt: now,
        metadata: {
          serverPersistedFailure: true,
          ...((run.executionManifest as any)?.version === "factory-execution-manifest/v4"
            ? { evidenceOrigin: "CONTROL_FIXTURE", behavioralPass: false, authority: "NONE" } : {}),
          terminalStatus: terminal.status,
          ...(profileEvidence ? { executionProfile: profileEvidence } : {}),
        },
      });
      await ctx.db.patch(verificationRun._id, {
        status: terminal.status,
        failedAt: terminal.status === "FAILED" ? now : undefined,
        canceledAt: terminal.status === "CANCELED" ? now : undefined,
        completedAt: now,
        durationMs: Math.max(0, now - verificationRun.startedAt),
        verdict: undefined,
        verdictReasons: [failureReason],
      });
      await ctx.db.patch(run._id, {
        status: terminal.status,
        completedAt: now,
        failureReason,
        lease: undefined,
        executionPhase: "TERMINAL",
        steps: reconcileTerminalWorkflowSteps(run.steps, terminal.status, failureReason, now),
        metadata: { ...(run.metadata ?? {}), verificationSupersededAt: now },
      });
      await insertEvent(ctx, run, {
        idempotencyKey: `verification-terminal:${run.runId}:${terminal.status}`,
        eventType: "VERIFICATION_EXECUTION_FAILED",
        workflowStep: "independent-verification",
        actor: `service:${args.ownerId}`,
        status: terminal.status,
        startedAt: run.startedAt,
        endedAt: now,
        errorSummary: failureReason,
        commandSummary: failureReason,
        evidenceEnvelopeIds: [failureEvidenceId],
      });
      await finishAttemptTrace(ctx, run, { status: terminal.status, completedAt: now, failureReason });
      await ctx.runMutation(internal.workOrders.syncExecutionOutcome, {
        workflowRunId: run._id,
        eventType: terminal.status === "CANCELED" ? "RUN_CANCELED" : "RUN_FAILED",
        summary: failureReason,
      });
      if (sourceAttempt.verificationSubject?.version === 2 && sourceAttempt.status === "PAUSED"
        && sourceAttempt.executionPhase === "AWAITING_VERIFICATION" && workOrder.currentExecutionRunId === run._id) {
        // Preserve the candidate for the existing explicit verifier retry action.
        await ctx.db.patch(workOrder._id, { currentExecutionRunId: sourceAttempt._id, state: "AWAITING_VERIFICATION",
          blockingIssue: failureReason, requiredHumanAction: "Review the failed Verification Attempt and retry verification for this exact candidate.", updatedAt: now });
      }
      return { accepted: true, terminalStatus: terminal.status, verdict: null };
    }
    const offlineResult = (run.executionManifest as any)?.version === "factory-execution-manifest/v4";
    let packet = args.packet.verification;
    let retainedOffline: ReturnType<typeof validateOfflineAttemptEvidence> | undefined;
    let retainedOfflineArtifact: any;
    if (offlineResult) {
      retainedOfflineArtifact = await ctx.db.query("runArtifacts")
        .withIndex("by_idempotency", (q: any) => q.eq("idempotencyKey", `factory:${run.runId}:${args.leaseId}:offline-response`)).first();
      retainedOffline = validateStoredOfflineResponse(retainedOfflineArtifact,
        canonicalIsolatedInvocation({ ...run, _id: String(run._id) } as any), run, args);
      if (retainedOfflineArtifact.metadata.disposition !== "CURRENT_AT_INGESTION"
        || args.packet.isolation?.mode !== "ISOLATED_CONTAINER"
        || args.packet.isolation?.sandboxId !== `docker:${retainedOffline.evidence.container?.id}`) {
        throw new Error("Offline verifier isolation does not match its current retained resource identity.");
      }
      packet = await mapOfflineVerification({ retained: retainedOffline, packet: args.packet.offlineVerification,
        workOrder, run, sourceAttempt, verificationRun, now });
      for (const check of packet.checks) for (const draft of check.evidence ?? []) {
        draft.metadata = { ...draft.metadata, evidenceOrigin: "CONTROL_FIXTURE", authority: "NONE", behavioralPass: false,
          ...(profileEvidence ? { executionProfile: profileEvidence } : {}) };
      }
    }
    const isolation = args.packet.isolation;
    if (isolation?.mode === "ISOLATED_CONTAINER" && (run.executionManifest as any)?.version !== "factory-execution-manifest/v4") {
      throw new Error("Isolated verifier evidence requires its exact admitted offline execution manifest.");
    }
    if (!packet || !Array.isArray(packet.checks) || !isolation) {
      throw new Error("Completed Verification Attempt requires exact check evidence and an isolation attestation.");
    }
    // Validated before any write. Offline reports cannot carry it (exact key set above).
    const candidateDefects = candidateHygieneDefects(args.packet.candidateHygiene);
    if (workOrder.currentRevisionNumber !== sourceAttempt.workOrderRevisionNumber
      || workOrder.currentExecutionRunId !== run._id || !candidateSourceCanBeVerified(sourceAttempt)) {
      throw new Error("Verification result no longer belongs to the current candidate Attempt.");
    }
    frozenFactorySourceRevision(sourceAttempt, sourceAttempt.executionBaseSha);
    const producerAttempt = await resolveVerificationCandidateProducerAttempt(ctx, sourceAttempt);
    const definition = await ctx.db.get(factoryVersion.factoryDefinitionId);
    if (!definition || definition.purpose !== "VERIFICATION") {
      throw new Error("Verification Attempt Factory definition is not purpose-bound to VERIFICATION.");
    }
    const expected = {
      workOrderId: String(workOrder._id),
      workOrderRevisionNumber: workOrder.currentRevisionNumber ?? 1,
      verificationContractDigest: workOrder.verificationContractDigest,
      sourceAttemptId: String(sourceAttempt._id),
      verificationSubjectDigest: run.verificationAttemptBinding.verificationSubjectDigest,
      verificationAttemptId: String(run._id),
      verificationRunId: String(verificationRun._id),
      verificationSubjectId: verificationRun.verificationSubjectId,
      verificationPlanId: verificationRun.verificationPlanId,
      verificationPlanDigest: verificationRun.verificationPlanDigest,
    };
    if (!expected.verificationContractDigest || !expected.verificationSubjectId
      || !expected.verificationPlanId || !expected.verificationPlanDigest) {
      throw new Error("Verification identity tuple is incomplete.");
    }
    const subjectCandidateRevision = run.verificationAttemptBinding.verificationSubject.kind === "GIT_CANDIDATE"
      ? run.verificationAttemptBinding.verificationSubject.candidateSha
      : run.verificationAttemptBinding.verificationSubject.outputSnapshotContentHash;
    if (packet.sourceRevision !== sourceAttempt.executionBaseSha
      || packet.candidateRevision !== subjectCandidateRevision) {
      throw new Error("Verification report candidate identity does not match the immutable Verification Subject.");
    }
    const independence = deriveVerificationIndependence({
      expected: expected as any,
      subject: run.verificationAttemptBinding.verificationSubject as any,
      sourceAttempt: {
        id: String(sourceAttempt._id),
        attemptPurpose: sourceAttempt.attemptPurpose,
        executorInvocationId: producerAttempt.executorInvocationId,
        leaseId: producerAttempt.executionClaimId,
        worktree: sourceAttempt.worktree,
      },
      verificationAttempt: {
        id: String(run._id),
        attemptPurpose: run.attemptPurpose,
        factoryPurpose: run.factoryPurpose,
        factoryDefinitionVersionId: String(run.factoryDefinitionVersionId),
        executorInvocationId: run.executorInvocationId,
        leaseId: run.executionClaimId,
        worktree: run.worktree,
        binding: {
          workOrderId: String(run.verificationAttemptBinding.workOrderId),
          workOrderRevisionNumber: run.verificationAttemptBinding.workOrderRevisionNumber,
          verificationContractDigest: run.verificationAttemptBinding.verificationContractDigest,
          sourceAttemptId: String(run.verificationAttemptBinding.sourceAttemptId),
          verificationSubjectDigest: run.verificationAttemptBinding.verificationSubjectDigest,
        },
      },
      factoryVersion: { id: String(factoryVersion._id), purpose: factoryVersion.purpose },
      verificationRun: {
        id: String(verificationRun._id),
        workflowRunId: String(verificationRun.workflowRunId),
        workOrderId: String(verificationRun.workOrderId),
        workOrderRevisionNumber: verificationRun.workOrderRevisionNumber,
        verificationContractDigest: verificationRun.verificationContractDigest,
        sourceAttemptId: String(verificationRun.sourceAttemptId),
        verificationSubjectDigest: verificationRun.verificationSubjectDigest,
        verificationSubjectId: verificationRun.verificationSubjectId,
        verificationPlanId: verificationRun.verificationPlanId,
        verificationPlanDigest: verificationRun.verificationPlanDigest,
      } as any,
      isolation,
      reportCapability: "verification:report",
      authorityStatus: verificationAuthorityStatusFromPacket(packet),
    });
    const plan = verificationRun.verificationPlan;
    const requiredEvidenceById = new Map(plan.requiredEvidence.map((item: any) => [item.id, item]));
    const evidenceInputs: any[] = [];
    const nativeCandidateObservation = retainedOffline?.evidence.schema === "factory-isolated-execution-evidence/v3" ? {
      candidateCommit: args.packet.offlineVerification.candidateObservation.candidateSha,
      candidateTree: args.packet.offlineVerification.candidateObservation.treeSha,
      observedAt: args.packet.offlineVerification.candidateObservation.observedAt,
      expiresAt: args.packet.offlineVerification.candidateObservation.observedAt + 60000,
    } : undefined;
    const evidenceEnvelopeIds: any[] = [];
    const evidenceIdsByCheck = new Map<string, any[]>();
    const reportedCheckIds = new Set<string>();
    const reportedEvidenceKeys = new Set<string>();
    const checkSpecsById = new Map(effectivePolicyV2VerificationChecks(workOrder).map((check: any) => [check.id, check]));
    for (const check of packet.checks) {
      if (reportedCheckIds.has(check.checkId)) throw new Error(`Verifier reported duplicate check identity: ${check.checkId}`);
      if (!["PASS", "FAIL", "SKIPPED", "NOT_CONFIGURED", "ERROR"].includes(check.status)) {
        throw new Error(`Verifier reported an invalid status for ${check.checkId}.`);
      }
      reportedCheckIds.add(check.checkId);
      const required = requiredEvidenceById.get(check.checkId) as any;
      if (!required) throw new Error(`Verifier reported evidence outside the frozen Verification Plan: ${check.checkId}`);
      const checkSpec = checkSpecsById.get(check.checkId) as any;
      if (!checkSpec) throw new Error(`Verifier reported an unknown policy-v2 check: ${check.checkId}`);
      const evidenceCategory = checkSpec.evidenceCategory;
      const drafts = Array.isArray(check.evidence) && check.evidence.length > 0
        ? check.evidence
        : [{ evidenceKey: `${check.checkId}:missing`, category: evidenceCategory, result: check.status, summary: check.summary }];
      for (const draft of drafts) {
        assertReportedExecutionProfileEvidence(draft.metadata, profileEvidence);
        if (typeof draft.evidenceKey !== "string" || !draft.evidenceKey
          || reportedEvidenceKeys.has(draft.evidenceKey)) {
          throw new Error(`Verifier reported a missing or duplicate evidence identity for ${check.checkId}.`);
        }
        reportedEvidenceKeys.add(draft.evidenceKey);
        const idempotencyKey = `policy-v2-evidence:${String(run._id)}:${plan.planDigest}:${draft.evidenceKey}`;
        const existing = await ctx.db.query("evidenceEnvelopes").withIndex("by_idempotency", (q: any) => q.eq("idempotencyKey", idempotencyKey)).first();
        const evidenceId = existing?._id ?? await ctx.db.insert("evidenceEnvelopes", {
          tenantId: run.tenantId,
          projectId: run.projectId,
          missionId: run.missionId,
          workOrderId: workOrder._id,
          workflowRunId: run._id,
          verificationRunId: verificationRun._id,
          sourceAttemptId: sourceAttempt._id,
          verificationAttemptId: run._id,
          verificationSubjectId: verificationRun.verificationSubjectId,
          verificationSubjectDigest: verificationRun.verificationSubjectDigest,
          verificationContractDigest: verificationRun.verificationContractDigest,
          verificationPlanId: plan.planId,
          verificationPlanDigest: plan.planDigest,
          workOrderRevisionNumber: workOrder.currentRevisionNumber ?? 1,
          idempotencyKey,
          evidenceKey: draft.evidenceKey,
          checkId: check.checkId,
          category: evidenceCategory,
          result: check.status,
          summary: String(draft.summary ?? check.summary ?? "Verification evidence").slice(0, 2_000),
          acceptanceCriterionIds: checkSpec.acceptanceCriterionIds,
          primaryCriterionId: checkSpec.acceptanceCriterionIds[0],
          requirementIds: required.requirementIds,
          requiredRiskIds: required.requiredRiskIds,
          discoveredRiskIds: [],
          requiredEvidenceIds: [required.id],
          producer: {
            actorType: "SERVICE",
            actorId: args.ownerId,
            role: "VERIFICATION_FACTORY",
            independent: independence.passed,
            factoryPurpose: "VERIFICATION",
            factoryDefinitionId: definition._id,
            factoryDefinitionVersionId: factoryVersion._id,
            attemptId: run._id,
            executorInvocationId: run.executorInvocationId,
            executorAdapter: run.executorAdapter,
          },
          tool: checkSpec.command ? {
            name: String(checkSpec.verifierId),
            version: "v1",
            command: [checkSpec.command.executable, ...checkSpec.command.args],
            exitCode: check.status === "PASS" ? 0 : 1,
            durationMs: check.durationMs,
          } : undefined,
          independence: independence as any,
          artifactIds: [],
          artifactReferences: Array.isArray(draft.artifactReferences)
            ? draft.artifactReferences.filter((item: unknown) => typeof item === "string").slice(0, 100)
            : [],
          sourceRevision: sourceAttempt.executionBaseSha ?? packet.sourceRevision,
          candidateRevision: run.verificationAttemptBinding.verificationSubject.kind === "GIT_CANDIDATE"
            ? run.verificationAttemptBinding.verificationSubject.candidateSha
            : run.verificationAttemptBinding.verificationSubject.outputSnapshotContentHash,
          contentHash: draft.contentHash,
          provenance: offlineResult ? "SYNTHETIC" : "LIVE",
          recordedAt: now,
          metadata: {
            serverDerivedIndependence: true,
            ...(nativeCandidateObservation ? { nativeCandidateObservation,
              nativeCandidateObservationDigest: canonicalDigest("native-candidate-observation/v1", nativeCandidateObservation) } : {}),
            ...(offlineResult ? { evidenceOrigin: "CONTROL_FIXTURE", authority: "NONE", behavioralPass: false,
              retainedResponseArtifactId: retainedOfflineArtifact._id, retainedResponseDigest: retainedOffline!.packetDigest } : {}),
            verifierMetadata: draft.metadata,
            ...(profileEvidence ? { executionProfile: profileEvidence } : {}),
          },
        });
        evidenceEnvelopeIds.push(evidenceId);
        evidenceIdsByCheck.set(check.checkId, [...(evidenceIdsByCheck.get(check.checkId) ?? []), evidenceId]);
        evidenceInputs.push({
          id: String(evidenceId),
          requiredEvidenceIds: [required.id],
          requirementIds: required.requirementIds,
          requiredRiskIds: required.requiredRiskIds,
          discoveredRiskIds: [],
          conclusion: check.status === "PASS" ? "PASSED" : check.status === "FAIL" ? "FAILED" : check.status === "ERROR" ? "UNAVAILABLE" : "INCONCLUSIVE",
          usable: ["PASS", "FAIL"].includes(check.status),
          materializedRiskIds: [],
        });
      }
    }
    const { decision, receiptId, normalizedResults, validUntil } = await persistPolicyV2Evaluation(ctx, {
      workOrder, plan, packet, evidenceIdsByCheck, evidenceEnvelopeIds, evidenceInputs,
      independence, isolation, verificationRun, run, sourceAttempt, now, ownerId: args.ownerId, candidateDefects,
      receiptMetadata: { policyVersion: 2, serverDerivedIndependence: true,
        ...(offlineResult ? { qualificationOnly: true, evidenceOrigin: "CONTROL_FIXTURE", authority: "NONE", behavioralPass: false,
          retainedResponseArtifactId: retainedOfflineArtifact._id, retainedResponseDigest: retainedOffline!.packetDigest } : {}),
        ...(profileEvidence ? { executionProfile: profileEvidence } : {}),
      },
      criterionMetadata: { policyVersion: 2,
        ...(offlineResult ? { qualificationOnly: true, evidenceOrigin: "CONTROL_FIXTURE", authority: "NONE", behavioralPass: false } : {}),
        ...(profileEvidence ? { executionProfile: profileEvidence } : {}),
      },
    });
    await ctx.db.patch(run._id, {
      status: "COMPLETED",
      completedAt: now,
      lease: undefined,
      executionPhase: "TERMINAL",
      verificationIsolationAttestation: isolation,
      steps: run.steps.map((step: any) => ({ ...step, status: step.status === "SKIPPED" ? "SKIPPED" : "DONE", completedAt: step.completedAt ?? now })),
      checkpointSummary: `${decision.verdict ?? "NO_VERDICT"}: ${decision.reasons.join(" ")}`,
      checkpointAt: now,
    });
    await insertEvent(ctx, run, {
      idempotencyKey: `verification-terminal:${run.runId}:COMPLETED`,
      eventType: decision.verdict === "VERIFIED" ? "VERIFICATION_COMPLETED" : decision.verdict === "REQUIRES_HUMAN_REVIEW" ? "VERIFICATION_REQUIRES_HUMAN_REVIEW" : "VERIFICATION_BLOCKED",
      workflowStep: "independent-verification",
      actor: `service:${args.ownerId}`,
      status: decision.verdict,
      startedAt: run.startedAt,
      endedAt: now,
      verificationRunId: verificationRun._id,
      verificationReceiptId: receiptId,
      evidenceEnvelopeIds,
      commandSummary: decision.reasons.join(" ").slice(0, 500),
      metadata: { verificationPlanId: plan.planId, verificationPlanDigest: plan.planDigest, independenceValid: independence.passed },
    });
    await finishAttemptTrace(ctx, run, { status: "COMPLETED", completedAt: now, output: { verdict: decision.verdict } });
    // A nested mutation cannot observe this mutation's uncommitted terminal
    // Attempt and receipts. The durable post-commit job synchronizes the
    // WorkOrder/Mission first and then writes the exact quality-gate decision.
    await ctx.scheduler.runAfter(0, internal.factory.attempts.syncCompletedVerificationOutcomeInternal, {
      workflowRunId: run._id,
      verificationRunId: verificationRun._id,
      verdict: decision.verdict ?? "NO_VERDICT",
    });
    if (sourceAttempt.verificationSubject?.version === 2 && independence.passed
      && ["VERIFIED", "REQUIRES_HUMAN_REVIEW"].includes(decision.verdict ?? "")) {
      await pauseForHumanReview(ctx, { run: sourceAttempt, workOrder, verificationRunId: verificationRun._id,
        verificationReceiptId: receiptId, sourceRevision: sourceAttempt.executionBaseSha!, candidateRevision: packet.candidateRevision });
    } else if (sourceAttempt.verificationSubject?.version === 2
      && ((sourceAttempt.status === "PAUSED" && sourceAttempt.executionPhase === "AWAITING_VERIFICATION")
        || (sourceAttempt.status === "COMPLETED" && sourceAttempt.metadata?.verificationCandidateContinuation))) {
      const failureReason = `Candidate failed independent verification (${decision.verdict ?? "NO_VERDICT"}): ${decision.reasons.join(" ")}`.slice(0, 2000);
      await ctx.db.patch(sourceAttempt._id, { status: "FAILED", executionPhase: "TERMINAL", completedAt: now, failureReason,
        runtimeDisposition: "FAILED", runtimeDispositionReason: failureReason, runtimeReconciledAt: now,
        steps: reconcileTerminalWorkflowSteps(sourceAttempt.steps, "FAILED", failureReason, now) });
      await insertEvent(ctx, sourceAttempt, { idempotencyKey: `candidate-rejected:${sourceAttempt.runId}:${receiptId}`, eventType: "RUN_FAILED",
        workflowStep: "independent-verification", actor: `service:${args.ownerId}`, status: "FAILED", startedAt: now,
        verificationRunId: verificationRun._id, verificationReceiptId: receiptId, commandSummary: failureReason });
      await ctx.runMutation(internal.workOrders.syncExecutionOutcome, { workflowRunId: sourceAttempt._id, eventType: "RUN_FAILED", summary: failureReason });
    }
    const refreshedWorkOrder = await ctx.db.get(workOrder._id);
    if (refreshedWorkOrder) {
      const current = await getCurrentVerificationResult(ctx, refreshedWorkOrder, now);
      await appendCurrentVerificationQualityGateDecision(ctx, refreshedWorkOrder, current, `verification-result:${String(verificationRun._id)}`, now);
    }
    return {
      accepted: true,
      terminalStatus: "COMPLETED",
      verificationRunId: verificationRun._id,
      verificationReceiptId: receiptId,
      evidenceEnvelopeIds,
      verdict: decision.verdict,
      independenceValid: independence.passed,
    };
  },
});

async function persistPrepublicationCandidate(ctx: any, run: any, candidate: any, artifacts: any[], ownerId: string, leaseId: string) {
  const [workOrder, repository] = await Promise.all([ctx.db.get(run.workOrderId), ctx.db.get(run.repositoryId)]);
  const frozen = run.executionManifest?.repository;
  if (!workOrder || !repository || workOrder.currentExecutionRunId !== run._id
    || workOrder.currentRevisionNumber !== run.workOrderRevisionNumber
    || workOrder.verificationContract?.schemaVersion !== 2 || workOrder.verificationContract.enforcementMode !== "ENFORCED"
    || workOrder.verificationContractDigest !== run.verificationContractDigest || workOrder.qualityContractDigest !== run.qualityContractDigest
    || frozen?.verificationPublicationOrder !== "VERIFY_BEFORE_PUBLICATION" || frozen.repositoryId !== run.repositoryId
    || frozen.repository !== repository.repository || frozen.branch !== run.branch || frozen.defaultBranch !== repository.defaultBranch
    || candidate.headRef !== frozen.branch || candidate.baseRef !== frozen.defaultBranch) {
    throw new Error("Pre-publication candidate authority differs from its frozen WorkOrder or repository.");
  }
  const baseSha = frozenFactorySourceRevision(run, candidate.sourceRevision);
  if (frozen.providerRepositoryId !== repository.providerRepositoryId) throw new Error("Provider repository identity changed after dispatch.");
  const subject = createPrepublicationGitVerificationSubject({
    version: 2, kind: "GIT_CANDIDATE", workOrderId: String(workOrder._id), workOrderRevisionNumber: workOrder.currentRevisionNumber,
    verificationContractDigest: workOrder.verificationContractDigest, sourceAttemptId: String(run._id), repositoryId: String(repository._id),
    provider: "GITHUB", providerRepositoryId: repository.providerRepositoryId, baseSha, candidateSha: candidate.candidateSha,
    treeSha: candidate.treeSha, rawDiffSha256: candidate.rawDiffSha256, baseRef: frozen.defaultBranch, headRef: frozen.branch,
  });
  if (run.verificationSubject && run.verificationSubject.digest !== subject.digest) throw new Error("An immutable candidate cannot be replaced; create a new Attempt.");
  const diff = artifacts.map(item => item.artifact).find(item => item?.idempotencyKey === `factory:${run.runId}:code-diff:${subject.candidateSha}`);
  const result = artifacts.map(item => item.artifact).find(item => item?.idempotencyKey === `factory:${run.runId}:structured-result`);
  if (!diff || diff.workflowRunId !== run._id || diff.artifactType !== "CODE_DIFF"
    || diff.metadata?.sourceRevision !== baseSha || diff.metadata?.headSha !== subject.candidateSha || diff.metadata?.treeSha !== subject.treeSha
    || diff.metadata?.rawDiffSha256 !== subject.rawDiffSha256 || diff.metadata?.branch !== subject.headRef
    || !Array.isArray(diff.metadata?.changedFiles) || !diff.metadata.changedFiles.length
    || !result || result.workflowRunId !== run._id || result.metadata?.result?.status !== "COMPLETED") {
    throw new Error("Pre-publication checkpoint requires exact persisted candidate and structured-result artifacts.");
  }
  const now = Date.now();
  await ctx.db.patch(run._id, { status: "PAUSED", checkpointLease: run.lease, lease: undefined, executionPhase: "AWAITING_VERIFICATION",
    verificationSubject: subject, candidateReadyAt: run.candidateReadyAt ?? now, executionBaseSha: baseSha,
    headSha: subject.candidateSha, treeSha: subject.treeSha, checkpointAt: now,
    checkpointSummary: "Candidate captured; awaiting a separate Verification Attempt before human review or publication." });
  await ctx.db.patch(workOrder._id, { state: "AWAITING_VERIFICATION", verificationStatus: "PENDING", updatedAt: now,
    blockingIssue: undefined, requiredHumanAction: undefined });
  await insertEvent(ctx, run, { idempotencyKey: `candidate-ready:${run.runId}:${subject.digest}`, eventType: "CANDIDATE_READY",
    workflowStep: "independent-verification", actor: `service:${ownerId}`, status: "PAUSED", startedAt: now,
    commandSummary: "Exact local candidate ready for independent verification; publication is not authorized.",
    metadata: { leaseId, verificationSubjectId: subject.subjectId, verificationSubjectDigest: subject.digest, candidateSha: subject.candidateSha, treeSha: subject.treeSha, rawDiffSha256: subject.rawDiffSha256 } });
  await ctx.scheduler.runAfter(0, internal.factory.attempts.dispatchCandidateVerificationInternal, { workflowRunId: run._id });
  return { subject };
}

export const scheduleCandidateVerificationInternal = serviceInternalMutation(["attempts.report"])({
  args: { workflowRunId: v.id("workflowRuns") },
  handler: async (ctx, args) => {
    const source = await ctx.db.get(args.workflowRunId);
    const workOrder = source?.workOrderId ? await ctx.db.get(source.workOrderId) : null;
    if (!source || !workOrder || !candidateSourceCanBeVerified(source) || source.verificationSubject?.version !== 2
      || source.workOrderRevisionNumber !== workOrder.currentRevisionNumber || workOrder.currentExecutionRunId !== source._id) {
      return { created: false };
    }
    frozenFactorySourceRevision(source, source.executionBaseSha);
    return await schedulePolicyV2VerificationAttempt(ctx, workOrder, source);
  },
});

export const candidateVerificationDispatchFailedInternal = serviceInternalMutation(["attempts.report"])({
  args: { workflowRunId: v.id("workflowRuns") },
  handler: async (ctx, args) => {
    const source = await ctx.db.get(args.workflowRunId);
    const workOrder = source?.workOrderId ? await ctx.db.get(source.workOrderId) : null;
    if (!source || !workOrder || source.status !== "PAUSED" || source.executionPhase !== "AWAITING_VERIFICATION"
      || workOrder.currentExecutionRunId !== source._id) return;
    const reason = "Independent verification dispatch failed. Review the Verification Factory readiness and canonical scheduler result, then retry dispatch for this exact candidate.";
    await ctx.db.patch(workOrder._id, { blockingIssue: reason, requiredHumanAction: reason, updatedAt: Date.now() });
    await insertEvent(ctx, source, { idempotencyKey: `verification-dispatch-blocked:${source.runId}:${source.verificationSubject?.digest}`,
      eventType: "VERIFICATION_BLOCKED", workflowStep: "independent-verification", actor: "service:factory-control-plane",
      status: "BLOCKED", startedAt: Date.now(), commandSummary: reason });
  },
});

// Separate transactions preserve the checkpoint and a useful failure state if dispatch fails.
export const dispatchCandidateVerificationInternal = serviceInternalAction(["attempts.report"])({
  args: { workflowRunId: v.id("workflowRuns") },
  handler: async (ctx, args) => {
    try { await ctx.runMutation(internal.factory.attempts.scheduleCandidateVerificationInternal, args); }
    catch { await ctx.runMutation(internal.factory.attempts.candidateVerificationDispatchFailedInternal, args); }
  },
});

export const retryCandidateVerification = mutation({
  args: { sourceAttemptId: v.id("workflowRuns") },
  handler: async (ctx, args) => {
    const source = await ctx.db.get(args.sourceAttemptId);
    const workOrder = source?.workOrderId ? await ctx.db.get(source.workOrderId) : null;
    if (!source || !workOrder?.tenantId || !workOrder.projectId) throw new Error("Candidate is unavailable or unauthorized.");
    const access = await requireWorkspaceAccess(ctx, workOrder.tenantId, workOrder.projectId, { permission: COMPANY_PERMISSIONS.DISPATCH_WORK });
    assertAuthorizedDeliveryRecord(access, workOrder);
    if (!candidateSourceCanBeVerified(source) || source.verificationSubject?.version !== 2 || source.status !== "PAUSED"
      || workOrder.currentExecutionRunId !== source._id || workOrder.currentRevisionNumber !== source.workOrderRevisionNumber) {
      throw new Error("Only the current paused candidate can retry verification dispatch.");
    }
    await ctx.scheduler.runAfter(0, internal.factory.attempts.dispatchCandidateVerificationInternal, { workflowRunId: source._id });
    return { queued: true, sourceAttemptId: source._id };
  },
});

export const retryPublicationReconciliation = mutation({
  args: { sourceAttemptId: v.id("workflowRuns") },
  handler: async (ctx, args) => {
    const source = await ctx.db.get(args.sourceAttemptId);
    const workOrder = source?.workOrderId ? await ctx.db.get(source.workOrderId) : null;
    if (!source || !workOrder?.tenantId || !workOrder.projectId) throw new Error("Candidate is unavailable or unauthorized.");
    const access = await requireWorkspaceAccess(ctx, workOrder.tenantId, workOrder.projectId, { permission: COMPANY_PERMISSIONS.DISPATCH_WORK });
    assertAuthorizedDeliveryRecord(access, workOrder);
    if (source.status !== "PAUSED" || source.verificationSubject?.version !== 2 || source.factoryContinuation?.status !== "PUBLICATION_AUTHORIZED"
      || workOrder.currentExecutionRunId !== source._id || workOrder.currentRevisionNumber !== source.workOrderRevisionNumber) {
      throw new Error("Only the current uncertain publication can be reconciled.");
    }
    await ctx.db.patch(source._id, { status: "PENDING", checkpointSummary: "Read-only publication reconciliation queued; provider writes remain prohibited." });
    await insertEvent(ctx, source, { idempotencyKey: `publication-reconciliation:${source.runId}:${Date.now()}`, eventType: "PUBLICATION_RECONCILIATION_REQUESTED",
      workflowStep: "publication", actor: "human:workspace-operator", status: "PENDING", startedAt: Date.now(), metadata: { reconciliationOnly: true } });
    return { queued: true, sourceAttemptId: source._id };
  },
});

async function persistPolicyV2CandidateReady(
  ctx: any,
  run: any,
  candidate: any,
  artifactResults: any[],
  ownerId: string,
  leaseId: string,
) {
  if (!run.workOrderId || (run.attemptPurpose ?? "IMPLEMENTATION") !== "IMPLEMENTATION") {
    throw new Error("CANDIDATE_READY requires a WorkOrder-bound Implementation Attempt.");
  }
  const [workOrder, repository] = await Promise.all([
    ctx.db.get(run.workOrderId),
    run.repositoryId ? ctx.db.get(run.repositoryId) : null,
  ]);
  if (!workOrder || workOrder.verificationContract?.schemaVersion !== 2
    || workOrder.verificationContract.enforcementMode !== "ENFORCED"
    || !workOrder.verificationContractDigest || !workOrder.qualityContractDigest) {
    throw new Error("CANDIDATE_READY requires an enforced policy-v2 WorkOrder with frozen contract digests.");
  }
  const localRepository = isLocalQualificationRepository(repository);
  if ((!localRepository && !repository?.providerRepositoryId)
    || !repository || repository.projectId !== run.projectId || workOrder.projectId !== run.projectId
    || workOrder.currentRevisionNumber !== run.workOrderRevisionNumber
    || run.qualityContractDigest !== workOrder.qualityContractDigest
    || run.verificationContractDigest !== workOrder.verificationContractDigest) {
    throw new Error("Candidate publication lineage is stale for the WorkOrder or repository.");
  }
  const codeDiffArtifact = artifactResults.map((result: any) => result.artifact)
    .find((artifact: any) => artifact?.artifactType === "CODE_DIFF")
    ?? await ctx.db.query("runArtifacts")
      .withIndex("by_run_type", (q: any) => q.eq("workflowRunId", run._id).eq("artifactType", "CODE_DIFF"))
      .first();
  const localCandidate = candidate?.transport === "LOCAL_GIT";
  if (localCandidate !== localRepository) {
    throw new Error("Candidate transport must match the admitted repository authority.");
  }
  if (localCandidate) {
    const [version, host] = await Promise.all([
      run.factoryDefinitionVersionId ? ctx.db.get(run.factoryDefinitionVersionId) : null,
      run.hostBindingId ? ctx.db.get(run.hostBindingId) : null,
    ]);
    if (!version || !host) throw new Error("Local candidate requires its exact Factory version and host binding.");
    const admission = await loadLocalRepositoryAdmission(ctx, repository, Date.now(), version);
    assertLocalRepositoryHost(admission.admission, admission.digest, host, Date.now());
    if (run.executionManifest?.repository?.admissionDigest !== admission.digest) {
      throw new Error("Local candidate repository admission no longer matches its frozen execution manifest.");
    }
  }
  const pullRequestArtifact = artifactResults.map((result: any) => result.artifact)
    .find((artifact: any) => artifact?.artifactType === "PULL_REQUEST")
    ?? await ctx.db.query("runArtifacts")
      .withIndex("by_run_type", (q: any) => q.eq("workflowRunId", run._id).eq("artifactType", "PULL_REQUEST"))
      .first();
  const metadata = (localCandidate ? codeDiffArtifact : pullRequestArtifact)?.metadata ?? {};
  const sourceRevision = frozenFactorySourceRevision(run, metadata.sourceRevision);
  const commonExact = candidate
    && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(candidate.candidateSha)
    && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(candidate.treeSha)
    && candidate.baseRef === repository.defaultBranch
    && candidate.headRef === run.branch
    && metadata.headSha === candidate.candidateSha
    && metadata.treeSha === candidate.treeSha
    && metadata.sourceRevision === run.executionManifest?.repository?.baseSha;
  const exact = localCandidate
    ? commonExact && codeDiffArtifact && !pullRequestArtifact
    : commonExact
    && typeof candidate.providerPullRequestId === "string" && candidate.providerPullRequestId
    && Number.isSafeInteger(candidate.pullRequestNumber) && candidate.pullRequestNumber > 0
    && typeof candidate.pullRequestUrl === "string" && candidate.pullRequestUrl
    && candidate.draftAtPublication === true
    && metadata.pullRequestNumber === candidate.pullRequestNumber
    && metadata.pullRequestUrl === candidate.pullRequestUrl
    && metadata.providerPullRequestId === candidate.providerPullRequestId
    && metadata.draftAtPublication === true;
  if (!exact) {
    throw new Error(localCandidate
      ? "CANDIDATE_READY requires one exact unpublished local Git candidate with matching code-diff commit and tree identity."
      : "CANDIDATE_READY requires one exact draft GitHub App pull-request artifact with matching commit and tree identity.");
  }
  const subject: any = createGitVerificationSubject({
    version: 1,
    kind: "GIT_CANDIDATE",
    workOrderId: workOrder._id,
    workOrderRevisionNumber: workOrder.currentRevisionNumber ?? 1,
    verificationContractDigest: workOrder.verificationContractDigest,
    sourceAttemptId: run._id,
    repositoryId: repository._id,
    provider: localCandidate ? "LOCAL_GIT" : "GITHUB",
    candidateSha: candidate.candidateSha,
    treeSha: candidate.treeSha,
    ...(localCandidate ? { localRef: {
      baseRef: candidate.baseRef,
      headRef: candidate.headRef,
      headSha: candidate.candidateSha,
    } } : { providerRepositoryId: repository.providerRepositoryId, pullRequest: {
      providerPullRequestId: candidate.providerPullRequestId,
      number: candidate.pullRequestNumber,
      url: candidate.pullRequestUrl,
      baseRef: candidate.baseRef,
      headRef: candidate.headRef,
      headSha: candidate.candidateSha,
      draftAtPublication: true,
    } }),
  } as any);
  if (run.verificationSubject && run.verificationSubject.digest !== subject.digest) {
    throw new Error("CANDIDATE_READY cannot replace an immutable Verification Subject; create a new Attempt.");
  }
  const candidateReadyAt = run.candidateReadyAt ?? Date.now();
  await ctx.db.patch(run._id, {
    verificationSubject: subject,
    candidateReadyAt,
    executionBaseSha: sourceRevision,
    headSha: candidate.candidateSha,
    treeSha: candidate.treeSha,
    ...(localCandidate ? {} : {
      pullRequestNumber: candidate.pullRequestNumber,
      pullRequestId: candidate.providerPullRequestId,
      pullRequestProviderId: candidate.providerPullRequestId,
      pullRequestUrl: candidate.pullRequestUrl,
      pullRequestDraftAtPublication: true,
      publishedAt: candidateReadyAt,
    }),
  });
  await insertEvent(ctx, run, {
    idempotencyKey: `candidate-ready:${run.runId}:${subject.digest}`,
    eventType: "CANDIDATE_READY",
    workflowStep: localCandidate ? "candidate-attestation" : "candidate-publication",
    actor: `service:${ownerId}`,
    status: "COMPLETED",
    startedAt: candidateReadyAt,
    endedAt: candidateReadyAt,
    commandSummary: localCandidate
      ? `Immutable unpublished local candidate ${candidate.candidateSha.slice(0, 12)} is ready for independent verification`
      : `Immutable draft pull-request candidate ${candidate.candidateSha.slice(0, 12)} is ready for independent verification`,
    metadata: {
      leaseId,
      verificationSubjectId: subject.subjectId,
      verificationSubjectDigest: subject.digest,
      candidateSha: candidate.candidateSha,
      treeSha: candidate.treeSha,
      transport: localCandidate ? "LOCAL_GIT" : "DRAFT_PULL_REQUEST",
      ...(localCandidate ? {} : { pullRequestNumber: candidate.pullRequestNumber }),
    },
  });
  return { run: await ctx.db.get(run._id), subject };
}

export const recoverLocalCandidate = mutation({
  args: {
    workOrderId: v.id("workOrders"),
    failedImplementationAttemptId: v.id("workflowRuns"),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    const reason = args.reason.trim();
    if (reason.length < 10 || reason.length > 1_000) {
      throw new Error("Local candidate recovery requires a reason between 10 and 1,000 characters.");
    }
    const [workOrder, failedAttempt] = await Promise.all([
      ctx.db.get(args.workOrderId),
      ctx.db.get(args.failedImplementationAttemptId),
    ]);
    if (!workOrder?.projectId || !workOrder.tenantId) throw new Error("WorkOrder is unavailable or unauthorized.");
    const access = await requireWorkspaceAccess(ctx, workOrder.tenantId, workOrder.projectId, {
      permission: COMPANY_PERMISSIONS.DISPATCH_WORK,
    });
    assertAuthorizedDeliveryRecord(access, workOrder);
    const attempts = await ctx.db.query("workflowRuns")
      .withIndex("by_work_order", (q) => q.eq("workOrderId", workOrder._id))
      .collect();
    const existingRecovery = attempts.find((attempt) =>
      attempt.metadata?.localCandidateRecovery?.sourceAttemptId === failedAttempt?._id
      && (attempt.attemptPurpose ?? "IMPLEMENTATION") === "IMPLEMENTATION"
    );
    if (existingRecovery) {
      if (["FAILED", "CANCELED"].includes(existingRecovery.status)) {
        throw new Error("The existing local attestation failed or was cancelled. Its terminal record is preserved; create a new governed WorkOrder Attempt after resolving its blocker.");
      }
      return { recovered: true as const, workflowRunId: existingRecovery._id };
    }
    const latestImplementation = attempts
      .filter((attempt) => (attempt.attemptPurpose ?? "IMPLEMENTATION") === "IMPLEMENTATION")
      .sort((left, right) => right.startedAt - left.startedAt || String(right._id).localeCompare(String(left._id)))[0];
    if (!failedAttempt
      || failedAttempt._id !== latestImplementation?._id
      || failedAttempt.workOrderId !== workOrder._id
      || failedAttempt.status !== "FAILED"
      || (failedAttempt.attemptPurpose ?? "IMPLEMENTATION") !== "IMPLEMENTATION"
      || failedAttempt.workOrderRevisionNumber !== (workOrder.currentRevisionNumber ?? 1)
      || workOrder.verificationContract?.schemaVersion !== 2
      || workOrder.verificationContract.enforcementMode !== "ENFORCED"
      || !failedAttempt.worktree || !failedAttempt.branch || !failedAttempt.executionManifestDigest) {
      throw new Error("Only the latest failed policy-v2 Implementation Attempt with a frozen workspace can be recovered.");
    }
    if (failedAttempt.failureCode !== LOCAL_CANDIDATE_RECOVERY_FAILURE_CODE) {
      throw new Error("Local candidate recovery is limited to the exact GitHub App credential publication failure.");
    }
    if (failedAttempt.verificationSubject || failedAttempt.candidateReadyAt) {
      throw new Error("Candidate recovery cannot replace an existing immutable Verification Subject.");
    }
    const codeDiffArtifact = await ctx.db.query("runArtifacts")
      .withIndex("by_run_type", (q) => q.eq("workflowRunId", failedAttempt._id).eq("artifactType", "CODE_DIFF"))
      .first();
    const codeDiff = codeDiffArtifact?.metadata;
    if (!codeDiffArtifact
      || !/^[0-9a-f]{40,64}$/.test(codeDiff?.headSha ?? "")
      || !/^[0-9a-f]{40,64}$/.test(codeDiff?.treeSha ?? "")
      || codeDiff?.sourceRevision !== failedAttempt.executionManifest?.repository?.baseSha
      || codeDiff?.branch !== failedAttempt.branch) {
      throw new Error("Local candidate recovery requires a durable exact code-diff artifact from the failed publication Attempt.");
    }
    const resultArtifact = await ctx.db.query("runArtifacts")
      .withIndex("by_idempotency", (q) => q.eq("idempotencyKey", `factory:${failedAttempt.runId}:structured-result`))
      .first();
    const structuredResult = resultArtifact?.metadata?.schema === "factory-result/v1"
      ? resultArtifact.metadata.result
      : undefined;
    if (!resultArtifact || !structuredResult || structuredResult.schema !== "factory-result/v1"
      || resultArtifact.workflowRunId !== failedAttempt._id
      || resultArtifact.tenantId !== failedAttempt.tenantId
      || resultArtifact.projectId !== failedAttempt.projectId
      || resultArtifact.workOrderId !== failedAttempt.workOrderId
      || !/^sha256:[a-f0-9]{64}$/.test(resultArtifact.contentHash ?? "")) {
      throw new Error("Local candidate recovery requires the exact durable factory-result/v1 from the failed publication Attempt.");
    }
    const priorRecoveryRequestedAt = failedAttempt.metadata?.localCandidateRecovery?.requestedAt;
    const leaseEvents = await ctx.db.query("runEvents")
      .withIndex("by_run_sequence", (q) => q.eq("workflowRunId", failedAttempt._id))
      .collect();
    const priorClaimEvents = leaseEvents.filter((event) =>
      event.metadata?.workerId
      && event.metadata?.workerSessionId
      && Number.isSafeInteger(event.metadata?.workerGeneration)
      && event.metadata?.leaseId
      && (!priorRecoveryRequestedAt || (event.startedAt ?? event._creationTime) < priorRecoveryRequestedAt)
    );
    const previousClaim = priorClaimEvents[priorClaimEvents.length - 1];
    if (!previousClaim) throw new Error("Local candidate recovery requires durable prior workspace ownership evidence.");
    if (resultArtifact.producer !== previousClaim.actor
      || resultArtifact.metadata?.leaseId !== previousClaim.metadata?.leaseId
      || resultArtifact.metadata?.executionManifestDigest !== failedAttempt.executionManifestDigest
      || resultArtifact.contentHash !== `sha256:${sha256Hex(JSON.stringify(structuredResult))}`) {
      throw new Error("Local candidate recovery requires the canonical structured result from the exact historical workspace claim.");
    }
    const requestedAt = Date.now();
    const actorId = access.membership.operatorId ? String(access.membership.operatorId) : "demo:company-administrator";
    const recoveryRunId = Math.random().toString(36).slice(2, 10);
    const { recoveryAttempt, sourcePatch } = buildLocalCandidateRecoveryRows({
      failedAttempt,
      recoveryRunId,
      requestedAt,
      actorId,
      reason,
      previousLease: {
        leaseId: previousClaim.metadata.leaseId,
        workerId: previousClaim.metadata.workerId,
        workerSessionId: previousClaim.metadata.workerSessionId,
        workerGeneration: previousClaim.metadata.workerGeneration,
      },
      sourceCandidate: {
        candidateSha: codeDiff.headSha,
        treeSha: codeDiff.treeSha,
        sourceRevision: codeDiff.sourceRevision,
      },
      structuredResult,
      structuredResultArtifactId: String(resultArtifact._id),
      structuredResultContentHash: resultArtifact.contentHash,
      structuredResultClaimLeaseId: previousClaim.metadata.leaseId,
      structuredResultClaimWorkerId: previousClaim.metadata.workerId,
      structuredResultClaimWorkerSessionId: previousClaim.metadata.workerSessionId,
      structuredResultClaimWorkerGeneration: previousClaim.metadata.workerGeneration,
    });
    await assertCapabilityWorkAuthority(ctx, failedAttempt);
    const recoveryAttemptId = await ctx.db.insert("workflowRuns", { ...recoveryAttempt, capabilityAuthorities: failedAttempt.capabilityAuthorities });
    await ctx.db.patch(failedAttempt._id, {
      ...sourcePatch,
      retryDecision: {
        ...sourcePatch.retryDecision,
        replacementAttemptId: String(recoveryAttemptId),
      },
    });
    await ctx.db.patch(workOrder._id, {
      state: "IN_PROGRESS",
      currentExecutionRunId: recoveryAttemptId,
      verificationStatus: "PENDING",
      blockingIssue: undefined,
      requiredHumanAction: undefined,
      updatedAt: requestedAt,
    });
    const insertedRecovery = await ctx.db.get(recoveryAttemptId);
    if (!insertedRecovery) throw new Error("Local candidate recovery Attempt was not durably created.");
    await insertEvent(ctx, insertedRecovery, {
      idempotencyKey: `local-candidate-recovery:${String(failedAttempt._id)}:${String(recoveryAttemptId)}`,
      eventType: "RETRY_STARTED",
      workflowStep: "candidate-attestation",
      actor: `human:${actorId}`,
      status: "PENDING",
      startedAt: requestedAt,
      commandSummary: reason,
      metadata: { recoveryMode: "LOCAL_GIT_NO_EXECUTOR_REPLAY", sourceAttemptId: failedAttempt._id },
    });
    return { recovered: true as const, workflowRunId: recoveryAttemptId };
  },
});

export const verifyAcceptedCandidate = mutation({
  args: {
    workOrderId: v.id("workOrders"),
    predecessorWorkOrderId: v.id("workOrders"),
    expectedCandidateSha: v.string(),
    reason: v.string(),
  },
  handler: verifyAcceptedCandidateHandler,
});

/** Runs a VALIDATOR WorkOrder's own frozen verification contract, as a separate
 * Policy V2 Verification Attempt, against the exact candidate of an accepted
 * predecessor WorkOrder in the same Mission. No executor is replayed and the
 * predecessor is never mutated. */
export async function verifyAcceptedCandidateHandler(ctx: MutationCtx, args: {
  workOrderId: Id<"workOrders">; predecessorWorkOrderId: Id<"workOrders">; expectedCandidateSha: string; reason: string;
}, scheduleVerification: typeof schedulePolicyV2VerificationAttempt = schedulePolicyV2VerificationAttempt,
  /** Set only by the signed `verification.adopt-candidate` service command. A service may START verification of
   * an already human-accepted candidate; it never accepts, approves or publishes anything. */
  serviceActorId?: string) {
  const reason = args.reason.trim();
  if (reason.length < 10 || reason.length > 1_000) {
    throw new Error("Validator verification requires a reason between 10 and 1,000 characters.");
  }
  const [validator, predecessor] = await Promise.all([ctx.db.get(args.workOrderId), ctx.db.get(args.predecessorWorkOrderId)]);
  if (!validator || !validator.projectId || !validator.tenantId || !predecessor) {
    throw new Error("WorkOrder is unavailable or unauthorized.");
  }
  const access = serviceActorId ? null : await requireWorkspaceAccess(ctx, validator.tenantId, validator.projectId, {
    permission: COMPANY_PERMISSIONS.DISPATCH_WORK,
  });
  if (access) assertAuthorizedDeliveryRecord(access, validator);
  if (validator.missionRole !== "VALIDATOR" || !validator.missionId) {
    throw new Error("Only a Mission validator WorkOrder can verify a predecessor candidate.");
  }
  if (validator.verificationContract?.schemaVersion !== 2 || validator.verificationContract.enforcementMode !== "ENFORCED"
    || !validator.verificationContractDigest) {
    throw new Error("The validator has no enforced frozen verification contract.");
  }
  if (serviceActorId) {
    // Automation may only start a validator that is fully frozen and Mission-admissible; the human path keeps its
    // own (approval-bearing) checks. Re-checked here, inside the transaction, never trusting the discovery query.
    if (!validator.changeBudget) throw new Error("The validator has no frozen change budget.");
    const admission = await validatorMissionAdmission(ctx.db, validator, validator.missionId ? await ctx.db.get(validator.missionId) : null);
    if (!admission.ok) throw new Error(`Mission WorkOrder is not dispatchable (${admission.reason})`);
  }
  if (predecessor.missionId !== validator.missionId || predecessor.tenantId !== validator.tenantId
    || predecessor.projectId !== validator.projectId || predecessor.repositoryId !== validator.repositoryId) {
    throw new Error("The predecessor is outside the validator's Mission, workspace and repository.");
  }
  if (predecessor.state !== "DONE" || predecessor.acceptedRevisionNumber === undefined) {
    throw new Error("Only a predecessor WorkOrder that has been accepted can supply a candidate for validation.");
  }
  const predecessorAttempts = await ctx.db.query("workflowRuns")
    .withIndex("by_work_order", (q: any) => q.eq("workOrderId", predecessor._id)).collect();
  const source = selectAcceptedCandidateAttempt(predecessorAttempts, predecessor.acceptedRevisionNumber, args.expectedCandidateSha);
  if (!source) throw new Error("The expected sha is not the exact accepted candidate of the predecessor WorkOrder.");
  const subject = source.verificationSubject as any;
  if (subject.version !== 2) {
    throw new Error("Validator verification requires a version-2 Git candidate subject.");
  }
  const actorId = serviceActorId
    ? serviceActorId
    : access!.membership.operatorId ? String(access!.membership.operatorId) : "demo:company-administrator";
  const attempts = await ctx.db.query("workflowRuns")
    .withIndex("by_work_order", (q: any) => q.eq("workOrderId", validator._id)).collect();
  let adopted: any = attempts.find((attempt: any) => attempt.metadata?.validatorCandidateAdoption?.predecessorAttemptId === source._id
    && attempt.workOrderRevisionNumber === (validator.currentRevisionNumber ?? 1)
    && attempt.verificationContractDigest === validator.verificationContractDigest);
  const now = Date.now();
  if (!adopted) {
    const adoptionRunId = Math.random().toString(36).slice(2, 10);
    const row = buildValidatorCandidateAdoption({ predecessorAttempt: source, validatorWorkOrder: validator,
      adoptionRunId, requestedAt: now, actorId, reason });
    await assertCapabilityWorkAuthority(ctx, source);
    const adoptionId = await ctx.db.insert("workflowRuns", { ...row, capabilityAuthorities: source.capabilityAuthorities });
    const { subjectId: _subjectId, digest: _digest, pullRequest: _pullRequest, ...identity } = subject;
    const adoptedSubject = createPrepublicationGitVerificationSubject({ ...identity,
      workOrderId: String(validator._id), workOrderRevisionNumber: validator.currentRevisionNumber ?? 1,
      verificationContractDigest: validator.verificationContractDigest, sourceAttemptId: String(adoptionId) } as any);
    await ctx.db.patch(adoptionId, { verificationSubject: adoptedSubject as any, candidateReadyAt: now,
      executionBaseSha: source.executionBaseSha, headSha: source.headSha, treeSha: source.treeSha });
    adopted = await ctx.db.get(adoptionId);
    if (!adopted) throw new Error("Candidate adoption was not durably created.");
    await insertEvent(ctx, adopted, { idempotencyKey: `validator-candidate-adoption:${String(source._id)}:${String(adoptionId)}`,
      eventType: "CANDIDATE_READY", workflowStep: "candidate-adoption", actor: serviceActorId ? actorId : `human:${actorId}`,
      status: "COMPLETED", startedAt: now, endedAt: now, commandSummary: reason,
      metadata: { predecessorAttemptId: source._id, predecessorWorkOrderId: predecessor._id,
        candidateSha: source.headSha, treeSha: source.treeSha, sourceRevision: source.executionBaseSha, executorReplay: false } });
  }
  return await scheduleVerification(ctx, validator, adopted);
}

export const verifyAcceptedCandidateServiceInternal = internalMutation({
  args: {
    workOrderId: v.id("workOrders"),
    predecessorWorkOrderId: v.id("workOrders"),
    expectedCandidateSha: v.string(),
    reason: v.string(),
    serviceActorId: v.string(),
  },
  handler: async (ctx, { serviceActorId, ...args }) =>
    verifyAcceptedCandidateHandler(ctx, args, schedulePolicyV2VerificationAttempt, serviceActorId),
});

/** Read-only discovery for the orchestration server's validator handoff dispatcher (service-authenticated through
 * `serviceCommands:listValidatorHandoffs`). It decides nothing: `verifyAcceptedCandidateServiceInternal` re-checks. */
export const listValidatorHandoffsInternal = internalQuery({
  args: {
    projectId: v.id("projects"),
    repositoryId: v.id("workspaceRepositories"),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => discoverValidatorHandoffs(ctx.db, args),
});

export const retryVerification = mutation({
  args: {
    workOrderId: v.id("workOrders"),
    failedVerificationAttemptId: v.id("workflowRuns"),
    reason: v.string(),
  },
  handler: retryVerificationHandler,
});

export async function retryVerificationHandler(ctx: MutationCtx, args: {
  workOrderId: Id<"workOrders">; failedVerificationAttemptId: Id<"workflowRuns">; reason: string;
}, scheduleVerification: typeof schedulePolicyV2VerificationAttempt = schedulePolicyV2VerificationAttempt) {
    const reason = args.reason.trim();
    if (reason.length < 10 || reason.length > 1_000) {
      throw new Error("Verification recovery requires a reason between 10 and 1,000 characters.");
    }
    const [workOrder, failedAttempt] = await Promise.all([
      ctx.db.get(args.workOrderId),
      ctx.db.get(args.failedVerificationAttemptId),
    ]);
    if (!workOrder || !workOrder.projectId || !workOrder.tenantId) {
      throw new Error("WorkOrder is unavailable or unauthorized.");
    }
    const access = await requireWorkspaceAccess(ctx, workOrder.tenantId, workOrder.projectId, {
      permission: COMPANY_PERMISSIONS.DISPATCH_WORK,
    });
    assertAuthorizedDeliveryRecord(access, workOrder);
    if (!failedAttempt
      || failedAttempt.workOrderId !== workOrder._id
      || failedAttempt.projectId !== workOrder.projectId
      || failedAttempt.tenantId !== workOrder.tenantId
      || failedAttempt.attemptPurpose !== "VERIFICATION"
      || !failedAttempt.verificationAttemptBinding?.sourceAttemptId) {
      throw new Error("Only an exact terminal Verification Attempt can be retried.");
    }
    const attempts = await ctx.db.query("workflowRuns")
      .withIndex("by_work_order_attempt_purpose", (q: any) => q.eq("workOrderId", workOrder._id).eq("attemptPurpose", "VERIFICATION"))
      .collect();
    const subjectDigest = failedAttempt.verificationAttemptBinding.verificationSubjectDigest;
    const existing = attempts.find((attempt: any) => attempt._id !== failedAttempt._id
      && attempt.metadata?.retryOfWorkflowRunId === failedAttempt._id
      && !attempt.metadata?.verificationSupersededAt);
    if (existing) {
      if (existing.projectId !== workOrder.projectId || existing.tenantId !== workOrder.tenantId) {
        throw new Error("Verification recovery Attempt is outside the authorized workspace.");
      }
      return { created: false as const, workflowRun: existing };
    }
    const conflictingSameSubject = attempts.find((attempt: any) => attempt._id !== failedAttempt._id
      && attempt.verificationAttemptBinding?.verificationSubjectDigest === subjectDigest
      && !attempt.metadata?.verificationSupersededAt);
    if (conflictingSameSubject) {
      throw new Error("Verification recovery found another unsuperseded Attempt for this exact subject.");
    }
    const latest = [...attempts].sort((left, right) => right.startedAt - left.startedAt
      || String(right._id).localeCompare(String(left._id)))[0];
    if (latest?._id !== failedAttempt._id) {
      throw new Error("Verification recovery must reference the latest Attempt for this WorkOrder.");
    }
    const [sourceAttempt, verificationRun, candidateSources] = await Promise.all([
      ctx.db.get(failedAttempt.verificationAttemptBinding.sourceAttemptId),
      ctx.db.query("verificationRuns").withIndex("by_run", (q: any) => q.eq("workflowRunId", failedAttempt._id)).first(),
      ctx.db.query("workflowRuns").withIndex("by_work_order", (q: any) => q.eq("workOrderId", workOrder._id)).collect(),
    ]);
    const currentSourceAttempt = candidateSources
      .filter((attempt: any) => attempt.attemptPurpose === "IMPLEMENTATION" && Number.isFinite(attempt.candidateReadyAt))
      .sort((left: any, right: any) => (right.candidateReadyAt ?? 0) - (left.candidateReadyAt ?? 0)
        || right.startedAt - left.startedAt || String(right._id).localeCompare(String(left._id)))[0];
    const infrastructureRetry = ["FAILED", "CANCELED"].includes(failedAttempt.status)
      && Boolean(failedAttempt.metadata?.verificationSupersededAt);
    const rejectedCandidateRetry = Boolean(sourceAttempt && verificationRun
      && completedNotVerifiedRetryIssues({ workOrder, verificationAttempt: failedAttempt,
        verificationRun, sourceAttempt, currentSourceAttempt }).length === 0);
    const competingActiveSource = candidateSources.some((attempt: any) => attempt._id !== sourceAttempt?._id
      && attempt.attemptPurpose === "IMPLEMENTATION" && ["PENDING", "RUNNING", "PAUSED"].includes(attempt.status));
    const currentExecutionMatchesRejectedSubject = !workOrder.currentExecutionRunId
      || workOrder.currentExecutionRunId === failedAttempt._id
      || workOrder.currentExecutionRunId === sourceAttempt?._id;
    if (!sourceAttempt || (!infrastructureRetry && !rejectedCandidateRetry)
      || sourceAttempt.workOrderId !== workOrder._id
      || sourceAttempt.projectId !== workOrder.projectId
      || sourceAttempt.tenantId !== workOrder.tenantId
      || (verificationRun && (verificationRun.projectId !== workOrder.projectId || verificationRun.tenantId !== workOrder.tenantId))
      || sourceAttempt.attemptPurpose !== "IMPLEMENTATION"
      || sourceAttempt.workOrderRevisionNumber !== (workOrder.currentRevisionNumber ?? 1)
      || sourceAttempt.verificationSubject?.digest !== subjectDigest
      || competingActiveSource
      || (rejectedCandidateRetry && !currentExecutionMatchesRejectedSubject)
      || (infrastructureRetry && !candidateSourceCanBeVerified(sourceAttempt))) {
      throw new Error("Verification recovery source is no longer the exact current candidate.");
    }
    const now = Date.now();
    const actorId = access.membership.operatorId ? String(access.membership.operatorId) : "demo:company-administrator";
    let verificationSource = sourceAttempt;
    if (rejectedCandidateRetry && !failedAttempt.metadata?.verificationSupersededAt) {
      await ctx.db.patch(failedAttempt._id, { metadata: { ...(failedAttempt.metadata ?? {}),
        verificationSupersededAt: now, verificationSupersededReason: reason,
        verificationSupersededBy: `human:${actorId}` } });
    }
    if (rejectedCandidateRetry) {
      const subject = sourceAttempt.verificationSubject;
      if (subject?.kind !== "GIT_CANDIDATE" || !sourceAttempt.executionManifestDigest
        || !sourceAttempt.executionBaseSha || !sourceAttempt.headSha || !sourceAttempt.treeSha
        || subject.candidateSha !== sourceAttempt.headSha || subject.treeSha !== sourceAttempt.treeSha) {
        throw new Error("Rejected-candidate retry requires an exact durable Git candidate identity.");
      }
      const continuationRunId = Math.random().toString(36).slice(2, 10);
      const continuation = buildVerificationCandidateContinuation({ failedAttempt: sourceAttempt,
        continuationRunId, requestedAt: now, actorId, reason,
        failedVerificationAttemptId: String(failedAttempt._id), failedVerificationRunId: String(verificationRun!._id) });
      await assertCapabilityWorkAuthority(ctx, sourceAttempt);
      const continuationId = await ctx.db.insert("workflowRuns", { ...continuation, capabilityAuthorities: sourceAttempt.capabilityAuthorities });
      const { subjectId: _subjectId, digest: _digest, ...subjectInput } = subject;
      const continuedSubject = subject.version === 2
        ? createPrepublicationGitVerificationSubject({ ...subjectInput, sourceAttemptId: String(continuationId) } as any)
        : createGitVerificationSubject({ ...subjectInput, sourceAttemptId: String(continuationId) } as any);
      await ctx.db.patch(continuationId, { verificationSubject: continuedSubject as any, candidateReadyAt: now,
        executionBaseSha: sourceAttempt.executionBaseSha, headSha: sourceAttempt.headSha, treeSha: sourceAttempt.treeSha });
      const insertedContinuation = await ctx.db.get(continuationId);
      if (!insertedContinuation) throw new Error("Candidate continuation was not durably created.");
      verificationSource = insertedContinuation;
      await insertEvent(ctx, verificationSource, { idempotencyKey: `verification-candidate-continuation:${String(sourceAttempt._id)}:${String(continuationId)}`,
        eventType: "CANDIDATE_READY", workflowStep: "candidate-reattestation", actor: `human:${actorId}`,
        status: "COMPLETED", startedAt: now, endedAt: now, commandSummary: reason,
        metadata: { sourceAttemptId: sourceAttempt._id, failedVerificationAttemptId: failedAttempt._id,
          failedVerificationRunId: verificationRun!._id, candidateSha: sourceAttempt.headSha,
          treeSha: sourceAttempt.treeSha, sourceRevision: sourceAttempt.executionBaseSha, executorReplay: false } });
    }
    const result = await scheduleVerification(ctx, workOrder, verificationSource);
    if (result.created) {
      await ctx.db.patch(result.workflowRun._id, {
        metadata: {
          ...(result.workflowRun.metadata ?? {}),
          retryOfWorkflowRunId: failedAttempt._id,
          retryOfRunId: failedAttempt.runId,
          retryReason: reason,
          recoveryActorId: actorId,
          sourceContinuationAttemptId: rejectedCandidateRetry ? verificationSource._id : undefined,
        },
      });
      await insertEvent(ctx, result.workflowRun, {
        idempotencyKey: `verification-retry:${String(failedAttempt._id)}:${String(result.workflowRun._id)}`,
        eventType: "RETRY_STARTED",
        workflowStep: "independent-verification",
        actor: `human:${actorId}`,
        status: "PENDING",
        startedAt: now,
        commandSummary: reason,
        metadata: {
          retryOfWorkflowRunId: failedAttempt._id,
          retryOfRunId: failedAttempt.runId,
          verificationSubjectDigest: result.workflowRun.verificationAttemptBinding?.verificationSubjectDigest,
          retryOfVerificationSubjectDigest: subjectDigest,
        },
      });
    }
    return result;
}

export async function resolveVerificationCandidateProducerAttempt(ctx: any, sourceAttempt: any) {
  const seen = new Set<string>();
  let current = sourceAttempt;
  for (let depth = 0; depth < 16; depth += 1) {
    const currentId = String(current?._id ?? "");
    if (!currentId || seen.has(currentId)) {
      throw new Error("Verification candidate continuation contains a cyclic producer lineage.");
    }
    seen.add(currentId);
    const adoption = current.metadata?.validatorCandidateAdoption;
    if (adoption) {
      const predecessor = await ctx.db.get(adoption.predecessorAttemptId);
      if (!predecessor
        || predecessor.attemptPurpose !== "IMPLEMENTATION"
        || predecessor.status !== "COMPLETED"
        || predecessor.workOrderId !== adoption.predecessorWorkOrderId
        || predecessor.workOrderId === current.workOrderId
        || predecessor.missionId !== current.missionId
        || predecessor.projectId !== current.projectId
        || predecessor.tenantId !== current.tenantId
        || predecessor.repositoryId !== current.repositoryId
        || adoption.predecessorExecutionManifestDigest !== predecessor.executionManifestDigest
        || predecessor.executionBaseSha !== current.executionBaseSha
        || predecessor.headSha !== current.headSha
        || predecessor.treeSha !== current.treeSha
        || predecessor.worktree !== current.worktree
        || adoption.candidateSha !== current.headSha
        || adoption.treeSha !== current.treeSha
        || adoption.sourceRevision !== current.executionBaseSha) {
        throw new Error("Validator candidate adoption no longer matches its immutable producer lineage.");
      }
      current = predecessor;
      continue;
    }
    const continuation = current.metadata?.verificationCandidateContinuation;
    if (!continuation) return current;
    const parent = await ctx.db.get(continuation.sourceAttemptId);
    if (!parent
      || parent.attemptPurpose !== "IMPLEMENTATION"
      || parent.workOrderId !== current.workOrderId
      || parent.projectId !== current.projectId
      || parent.tenantId !== current.tenantId
      || parent.workOrderRevisionNumber !== current.workOrderRevisionNumber
      || parent.verificationContractDigest !== current.verificationContractDigest
      || continuation.sourceExecutionManifestDigest !== parent.executionManifestDigest
      || parent.repositoryId !== current.repositoryId
      || parent.executionBaseSha !== current.executionBaseSha
      || parent.headSha !== current.headSha
      || parent.treeSha !== current.treeSha
      || parent.worktree !== current.worktree
      || continuation.candidateSha !== current.headSha
      || continuation.treeSha !== current.treeSha
      || continuation.sourceRevision !== current.executionBaseSha) {
      throw new Error("Verification candidate continuation no longer matches its immutable producer lineage.");
    }
    current = parent;
  }
  throw new Error("Verification candidate continuation producer lineage exceeds the supported depth.");
}

export const resumeVerification = mutation({
  args: {
    workOrderId: v.id("workOrders"),
    sourceAttemptId: v.id("workflowRuns"),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    const reason = args.reason.trim();
    if (reason.length < 10 || reason.length > 1_000) {
      throw new Error("Verification resumption requires a reason between 10 and 1,000 characters.");
    }
    const [workOrder, sourceAttempt] = await Promise.all([
      ctx.db.get(args.workOrderId),
      ctx.db.get(args.sourceAttemptId),
    ]);
    if (!workOrder?.projectId || !workOrder.tenantId || sourceAttempt?.workOrderId !== workOrder._id) {
      throw new Error("WorkOrder or source Attempt is unavailable or unauthorized.");
    }
    const access = await requireWorkspaceAccess(ctx, workOrder.tenantId, workOrder.projectId, {
      permission: COMPANY_PERMISSIONS.DISPATCH_WORK,
    });
    assertAuthorizedDeliveryRecord(access, workOrder);
    if (sourceAttempt.status !== "COMPLETED"
      || sourceAttempt.attemptPurpose !== "IMPLEMENTATION"
      || !sourceAttempt.candidateReadyAt
      || !sourceAttempt.verificationSubject
      || sourceAttempt.workOrderRevisionNumber !== (workOrder.currentRevisionNumber ?? 1)
      || !workOrder.blockingIssue?.startsWith("Independent verification dispatch is blocked:")) {
      throw new Error("Verification resumption requires the exact current candidate whose automatic dispatch was blocked.");
    }
    const result = await schedulePolicyV2VerificationAttempt(ctx, workOrder, sourceAttempt);
    const actorId = access.membership.operatorId
      ? String(access.membership.operatorId)
      : "demo:company-administrator";
    await ctx.db.insert("activities", {
      tenantId: workOrder.tenantId,
      projectId: workOrder.projectId,
      actorType: "HUMAN",
      actorId,
      action: "VERIFICATION_DISPATCH_RESUMED",
      description: `Resumed independent verification for ${workOrder.title}`,
      targetType: "WORK_ORDER",
      targetId: workOrder._id,
      metadata: {
        sourceAttemptId: sourceAttempt._id,
        verificationAttemptId: result.workflowRun._id,
        reason,
      },
    });
    return result;
  },
});

export const scheduleVerificationInternal = serviceInternalMutation(["attempts.report"])({
  args: { sourceAttemptId: v.id("workflowRuns") },
  handler: async (ctx, args): Promise<any> => {
    const sourceAttempt = await ctx.db.get(args.sourceAttemptId);
    const workOrder = sourceAttempt?.workOrderId ? await ctx.db.get(sourceAttempt.workOrderId) : null;
    if (!sourceAttempt || !workOrder || sourceAttempt.attemptPurpose !== "IMPLEMENTATION"
      || workOrder.verificationContract?.schemaVersion !== 2
      || workOrder.verificationContract.enforcementMode !== "ENFORCED"
      || sourceAttempt.projectId !== workOrder.projectId
      || sourceAttempt.workOrderRevisionNumber !== workOrder.currentRevisionNumber) {
      throw new Error("Verification scheduling requires the exact current enforced producer lineage.");
    }
    return schedulePolicyV2VerificationAttempt(ctx, workOrder, sourceAttempt);
  },
});

export const syncCompletedVerificationOutcomeInternal = serviceInternalMutation(["verification:report"])({
  args: {
    workflowRunId: v.id("workflowRuns"),
    verificationRunId: v.id("verificationRuns"),
    verdict: v.string(),
  },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.workflowRunId);
    const verificationRun = await ctx.db.get(args.verificationRunId);
    if (!run?.workOrderId || run.status !== "COMPLETED" || run.attemptPurpose !== "VERIFICATION"
      || verificationRun?.workflowRunId !== run._id || verificationRun.status !== "COMPLETED") {
      throw new Error("Post-commit verification synchronization requires exact completed verifier evidence.");
    }
    await ctx.runMutation(internal.workOrders.syncExecutionOutcome, {
      workflowRunId: run._id,
      eventType: "RUN_COMPLETED",
      summary: `Independent Verification Attempt ${run.runId} completed with ${args.verdict}`,
    });
    const workOrder = await ctx.db.get(run.workOrderId);
    if (!workOrder) throw new Error("Verified WorkOrder disappeared before quality-gate persistence.");
    const current = await getCurrentVerificationResult(ctx, workOrder, Date.now());
    await appendCurrentVerificationQualityGateDecision(
      ctx,
      workOrder,
      current,
      `verification-result:${String(verificationRun._id)}`,
      Date.now(),
    );
    return { synced: true as const, current: current.current, eligible: current.eligible };
  },
});

async function schedulePolicyV2VerificationAttempt(ctx: any, workOrder: any, sourceAttempt: any) {
  const subject = sourceAttempt.verificationSubject;
  if (!subject || !sourceAttempt.candidateReadyAt || !candidateSourceCanBeVerified(sourceAttempt)) {
    throw new Error("Verification scheduling requires a completed candidate-ready source Attempt.");
  }
  await requireRepositoryDispatchAdmission(ctx, workOrder.projectId, sourceAttempt.repositoryId);
  const existing = (await ctx.db.query("workflowRuns")
    .withIndex("by_work_order_attempt_purpose", (q: any) => q.eq("workOrderId", workOrder._id).eq("attemptPurpose", "VERIFICATION"))
    .collect())
    .find((attempt: any) => attempt.verificationAttemptBinding?.verificationSubjectDigest === subject.digest
      && !attempt.metadata?.verificationSupersededAt);
  if (existing) return { workflowRun: existing, created: false };
  const definitions = await ctx.db.query("factoryDefinitions")
    .withIndex("by_repository", (q: any) => q.eq("repositoryId", sourceAttempt.repositoryId))
    .collect();
  let definition;
  for (const candidate of definitions) {
    if (candidate.status === "ACTIVE" && candidate.purpose === "VERIFICATION" && candidate.activeVersionId
      && await ctx.db.get(candidate.activeVersionId)) { definition = candidate; break; }
  }
  if (sourceAttempt.executionManifest?.harness?.adapter === "isolated-invocation" && sourceAttempt.executionManifest.harness.version === "3") {
    const producerVersion = await ctx.db.get(sourceAttempt.factoryDefinitionVersionId);
    const eligible = [];
    for (const candidate of definitions.filter((d: any) => d.status === "ACTIVE" && d.purpose === "VERIFICATION" && d.activeVersionId)) {
      const candidateVersion = await ctx.db.get(candidate.activeVersionId);
      if (candidateVersion?.executor?.adapter === "isolated-invocation" && candidateVersion.executor.version === "3"
        && candidateVersion.executionBackend === "isolated-container"
        && candidateVersion.harnessRuntimeArtifactDigest === producerVersion?.harnessRuntimeArtifactDigest
        && candidateVersion.verifierIds.length > 0
        && candidateVersion.verifierIds.length === producerVersion?.verifierIds.length
        && candidateVersion.verifierIds.every((id: any) => producerVersion.verifierIds.includes(id))) eligible.push(candidate);
    }
    if (eligible.length !== 1) throw new Error("Exact native verification contract requires one matching qualified Verification Factory.");
    definition = eligible[0];
  }
  if (!definition) throw new Error("Candidate is ready, but no active Verification Factory is configured for this repository.");
  const version = await ctx.db.get(definition.activeVersionId);
  if (!version || version.factoryDefinitionId !== definition._id || version.purpose !== "VERIFICATION"
    || definition.projectId !== workOrder.projectId || version.projectId !== workOrder.projectId
    || definition.tenantId !== workOrder.tenantId || version.tenantId !== workOrder.tenantId
    || version.repositoryId !== sourceAttempt.repositoryId) {
    throw new Error("Active Verification Factory version is unavailable or has the wrong purpose.");
  }
  const [repository, workflow, assessments, bindings, codeScopes, agentVersions, modelRoute, sandboxProfile] = await Promise.all([
    ctx.db.get(version.repositoryId),
    ctx.db.get(version.workflowId),
    ctx.db.query("factoryReadinessAssessments").withIndex("by_version", (q: any) => q.eq("factoryDefinitionVersionId", version._id)).collect(),
    ctx.db.query("workspaceHostBindings").withIndex("by_project", (q: any) => q.eq("projectId", version.projectId)).collect(),
    Promise.all((version.codeScopeIds ?? []).map((id: any) => ctx.db.get(id))),
    Promise.all((version.agentBindings ?? []).map((binding: any) => ctx.db.get(binding.agentVersionId))),
    version.modelCatalogId ? ctx.db.get(version.modelCatalogId) : null,
    version.sandboxProfileId ? ctx.db.get(version.sandboxProfileId) : null,
  ]);
  const now = Date.now();
  const verificationProfileFieldsPresent = hasAnyExecutionProfileBinding(version);
  const profileAdmission = version.executionProfileId
    ? await loadExecutionProfileAdmission(ctx, version.executionProfileId, now)
    : null;
  const executionProfile = profileAdmission?.profile ?? null;
  const offlineVerification = version.executionBackend === "isolated-container";
  if (offlineVerification) {
    const environment = version.environmentId ? await ctx.db.get(version.environmentId) : null;
    assertQualificationActivation({ definition, version, environment,
      configuredEnvironmentId: process.env.MC_OFFLINE_QUALIFICATION_ENVIRONMENT_ID, now });
    if (!executionProfile || !isNoInferenceConstraint(executionProfile.immutableSnapshot?.modelRoute)
      || sourceAttempt.executionManifest?.version !== "factory-execution-manifest/v4"
      || subject.provider !== "LOCAL_GIT" || workOrder.riskLevel !== "LOW"
      || (workOrder.dataBoundaries?.length ?? 0) !== 0
      || (version.agentBindings?.length ?? 0) !== 0 || version.modelCatalogId || version.modelRouteSnapshot
      || (workflow?.metadata?.allowedTools?.length ?? 0) !== 0) {
      throw new Error("Offline verification requires exact synthetic non-inference Factory authority.");
    }
  }
  const executionProfileReady = !verificationProfileFieldsPresent || Boolean(
    executionProfile
    && profileAdmission?.eligible
    && executionProfile.projectId === version.projectId
    && executionProfileProjectionBlockers({
      profileId: String(executionProfile._id),
      profileSnapshot: executionProfile.immutableSnapshot,
      profileDigest: executionProfile.profileDigest,
      qualificationSnapshot: executionProfile.qualificationSnapshot,
      qualificationDigest: executionProfile.qualificationDigest!,
      projection: executionProfileProjectionFromFactoryVersion(version),
    }).length === 0
    && executionProfileScopeBlockers(executionProfile, {
      workloadClass: "VERIFICATION",
      riskClass: version.riskBoundary,
      isolation: "READ_ONLY",
    }).length === 0
  );
  const assessment = assessments.sort((left: any, right: any) => right.assessedAt - left.assessedAt)[0];
  const frozenHarness = resolveFrozenHarnessBinding(version);
  const versionProfileSnapshot = version.executionProfileSnapshot as Record<string, any> | undefined;
  const adapterRuntimeArtifact = resolveHarnessAdapterRuntimeArtifact(
    version.executor,
    versionProfileSnapshot?.harness?.source === "EXTERNAL_FROZEN"
      ? frozenHarness.runtimeArtifact
      : undefined,
  );
  const executionBackend = version.executionBackend ?? "persistent-worker";
  const workflowModelRoute = (() => {
    try {
      return resolveFactoryWorkflowModelRoute({
        workflow,
        agentBindings: version.agentBindings ?? [],
        agentVersions,
      });
    } catch {
      return null;
    }
  })();
  const repositoryDataClassification = normalizeRepositoryDataClassification(repository?.dataClassification);
  const remoteExecutionPolicy = evaluateRepositoryRemoteExecutionPolicy({
    executionBackend,
    repositoryDataClassification,
    sandboxProfileSnapshot: sandboxProfile?.immutableSnapshot,
    dataBoundaryCount: workOrder.dataBoundaries?.length ?? 0,
  });
  const requiredSandboxCapabilities = executionBackend === "remote-sandbox"
    ? ["git-worktree", "read-only", "remote-sandbox", "sandbox-provider:exe-dev"]
    : ["git-worktree", "read-only", ...(offlineVerification
      ? (executionProfile?.immutableSnapshot as any)?.requiredSandboxCapabilities ?? []
      : [])];
  const bindingEligibility = repository ? bindings.map((binding: any) => ({ binding, eligibility: factoryWorkerEligibility({
    worker: {
      workerId: binding.hostId,
      status: binding.status,
      dirty: binding.dirty,
      capacity: binding.capacity,
      workerRuntime: binding.workerRuntime ? {
        ...binding.workerRuntime,
        repositoryAccess: binding.workerRuntime.repositoryAccess.map((item: any) => ({ ...item, repositoryId: String(item.repositoryId) })),
        factoryVersionBindings: binding.workerRuntime.factoryVersionBindings?.map((item: any) => ({
          ...item,
          factoryDefinitionVersionId: String(item.factoryDefinitionVersionId),
          repositoryId: String(item.repositoryId),
        })),
      } : undefined,
    },
    requirements: {
      repositoryId: String(repository._id),
      executor: {
        adapter: frozenHarness.adapter,
        version: frozenHarness.version,
        capabilityManifestSha256: frozenHarness.capabilityManifestSha256,
        effectiveConfigSha256: frozenHarness.effectiveConfigSha256,
        runtimeArtifactSha256: adapterRuntimeArtifact.runtimeArtifactSha256,
        requireFactoryVersionRuntimeArtifactBinding: Boolean(version.harnessRuntimeArtifactDigest),
      },
      executionRuntimeArtifactSha256: frozenHarness.runtimeArtifactSha256,
      provider: workflowModelRoute?.provider ?? null,
      model: workflowModelRoute?.modelId ?? null,
      ...(offlineVerification ? { inferenceConstraint: NO_INFERENCE_CONSTRAINT } : {}),
      harnessCapabilities: offlineVerification
        ? (executionProfile?.immutableSnapshot as any)?.requiredHarnessCapabilities ?? []
        : factoryHarnessCapabilityRequirements("READ_ONLY"),
      isolation: "READ_ONLY",
      sandboxCapabilities: requiredSandboxCapabilities,
      executionBackend,
      factoryDefinitionVersionId: String(version._id),
      factoryConfigurationDigest: version.configurationDigest,
      modelRouteDigest: version.modelRouteDigest,
      sandboxProfileDigest: version.sandboxProfileDigest,
    },
    activeWorkerLeaseCount: 0,
    now,
  }) })) : [];
  const eligibleBindings = bindingEligibility
    .filter(({ eligibility }: any) => eligibility.eligible)
    .map(({ binding }: any) => binding);
  const host: any = repository ? selectCurrentFactoryHost(eligibleBindings as any[], repository.repository, now) : null;
  if (offlineVerification && isLocalQualificationRepository(repository)) {
    if (!host) throw new Error("Offline verifier requires a current admitted local repository host.");
    const localAdmission = await loadLocalRepositoryAdmission(ctx, repository, now, version);
    assertLocalRepositoryHost(localAdmission.admission, localAdmission.digest, host, now);
    if (sourceAttempt.executionManifest?.repository?.admissionDigest !== localAdmission.digest) {
      throw new Error("Offline verifier source does not match the current frozen local repository admission.");
    }
  }
  if (!repository || repository._id !== sourceAttempt.repositoryId || repository.status !== "READY"
    || repositoryDataClassification === "UNCLASSIFIED"
    || repositoryDataClassification !== (version.repositoryDataClassification ?? "UNCLASSIFIED")
    || !remoteExecutionPolicy.allowed
    || !workflow?.active || !assessment || assessment.status !== "PASS" || assessment.expiresAt <= now
    || assessment.configurationDigest !== version.configurationDigest || !host || host.dirty
    || agentVersions.some((agentVersion: any) => !agentVersion)
    || !executionProfileReady
    || (!offlineVerification && (!workflowModelRoute || !modelRoute || !factoryWorkflowModelRouteMatches({
      workflow,
      agentBindings: version.agentBindings ?? [],
      agentVersions,
    }, version.modelRouteSnapshot as any)
    || !frozenFactoryModelRouteEligible({
      route: modelRoute,
      version,
      harness: frozenHarness,
      executionBackend,
    })))
    || (executionBackend === "remote-sandbox" && (
      !sandboxProfile
      || sandboxProfile.profileDigest !== version.sandboxProfileDigest
      || !sandboxProfileProductionEligible(sandboxProfile)
    ))) {
    const reasons = [
      !repository || repository._id !== sourceAttempt.repositoryId || repository.status !== "READY" ? "REPOSITORY" : null,
      repositoryDataClassification === "UNCLASSIFIED" || repositoryDataClassification !== (version.repositoryDataClassification ?? "UNCLASSIFIED")
        ? "CLASSIFICATION" : null,
      !remoteExecutionPolicy.allowed ? "REMOTE_EXECUTION_POLICY" : null,
      !workflow?.active ? "WORKFLOW" : null,
      !assessment || assessment.status !== "PASS" || assessment.expiresAt <= now
        || assessment.configurationDigest !== version.configurationDigest ? "ASSESSMENT" : null,
      !host || host.dirty ? `HOST:${bindingEligibility.map(({ binding, eligibility }: any) =>
        `${binding.hostId}=${eligibility.eligible ? "ELIGIBLE" : eligibility.reason}`).join("|") || "NONE"}` : null,
      agentVersions.some((agentVersion: any) => !agentVersion) ? "AGENT_VERSION" : null,
      !executionProfileReady ? "EXECUTION_PROFILE" : null,
      !offlineVerification && !workflowModelRoute ? "MODEL_ROUTE" : null,
      executionBackend === "remote-sandbox" && !sandboxProfile ? "SANDBOX_PROFILE" : null,
    ].filter(Boolean);
    throw new Error(`Candidate is ready, but the active Verification Factory no longer has current readiness for the exact repository and host (${reasons.join(",")}).`);
  }
  const runId = Math.random().toString(36).slice(2, 10);
  const executorInvocationId = `verification:${runId}`;
  const worktree = `${host.checkoutRoot.replace(/\/+$/, "")}/.mission-control/worktrees/verify-${runId}`;
  const workflowSnapshot = snapshotWorkflowDefinition(workflow);
  const steps = workflow.steps.map((step: any, index: number) => ({
    stepId: step.id,
    status: "PENDING" as const,
    dependsOn: step.dependsOn ?? (index > 0 ? [workflow.steps[index - 1].id] : []),
    kind: step.kind ?? "VERIFY",
    modelTier: step.modelTier,
    isolation: "READ_ONLY" as const,
    failurePolicy: step.failurePolicy ?? "BLOCK",
    retryCount: 0,
  }));
  const binding = {
    sourceAttemptId: sourceAttempt._id,
    workOrderId: workOrder._id,
    workOrderRevisionNumber: workOrder.currentRevisionNumber ?? 1,
    verificationContractDigest: workOrder.verificationContractDigest,
    verificationSubject: subject,
    verificationSubjectDigest: subject.digest,
  };
  // Validate the frozen plan before the first write. The actual immutable plan
  // is compiled again after Convex allocates the verifier Attempt identity.
  compilePolicyV2VerificationPlan({
    now,
    workOrder,
    sourceAttempt,
    verificationAttemptId: "verification-attempt-precheck",
    verificationSubject: subject,
    factoryDefinitionId: String(definition._id),
    factoryDefinitionVersionId: String(version._id),
    executorInvocationId,
  });
  const [mission, policy, task] = await Promise.all([
    workOrder.missionId ? ctx.db.get(workOrder.missionId) : null,
    version.policyEnvelopeId ? ctx.db.get(version.policyEnvelopeId) : null,
    sourceAttempt.parentTaskId ? ctx.db.get(sourceAttempt.parentTaskId) : null,
  ]);
  const executionCostAuthorization = offlineVerification
    ? await reserveOfflineAttemptBudget(ctx, { runId, version, workOrder, mission, policy, now })
    : undefined;
  if (offlineVerification && (!task || task.workOrderId !== workOrder._id)) {
    throw new Error("Offline verifier requires the exact producer Task identity.");
  }
  // The initial insert and the manifest patch are one serializable mutation.
  // No claim can observe the intermediate row without its frozen authority.
  await assertCapabilityWorkAuthority(ctx, sourceAttempt);
  const workflowRunId = await ctx.db.insert("workflowRuns", {
    capabilityAuthorities: sourceAttempt.capabilityAuthorities,
    tenantId: workOrder.tenantId,
    runId,
    workflowId: workflow.workflowId,
    workflowVersion: workflow.version,
    workflowSnapshot,
    projectId: workOrder.projectId,
    missionId: workOrder.missionId,
    missionRole: workOrder.missionRole,
    workOrderId: workOrder._id,
    parentTaskId: task?._id,
    workOrderRevisionNumber: workOrder.currentRevisionNumber ?? 1,
    workOrderRevisionId: workOrder.currentRevisionId,
    verificationContractDigest: workOrder.verificationContractDigest,
    factoryDefinitionVersionId: version._id,
    factoryConfigurationDigest: version.configurationDigest,
    executionProfileId: version.executionProfileId,
    executionProfileKey: version.executionProfileKey,
    executionProfileVersion: version.executionProfileVersion,
    executionProfileDigest: version.executionProfileDigest,
    executionProfileSnapshot: version.executionProfileSnapshot,
    executionProfileQualificationDigest: version.executionProfileQualificationDigest,
    executionProfileQualificationSnapshot: version.executionProfileQualificationSnapshot,
    factoryPurpose: "VERIFICATION",
    attemptPurpose: "VERIFICATION",
    executorInvocationId,
    qualityContractDigest: workOrder.qualityContractDigest,
    planningRepositorySha: workOrder.planningRepositorySha,
    repositoryId: repository._id,
    hostBindingId: host._id,
    policyEnvelopeId: version.policyEnvelopeId,
    environmentId: version.environmentId,
    executorAdapter: version.executor.adapter,
    executorVersion: version.executor.version,
    branch: sourceAttempt.branch,
    worktree,
    allowedTools: Array.isArray(workflow.metadata?.allowedTools) ? workflow.metadata.allowedTools : [],
    approvedCodeScopeIds: version.codeScopeIds,
    isMutating: false,
    verificationAttemptBinding: binding,
    status: "PENDING",
    currentStepIndex: 0,
    totalSteps: steps.length,
    steps,
    context: { source: "policy-v2-verification-scheduler", sourceAttemptId: sourceAttempt._id, verificationSubjectDigest: subject.digest },
    topology: workflow.topology ?? "LINEAR",
    maxConcurrency: 1,
    initialInput: `Verify immutable subject ${subject.digest}`,
    executionEnvironment: workOrder.executionEnvironment ?? "LOCAL",
    executorHostId: host.hostId,
    checkpointSummary: "Exact candidate ready; awaiting independent Verification Factory claim.",
    checkpointAt: now,
    stopCondition: "Stop on subject mismatch, isolation failure, policy failure, or incomplete required evidence.",
    escalationOwner: workOrder.ownerMemberId ? String(workOrder.ownerMemberId) : workOrder.requestedBy,
    startedAt: now,
    metadata: { sourceAttemptId: sourceAttempt._id, verificationSubjectDigest: subject.digest },
    ...(executionCostAuthorization ? {
      executionCostAuthorization,
      budgetUsd: executionCostAuthorization.hardLimitUsd,
      reservedCostUsd: executionCostAuthorization.reservedCostUsd,
      spentUsd: 0,
    } : {}),
  });
  const plan = compilePolicyV2VerificationPlan({
    now,
    workOrder,
    sourceAttempt,
    verificationAttemptId: String(workflowRunId),
    verificationSubject: subject,
    factoryDefinitionId: String(definition._id),
    factoryDefinitionVersionId: String(version._id),
    executorInvocationId,
  });
  const commonManifestInput: any = {
    runId,
    missionId: workOrder.missionId ? String(workOrder.missionId) : undefined,
    missionPlanId: workOrder.missionPlanId ? String(workOrder.missionPlanId) : undefined,
    missionPlanVersion: workOrder.missionPlanRevision,
    planningRepositorySha: workOrder.planningRepositorySha,
    qualityContractDigest: workOrder.qualityContractDigest,
    workOrderId: String(workOrder._id),
    workOrderRevisionNumber: workOrder.currentRevisionNumber ?? 1,
    workOrderRevisionId: workOrder.currentRevisionId ? String(workOrder.currentRevisionId) : undefined,
    taskId: task ? String(task._id) : undefined,
    task: task ? { title: task.title, description: task.description } : undefined,
    factoryDefinitionVersionId: String(version._id),
    factoryConfigurationDigest: version.configurationDigest,
    factoryPurpose: "VERIFICATION",
    repositoryId: String(repository._id),
    providerRepositoryId: repository.providerRepositoryId,
    repository: repository.repository,
    repositoryAdmissionDigest: version.repositoryAdmissionDigest,
    repositoryDataClassification,
    defaultBranch: repository.defaultBranch,
    baseSha: subject.kind === "GIT_CANDIDATE" ? subject.candidateSha : sourceAttempt.headSha,
    branch: sourceAttempt.branch,
    worktree,
    executor: frozenHarness,
    executionBackend,
    executionProfile: executionProfile ? {
      profileId: String(version.executionProfileId),
      profileKey: version.executionProfileKey!,
      version: version.executionProfileVersion!,
      profileDigest: version.executionProfileDigest!,
      profileSnapshot: version.executionProfileSnapshot!,
      qualificationDigest: version.executionProfileQualificationDigest!,
      qualificationSnapshot: version.executionProfileQualificationSnapshot!,
    } : undefined,
    sandboxProfile: { isolation: "READ_ONLY", requiredCapabilities: requiredSandboxCapabilities },
    sandbox: executionBackend === "remote-sandbox" ? {
      resourceName: factorySandboxResourceName({ projectId: String(version.projectId), workflowRunId: runId, attemptId: runId }),
      profileId: String(sandboxProfile!._id), profileDigest: sandboxProfile!.profileDigest,
      profileSnapshot: sandboxProfile!.immutableSnapshot, supervisorVersion: "mission-control-supervisor/v1",
      resultContract: { schema: "factory-sandbox-result/v1", independentHostValidationRequired: true },
      credentialGrants: [{ kind: "INFERENCE", secretValueIncluded: false, githubAuthority: "NONE", providerAuthority: "NONE" }],
      teardown: { credentialsRevokedBeforePublication: true, resourceAbsenceRequiredBeforePublication: true },
    } : undefined,
    workflow: workflowSnapshot,
    workOrder: {
      title: workOrder.title, desiredOutcome: workOrder.desiredOutcome, context: workOrder.context,
      requirements: workOrder.requirements, acceptanceCriteria: workOrder.acceptanceCriteria,
      constraints: workOrder.constraints, positiveConstraints: workOrder.positiveConstraints,
      negativeConstraints: workOrder.negativeConstraints, dataBoundaries: workOrder.dataBoundaries,
      changeBudget: workOrder.changeBudget, verificationContract: workOrder.verificationContract,
      autonomyLevel: workOrder.autonomyLevel, riskLevel: workOrder.riskLevel,
      riskReasons: workOrder.riskReasons, requiredApprovals: workOrder.requiredApprovals,
      sourceOfTruthRefs: workOrder.sourceOfTruthRefs,
    },
    agentBindings: (version.agentBindings ?? []).map((agentBinding: any, index: number) => ({
      workflowAgentId: agentBinding.workflowAgentId, agentVersionId: String(agentBinding.agentVersionId),
      agentVersion: agentVersions[index].version, genomeHash: agentVersions[index].genomeHash,
      promptBundleHash: agentVersions[index].genome.promptBundleHash,
      toolManifestHash: agentVersions[index].genome.toolManifestHash, model: agentVersions[index].genome.modelConfig,
    })),
    codeScopes: codeScopes.map((scope: any) => ({ id: String(scope._id), slug: scope.slug, includePaths: scope.includePaths, excludePaths: scope.excludePaths })),
    allowedTools: Array.isArray(workflow.metadata?.allowedTools) ? workflow.metadata.allowedTools : [],
    maxAttempts: version.budget.maxAttempts,
    maxCostUsd: version.budget.maxCostUsd,
    maxRuntimeMinutes: version.budget.maxRuntimeMinutes,
    initialContext: { verificationSubjectDigest: subject.digest, sourceAttemptId: String(sourceAttempt._id) },
  };
  const executionManifest = offlineVerification
    ? buildFactoryExecutionManifest({
        ...commonManifestInput,
        modelRoute: undefined,
        sandbox: undefined,
        missionPlanDigest: sourceAttempt.executionManifest?.causation?.missionPlanDigest,
        budgetReservationId: runId,
        verification: {
          subject,
          verificationPlanDigest: plan.planDigest,
          candidateContent: renderMarkdownCandidate(sourceAttempt.executionManifest?.workflow?.steps?.[0]?.operation).content,
        },
      })
    : buildFactoryExecutionManifest({
        ...commonManifestInput,
        modelRoute: {
          catalogId: String(modelRoute!._id), routeDigest: modelRoute!.routeDigest,
          routeSnapshot: modelRoute!.routeSnapshot, qualificationDigest: modelRoute!.qualificationDigest,
          qualificationSnapshot: modelRoute!.qualificationSnapshot,
        },
      });
  const nativeAuthorization = executionCostAuthorization
    ? await freezeNativeEngineeringTariff(ctx, executionCostAuthorization, executionManifest.manifest, mission) : undefined;
  await ctx.db.patch(workflowRunId, { executionManifest: executionManifest.manifest, executionManifestDigest: executionManifest.digest,
    ...(nativeAuthorization ? { executionCostAuthorization: nativeAuthorization } : {}) });
  const verificationRunId = await ctx.db.insert("verificationRuns", {
    tenantId: workOrder.tenantId,
    projectId: workOrder.projectId,
    missionId: workOrder.missionId,
    workOrderId: workOrder._id,
    workflowRunId,
    sourceAttemptId: sourceAttempt._id,
    idempotencyKey: `policy-v2:${String(workOrder._id)}:${subject.digest}:${String(workflowRunId)}`,
    engineVersion: "verification-engine/v2",
    workOrderRevisionNumber: workOrder.currentRevisionNumber ?? 1,
    verificationContractDigest: workOrder.verificationContractDigest,
    verificationSubject: subject,
    verificationSubjectId: subject.subjectId,
    verificationSubjectDigest: subject.digest,
    verificationPlan: plan,
    verificationPlanId: plan.planId,
    verificationPlanDigest: plan.planDigest,
    sourceRevision: sourceAttempt.executionBaseSha,
    candidateRevision: subject.kind === "GIT_CANDIDATE" ? subject.candidateSha : subject.outputSnapshotContentHash,
    status: "PLANNED",
    checks: [],
    criterionCoverage: [],
    requiredRisks: plan.requiredRisks,
    discoveredRisks: [],
    requirementsPassed: 0,
    requirementsFailed: 0,
    violations: [],
    approvalRequirements: workOrder.requiredApprovals,
    riskLevel: workOrder.riskLevel,
    riskReasons: workOrder.riskReasons,
    verdictReasons: ["Verification Attempt is planned for the exact immutable subject."],
    startedAt: now,
    createdAt: now,
  });
  await insertEvent(ctx, { ...sourceAttempt, _id: workflowRunId, runId, steps, currentStepIndex: 0 }, {
    idempotencyKey: `verification-attempt-dispatched:${runId}`,
    eventType: "VERIFICATION_ATTEMPT_DISPATCHED",
    workflowStep: "independent-verification",
    actor: "service:factory-control-plane",
    status: "PENDING",
    startedAt: now,
    commandSummary: `Verification Attempt ${runId} bound to source Attempt ${sourceAttempt.runId}`,
    metadata: { sourceAttemptId: sourceAttempt._id, verificationRunId, verificationPlanId: plan.planId, verificationPlanDigest: plan.planDigest },
  });
  await ctx.db.patch(workOrder._id, {
    currentExecutionRunId: workflowRunId,
    state: "AWAITING_VERIFICATION",
    verificationStatus: "PENDING",
    blockingIssue: undefined,
    requiredHumanAction: "Independent Verification Factory is evaluating the exact immutable candidate.",
    updatedAt: now,
  });
  return { workflowRun: await ctx.db.get(workflowRunId), verificationRunId, created: true };
}

async function persistSandboxPacket(ctx: any, run: any, packet: any, leaseId: string) {
  const sandbox = packet.sandbox;
  const credential = packet.credential;
  if (!sandbox && !credential) return undefined;
  const manifest = run.executionManifest as any;
  if (factoryExecutionManifestBackend(manifest) !== "remote-sandbox"
    || !manifest.sandbox?.profileId
    || !manifest.sandbox?.profileDigest) {
    throw new Error("Sandbox lifecycle reports require a remote Factory Attempt binding.");
  }
  let allocation = await ctx.db.query("sandboxAllocations")
    .withIndex("by_run", (q: any) => q.eq("workflowRunId", run._id))
    .order("desc")
    .first();
  if (sandbox?.operation === "REQUESTED") {
    const request = sandbox.request;
    if (!request || request.workflowRunId !== String(run._id) || request.attemptId !== run.runId
      || request.attemptLeaseId !== leaseId || request.manifestDigest !== run.executionManifestDigest
      || request.sourceSha !== manifest.repository?.baseSha
      || request.profile?.schema !== "factory-sandbox-profile/v1"
      || request.resourceName !== manifest.sandbox.resourceName
      || `sha256:${computeCanonicalHash({ namespace: "factory-sandbox-profile/v1", value: request.profile })}` !== manifest.sandbox.profileDigest
      || request.profile?.profileKey !== manifest.sandbox.profileSnapshot?.profileKey) {
      throw new Error("Sandbox allocation request does not match the active Attempt lease and frozen manifest.");
    }
    if (!allocation) {
      const allocationId = await ctx.db.insert("sandboxAllocations", {
        tenantId: run.tenantId,
        projectId: run.projectId,
        workOrderId: run.workOrderId,
        workflowRunId: run._id,
        factoryDefinitionVersionId: run.factoryDefinitionVersionId,
        attemptId: run.runId,
        attemptLeaseId: leaseId,
        manifestDigest: run.executionManifestDigest,
        profileId: manifest.sandbox.profileId,
        profileDigest: manifest.sandbox.profileDigest,
        profileSnapshot: request.profile,
        sourceSha: request.sourceSha,
        provider: request.profile.provider,
        resourceName: request.resourceName,
        state: "REQUESTED",
        requestedAt: request.requestedAt,
        updatedAt: Date.now(),
      });
      await ctx.db.patch(run._id, { sandboxAllocationId: allocationId });
      allocation = await ctx.db.get(allocationId);
    } else if (allocation.resourceName !== request.resourceName || allocation.attemptLeaseId !== leaseId) {
      throw new Error("Attempt already has a different sandbox allocation journal.");
    }
  } else if (sandbox) {
    if (!allocation) throw new Error("Sandbox provider mutation cannot be recorded before the allocation request journal.");
    if (sandbox.resourceName && sandbox.resourceName !== allocation.resourceName) throw new Error("Sandbox lifecycle resource name does not match the Attempt journal.");
    if (sandbox.operation === "UPDATED") {
      const update = sandbox.allocation ?? {};
      const states = ["ALLOCATING", "READY", "RUNNING", "RESULT_READY", "CANCELING", "TERMINATING", "TERMINATED", "FAILED", "ORPHANED"];
      if (!states.includes(update.state) || update.provider !== allocation.provider || update.resourceName !== allocation.resourceName) throw new Error("Sandbox allocation update is invalid.");
      await ctx.db.patch(allocation._id, definedPatch({
        providerResourceId: optionalText(update.providerResourceId, 500),
        state: update.state,
        createdAt: finiteNumber(update.createdAt),
        readyAt: finiteNumber(update.readyAt),
        startedAt: finiteNumber(update.startedAt),
        lastHeartbeatAt: finiteNumber(update.lastHeartbeatAt),
        resultDigest: optionalText(update.resultDigest, 200),
        privatePreviewUrl: safePrivatePreview(update.privatePreviewUrl),
        providerMetadata: update.providerMetadata,
        updatedAt: Date.now(),
      }));
      if (update.resultDigest) await ctx.db.patch(run._id, { sandboxResultDigest: update.resultDigest });
    } else if (sandbox.operation === "RESULT") {
      const result = sandbox.result ?? {};
      if (!String(result.digest ?? "").startsWith("sha256:") || !["COMPLETED", "FAILED", "CANCELED", "TIMED_OUT"].includes(result.status)) throw new Error("Sandbox result journal is invalid.");
      await ctx.db.patch(allocation._id, {
        state: "RESULT_READY",
        resultDigest: result.digest,
        resultStatus: result.status,
        providerCostUsd: finiteNumber(result.providerCostUsd),
        inferenceCostUsd: finiteNumber(result.inferenceCostUsd),
        updatedAt: Date.now(),
      });
      await ctx.db.patch(run._id, { sandboxResultDigest: result.digest });
    } else if (sandbox.operation === "TERMINATED" || sandbox.operation === "ORPHAN_RECONCILED") {
      const receipt = sandbox.receipt ?? {};
      if (receipt.resourceName !== allocation.resourceName
        || receipt.providerResourceId !== allocation.providerResourceId
        || receipt.resourceAbsent !== true
        || !Number.isFinite(receipt.confirmedAbsentAt)) throw new Error("Sandbox teardown receipt does not prove exact resource absence.");
      await ctx.db.patch(allocation._id, {
        state: "TERMINATED",
        terminationRequestedAt: finiteNumber(receipt.requestedAt),
        terminatedAt: receipt.confirmedAbsentAt,
        resourceAbsentAt: receipt.confirmedAbsentAt,
        teardownReceipt: receipt,
        updatedAt: Date.now(),
      });
      await ctx.db.patch(run._id, { sandboxTeardownVerifiedAt: receipt.confirmedAbsentAt });
    } else if (sandbox.operation === "FAILED") {
      const failureClass = ["RETRYABLE_INFRA", "RETRYABLE_EXECUTION", "NON_RETRYABLE_RESULT", "UNKNOWN"].includes(sandbox.failureClass)
        ? sandbox.failureClass
        : "UNKNOWN";
      const retryable = failureClass === "RETRYABLE_INFRA" || failureClass === "RETRYABLE_EXECUTION";
      if (sandbox.retryable !== undefined && sandbox.retryable !== retryable) {
        throw new Error("Sandbox failure retry decision conflicts with its failure class.");
      }
      await ctx.db.patch(allocation._id, {
        state: "FAILED",
        failureReason: optionalText(sandbox.reason, 2_000),
        failureClass,
        failureCode: optionalText(sandbox.failureCode, 200) ?? "REMOTE_UNCLASSIFIED",
        retryable,
        updatedAt: Date.now(),
      });
    } else {
      throw new Error("Sandbox lifecycle operation is unsupported.");
    }
    allocation = await ctx.db.get(allocation._id);
  }

  if (credential) {
    if (!allocation) throw new Error("Attempt credential cannot be recorded without a sandbox allocation journal.");
    if (credential.operation === "ISSUED") {
      const grant = credential.grant ?? {};
      const profile = manifest.sandbox.profileSnapshot;
      if (!/^mc-attempt-[a-f0-9]{20}$/.test(grant.grantKey ?? "")
        || !grant.externalCredentialId
        || !/^sha256:[a-f0-9]{64}$/i.test(grant.secretFingerprint ?? "")
        || grant.environmentVariable !== "OPENAI_API_KEY"
        || grant.provider !== "OPENROUTER"
        || !Number.isFinite(grant.maxCostUsd)
        || grant.maxCostUsd !== profile?.spend?.maxUsd
        || !Number.isFinite(grant.issuedAt)
        || grant.issuedAt > Date.now() + 60_000
        || !Number.isFinite(grant.expiresAt)
        || grant.expiresAt <= Date.now()
        || grant.expiresAt > grant.issuedAt + profile.runtime.maxRuntimeMs + 30_000) {
        throw new Error("Attempt credential grant is invalid.");
      }
      const existing = await ctx.db.query("sandboxCredentialGrants")
        .withIndex("by_grant_key", (q: any) => q.eq("grantKey", grant.grantKey))
        .first();
      if (!existing) {
        await ctx.db.insert("sandboxCredentialGrants", {
          tenantId: run.tenantId,
          projectId: run.projectId,
          workflowRunId: run._id,
          sandboxAllocationId: allocation._id,
          attemptId: run.runId,
          attemptLeaseId: leaseId,
          grantKey: grant.grantKey,
          provider: grant.provider,
          externalCredentialId: grant.externalCredentialId,
          environmentVariable: "OPENAI_API_KEY",
          secretFingerprint: grant.secretFingerprint,
          maxCostUsd: grant.maxCostUsd,
          issuedAt: grant.issuedAt,
          expiresAt: grant.expiresAt,
          state: "ISSUED",
          updatedAt: Date.now(),
        });
      }
    } else if (credential.operation === "REVOKED") {
      const receipt = credential.receipt ?? {};
      const existing = await ctx.db.query("sandboxCredentialGrants")
        .withIndex("by_grant_key", (q: any) => q.eq("grantKey", receipt.grantKey))
        .first();
      if (!existing || existing.workflowRunId !== run._id
        || receipt.externalCredentialId !== existing.externalCredentialId
        || receipt.revoked !== true
        || !Number.isFinite(receipt.requestedAt)
        || !Number.isFinite(receipt.revokedAt)
        || receipt.revokedAt < receipt.requestedAt) throw new Error("Attempt credential revocation receipt is invalid.");
      await ctx.db.patch(existing._id, {
        state: "REVOKED",
        revocationRequestedAt: finiteNumber(receipt.requestedAt),
        revokedAt: finiteNumber(receipt.revokedAt) ?? Date.now(),
        updatedAt: Date.now(),
      });
    } else {
      throw new Error("Attempt credential lifecycle operation is unsupported.");
    }
  }
  return { allocationId: allocation?._id };
}

function containsCredentialSecret(value: unknown): boolean {
  if (typeof value === "string") return /\bsk-or-v1-[A-Za-z0-9_-]+|\bgh[pousr]_[A-Za-z0-9_]+/.test(value);
  if (Array.isArray(value)) return value.some(containsCredentialSecret);
  if (!value || typeof value !== "object") return false;
  return Object.entries(value as Record<string, unknown>).some(([key, item]) =>
    ["secret", "token", "privatekey", "managementkey", "apikey"].includes(key.toLowerCase())
    || containsCredentialSecret(item)
  );
}

function definedPatch(input: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));
}

function safePrivatePreview(value: unknown) {
  if (typeof value !== "string" || !value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !url.hostname.endsWith(".exe.xyz")) throw new Error();
    return url.toString();
  } catch {
    throw new Error("Sandbox preview URL is not an authenticated private exe.dev endpoint.");
  }
}

async function factoryLeaseRegistrationIsCurrent(ctx: any, run: any) {
  if (!run.lease) return false;
  const repository = run.repositoryId ? await ctx.db.get(run.repositoryId) : null;
  const canonicalOfflineLocal = (run.executionManifest as any)?.version === "factory-execution-manifest/v4"
    || run.executionManifest?.repository?.mode === "LOCAL_SYNTHETIC_QUALIFICATION";
  if (canonicalOfflineLocal && isLocalQualificationRepository(repository)) {
    try {
      if (!run.lease.workerId || !run.lease.workerSessionId
        || !Number.isSafeInteger(run.lease.workerGeneration) || run.lease.workerGeneration < 1
        || !run.factoryDefinitionVersionId || !run.executionProfileId) return false;
      const version = await ctx.db.get(run.factoryDefinitionVersionId);
      if (!version || !repository) return false;
      const localAdmission = await loadLocalRepositoryAdmission(ctx, repository, Date.now(), version);
      const host = run.hostBindingId ? await ctx.db.get(run.hostBindingId) : null;
      assertLocalRepositoryHost(localAdmission.admission, localAdmission.digest, host, Date.now());
      const profileAdmission = await loadExecutionProfileAdmission(ctx, run.executionProfileId, Date.now());
      if (!profileAdmission.eligible || profileAdmission.profile?.profileDigest !== run.executionProfileDigest) return false;
    } catch {
      return false;
    }
  }
  if (!run.lease.workerId && !run.lease.workerSessionId && run.lease.workerGeneration === undefined) {
    return true;
  }
  const host = run.hostBindingId ? await ctx.db.get(run.hostBindingId) : null;
  return factoryLeaseMatchesCurrentRegistration(run.lease, host ?? undefined);
}

async function assertFactoryPullRequestArtifact(
  ctx: any,
  run: any,
  artifact: any,
  revisions: { headSha?: string; sourceRevision?: string },
) {
  if (!run.repositoryId || !run.branch || !run.executionManifestDigest || !revisions.headSha) {
    throw new Error("Factory pull-request artifact is missing its frozen Attempt lineage.");
  }
  const sourceRevision = frozenFactorySourceRevision(run, artifact?.metadata?.sourceRevision);
  if (revisions.sourceRevision !== undefined && revisions.sourceRevision !== sourceRevision) {
    throw new Error("Publication receipt source differs from the frozen execution manifest.");
  }
  const subject = run.verificationSubject;
  if (subject?.kind === "GIT_CANDIDATE" && subject.provider === "LOCAL_GIT") {
    throw new Error("A legacy local attestation cannot authorize publication; use a new governed pre-publication Attempt.");
  }
  if (run.executionManifest?.repository?.verificationPublicationOrder === "VERIFY_BEFORE_PUBLICATION" && subject?.version !== 2) {
    throw new Error("Publication requires the admitted pre-publication subject and consumed permit.");
  }
  if (subject?.kind === "GIT_CANDIDATE"
    && (artifact?.metadata?.headSha !== subject.candidateSha
      || artifact?.metadata?.treeSha !== subject.treeSha
      || (subject.version === 1 && (artifact?.metadata?.providerPullRequestId !== subject.pullRequest.providerPullRequestId
        || artifact?.metadata?.pullRequestNumber !== subject.pullRequest.number
        || artifact?.metadata?.pullRequestUrl !== subject.pullRequest.url)))) {
    throw new Error("Publication artifact differs from the immutable candidate subject.");
  }
  const recovery = run.metadata?.localCandidateRecovery;
  if (recovery?.publicationPermitId
    && (artifact?.metadata?.headSha !== recovery.sourceCandidateSha
      || artifact?.metadata?.treeSha !== recovery.sourceTreeSha
      || sourceRevision !== recovery.sourceRevision
      || revisions.headSha !== recovery.sourceCandidateSha
      || artifact?.metadata?.publicationPermitId !== recovery.publicationPermitId
      || (!recovery.reconciliationOnly && recovery.publicationPermitLeaseId !== run.lease?.leaseId))) {
    throw new Error("Recovery publication artifact differs from its exact candidate, tree, source or consumed permit.");
  }
  const [repository, installation] = await Promise.all([
    ctx.db.get(run.repositoryId),
    ctx.db.query("githubAppInstallations")
      .withIndex("by_repository", (q: any) => q.eq("repositoryId", run.repositoryId))
      .first(),
  ]);
  if (!repository || repository.projectId !== run.projectId || repository.status !== "READY"
    || !installation || installation.projectId !== run.projectId || installation.status !== "CONNECTED") {
    throw new Error("Factory pull-request artifact requires the current connected GitHub App repository binding.");
  }
  let publicationBinding;
  if (subject?.kind === "GIT_CANDIDATE" && subject.version === 2) {
    const continuation = run.factoryContinuation;
    const validation = validatePublicationPermit({ run, leaseId: continuation.publicationPermitLeaseId,
      candidateRevision: subject.candidateSha, publicationPermitId: artifact.metadata?.publicationPermitId, requireUnexpired: false });
    if (!validation.ok || artifact.metadata?.baseRef !== subject.baseRef || sourceRevision !== subject.baseSha
      || repository.providerRepositoryId !== subject.providerRepositoryId || artifact.metadata?.providerRepositoryId !== subject.providerRepositoryId) {
      throw new Error("Publication artifact is not bound to the verified repository and consumed permit.");
    }
    publicationBinding = createGitSubjectPublicationBinding(subject, {
      publicationPermitId: continuation.publicationPermitId, publicationPermitLeaseId: continuation.publicationPermitLeaseId,
      approvalDecisionId: continuation.approvalDecisionId, verificationReceiptId: continuation.resolvedVerificationReceiptId,
      pullRequest: { providerPullRequestId: artifact.metadata.providerPullRequestId, number: artifact.metadata.pullRequestNumber,
        url: artifact.metadata.pullRequestUrl, baseRef: subject.baseRef, headRef: subject.headRef,
        headSha: subject.candidateSha, draftAtPublication: artifact.metadata.draftAtPublication },
    });
    if (run.subjectPublicationBinding && run.subjectPublicationBinding.digest !== publicationBinding.digest) {
      throw new Error("Immutable subject publication binding cannot be replaced.");
    }
  }
  assertRepositoryPublicationAllowed(repository);
  const validation = validateFactoryPullRequestLineage({
    artifact,
    expected: {
      repositoryId: String(repository._id),
      repositoryIdentity: repository.repository,
      installationId: installation.installationId,
      branch: run.branch,
      headSha: revisions.headSha,
      sourceRevision,
      executionManifestDigest: run.executionManifestDigest,
      publicationPermitId: run.factoryContinuation?.status === "PUBLICATION_AUTHORIZED"
        ? run.factoryContinuation.publicationPermitId
        : run.metadata?.localCandidateRecovery?.publicationPermitId,
    },
  });
  if (validation.ok === false) {
    throw new Error(`Factory pull-request artifact failed GitHub App lineage validation (${validation.reason}).`);
  }
  return publicationBinding;
}

function mutationWorkerIdentity(args: {
  workerId?: string;
  workerSessionId?: string;
  workerGeneration?: number;
}) {
  if (args.workerId === undefined && args.workerSessionId === undefined && args.workerGeneration === undefined) return undefined;
  if (!args.workerId || !args.workerSessionId || !Number.isSafeInteger(args.workerGeneration) || args.workerGeneration! < 1) {
    throw new Error("Factory attempt mutation requires the complete worker lease identity.");
  }
  return {
    workerId: args.workerId,
    sessionId: args.workerSessionId,
    generation: args.workerGeneration!,
  };
}

/**
 * The single terminal transition for an Attempt whose execution ownership ended without a
 * result: a lease that expired (crash, hang, SIGKILL; disposition LOST) or a worker that
 * announced its own graceful stop (disposition INTERRUPTED). It records the exact holder and
 * last durable checkpoint, charges the interrupted portion once, preserves the workspace and
 * queues the policy-governed continuation decision. Idempotent: a closed Attempt is left alone.
 */
async function failLostAttempt(
  ctx: any,
  run: any,
  reason: string,
  kind: AttemptInterruptionKind = "LEASE_EXPIRED",
) {
  const disposition = interruptionDisposition(kind);
  if (!["PENDING", "RUNNING"].includes(run.status)) {
    return {
      claimed: false as const,
      reason: "attempt-already-closed",
      disposition,
      retryRequired: true as const,
      terminal: true as const,
    };
  }
  const now = Date.now();
  const remoteFailure = lostFactoryAttemptFailure({
    executionBackend: factoryExecutionManifestBackend(run.executionManifest),
  });
  const [events, artifacts] = await Promise.all([
    ctx.db.query("runEvents").withIndex("by_run_sequence", (q: any) => q.eq("workflowRunId", run._id)).order("desc").take(200),
    ctx.db.query("runArtifacts").withIndex("by_run", (q: any) => q.eq("workflowRunId", run._id)).order("desc").take(50),
  ]);
  const interruption = buildInterruptionRecord({
    kind,
    reason,
    now,
    lease: run.lease,
    lastCheckpoint: deriveLastCheckpoint({ run, events, artifacts }),
    accounting: interruptedPortionAccounting({
      kind,
      lease: run.lease,
      now,
      costAuthorization: run.executionCostAuthorization,
      reservedCostUsd: run.reservedCostUsd,
    }),
  });
  const verifier = run.attemptPurpose === "VERIFICATION";
  await ctx.db.patch(run._id, {
    status: "FAILED",
    completedAt: now,
    failureReason: reason,
    lease: undefined,
    executionPhase: "TERMINAL",
    runtimeDisposition: disposition,
    runtimeDispositionReason: reason,
    runtimeReconciledAt: now,
    ...remoteFailure,
    steps: reconcileTerminalWorkflowSteps(run.steps, "FAILED", reason, now),
    // A superseded verifier no longer shadows its subject, so a fresh Verification Attempt can bind to it.
    metadata: { ...(run.metadata ?? {}), interruption, ...(verifier ? { verificationSupersededAt: now, verificationSupersededReason: reason } : {}) },
  });
  await insertEvent(ctx, run, {
    idempotencyKey: kind === "GRACEFUL_SHUTDOWN"
      ? `factory-worker-interrupted:${run.runId}:${run.lease?.leaseId ?? "unowned"}`
      : `factory-worker-lost:${run.runId}:${run.lease?.leaseId ?? "unowned"}`,
    eventType: "RUN_FAILED",
    workflowStep: run.steps[run.currentStepIndex]?.stepId,
    actor: "service:factory-control-plane",
    status: "FAILED",
    startedAt: now,
    endedAt: now,
    errorCategory: "FACTORY_WORKER_LOST",
    errorSummary: reason,
    commandSummary: kind === "GRACEFUL_SHUTDOWN"
      ? "Worker stopped gracefully; replacement Attempt lineage required"
      : "Worker ownership lost; replacement Attempt lineage required",
    metadata: {
      disposition,
      interruptionKind: kind,
      priorLeaseId: run.lease?.leaseId,
      priorWorkerId: run.lease?.workerId,
      priorWorkerSessionId: run.lease?.workerSessionId,
      priorWorkerGeneration: run.lease?.workerGeneration,
      lastCheckpoint: interruption.lastCheckpoint,
      accounting: interruption.accounting,
      workspaceCleanup: "PRESERVE_FOR_OPERATOR_INSPECTION",
      ...remoteFailure,
    },
  });
  await finishAttemptTrace(ctx, run, { status: "FAILED", completedAt: now, failureReason: reason });
  if (run.workOrderId) {
    await ctx.scheduler.runAfter(0, internal.workOrders.syncExecutionOutcome, {
      workflowRunId: run._id,
      eventType: "RUN_FAILED",
      summary: reason,
    });
    await ctx.scheduler.runAfter(0, internal.factory.attempts.continueInterruptedAttemptInternal, {
      workflowRunId: run._id,
    });
  }
  return {
    claimed: false as const,
    reason: "worker-lease-lost-new-attempt-required",
    disposition,
    retryRequired: true as const,
    terminal: true as const,
  };
}

/** Arms the one-shot check that closes a lease nobody renewed or claimed. */
async function armLeaseSweep(ctx: any, workflowRunId: any, lease: { leaseId: string; expiresAt: number }) {
  await ctx.scheduler.runAt(lease.expiresAt + LEASE_SWEEP_GRACE_MS, internal.factory.attempts.sweepLeaseInternal, {
    workflowRunId,
    leaseId: lease.leaseId,
  });
}

/** The holder of an active lease announces its own stop; nobody else can close another's lease. */
async function recordGracefulInterruption(ctx: any, run: any, packet: unknown) {
  const { reason } = parseInterruptionPacket(packet);
  // A recoverable publication checkpoint is never closed as interrupted: a provider write may be in
  // flight, so it keeps its existing lease-expiry reconciliation (read-only, no second publication).
  if (!factoryAttemptRequiresReplacementOnClaim({
    status: run.status,
    lease: { ...run.lease, expiresAt: 0 },
    continuationStatus: run.factoryContinuation?.status,
    validatedReadOnlyCandidateRecovery: await validateReadOnlyCandidateRecovery(ctx, run),
    now: Date.now(),
  })) return { accepted: true as const, interrupted: false as const, reason: "recoverable-checkpoint-left-to-lease-expiry" };
  const closed = await failLostAttempt(ctx, run, `Worker stopped gracefully: ${reason}`, "GRACEFUL_SHUTDOWN");
  return { accepted: true as const, interrupted: true as const, disposition: closed.disposition };
}

/**
 * Lost-lease sweeper. Armed once per claimed lease for its expiry; if the holder renewed it, the
 * check moves to the new expiry, so the cost is about one call per lease duration per running
 * Attempt and nothing while idle. It closes an expired lease exactly as the next claim would,
 * without waiting for a claim that may never come (the worker never restarts).
 */
export const sweepLeaseInternal = internalMutation({
  args: { workflowRunId: v.id("workflowRuns"), leaseId: v.string() },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.workflowRunId);
    if (!run || run.status !== "RUNNING" || !run.lease) return { swept: false as const, reason: "attempt-not-running" };
    if (run.lease.leaseId !== args.leaseId) return { swept: false as const, reason: "lease-superseded" };
    const now = Date.now();
    if (run.lease.expiresAt > now) {
      await armLeaseSweep(ctx, run._id, run.lease);
      return { swept: false as const, reason: "lease-renewed" };
    }
    // The claim path's own exemptions: recoverable publication checkpoints and read-only candidate recovery.
    const readOnlyCandidateRecovery = await validateReadOnlyCandidateRecovery(ctx, run);
    if (!factoryAttemptRequiresReplacementOnClaim({
      status: run.status,
      lease: run.lease,
      continuationStatus: run.factoryContinuation?.status,
      validatedReadOnlyCandidateRecovery: readOnlyCandidateRecovery,
      now,
    })) return { swept: false as const, reason: "recoverable-checkpoint" };
    const closed = await failLostAttempt(
      ctx,
      run,
      "The execution lease expired and no worker claimed it; closed by the lost-lease sweeper.",
    );
    return { swept: true as const, disposition: closed.disposition };
  },
});

/**
 * Policy-governed continuation of an interrupted (INTERRUPTED or LOST) Attempt. A replacement
 * Attempt is dispatched at most once, by the system, for the same authorized WorkOrder revision, inside
 * the frozen Factory budget; it needs no new human approval and exceeds none. A candidate is never
 * re-executed: an interrupted Verification Attempt is re-bound to the exact same candidate instead.
 * Every outcome is recorded once on the interrupted Attempt; a denial hands the decision to a human.
 */
export const continueInterruptedAttemptInternal = internalMutation({
  args: { workflowRunId: v.id("workflowRuns"), deferrals: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const prior = await ctx.db.get(args.workflowRunId);
    if (!prior?.workOrderId) return { continued: false as const, reason: "attempt-not-found" };
    const allowedKey = `restart-continuation:${prior._id}`;
    const deniedKey = `restart-continuation-denied:${prior._id}`;
    for (const key of [allowedKey, deniedKey]) {
      const done = await ctx.db.query("runEvents").withIndex("by_idempotency", (q: any) => q.eq("idempotencyKey", key)).first();
      if (done) return { continued: key === allowedKey, reason: "decision-already-recorded" };
    }
    const workOrder = await ctx.db.get(prior.workOrderId);
    // The WorkOrder outcome sync was queued with the closure and clears the execution slot. Dispatching
    // before it ran would let it overwrite the replacement Attempt's state, so wait for it (bounded).
    if (workOrder?.currentExecutionRunId === prior._id && (args.deferrals ?? 0) < 5) {
      await ctx.scheduler.runAfter(2_000, internal.factory.attempts.continueInterruptedAttemptInternal, {
        workflowRunId: prior._id,
        deferrals: (args.deferrals ?? 0) + 1,
      });
      return { continued: false as const, reason: "awaiting-work-order-sync" };
    }
    const now = Date.now();
    const verifier = prior.attemptPurpose === "VERIFICATION";
    const [attempts, version, source] = await Promise.all([
      ctx.db.query("workflowRuns").withIndex("by_work_order", (q: any) => q.eq("workOrderId", prior.workOrderId)).collect(),
      prior.factoryDefinitionVersionId ? ctx.db.get(prior.factoryDefinitionVersionId) : null,
      verifier && prior.verificationAttemptBinding?.sourceAttemptId ? ctx.db.get(prior.verificationAttemptBinding.sourceAttemptId) : null,
    ]);
    const currentCandidateSource = [...attempts]
      .filter((attempt: any) => attempt.attemptPurpose === "IMPLEMENTATION" && Number.isFinite(attempt.candidateReadyAt))
      .sort((left: any, right: any) => (right.candidateReadyAt ?? 0) - (left.candidateReadyAt ?? 0)
        || right.startedAt - left.startedAt || String(right._id).localeCompare(String(left._id)))[0];
    const decision = evaluateAutomaticContinuation({
      prior, workOrder, attempts, budget: version?.budget, verificationSource: source ?? undefined,
      currentCandidateSourceId: currentCandidateSource ? String(currentCandidateSource._id) : undefined, now,
    });
    const disposition = prior.runtimeDisposition;
    const reason = `Automatic continuation after ${disposition} Attempt ${prior.runId}; same authorized WorkOrder revision, inside the frozen Factory budget.`;
    let replacement: any;
    let denial: string | undefined = decision.allowed ? undefined : decision.reason;
    if (decision.allowed) {
      try {
        replacement = verifier
          ? (await ctx.runMutation(internal.factory.attempts.rebindInterruptedVerificationInternal, { priorAttemptId: prior._id, reason })).workflowRun
          : (await ctx.runMutation(internal.workOrders.dispatchServiceInternal, {
            workOrderId: prior.workOrderId,
            workflowId: workOrder!.workflowId,
            actorType: "SYSTEM",
            actorId: RESTART_CONTINUATION_ACTOR,
            idempotencyKey: allowedKey,
            runtime: "Mission Control restart recovery",
            repositoryId: prior.repositoryId,
            codeScopeIds: workOrder!.codeScopeIds,
            executionEnvironment: workOrder!.executionEnvironment ?? "LOCAL",
            executorHostId: prior.executorHostId,
            factoryDefinitionVersionId: prior.factoryDefinitionVersionId,
            retryOfWorkflowRunId: prior._id,
            retryReason: reason,
          }))?.run;
        if (!replacement) denial = "DISPATCH_RETURNED_NO_ATTEMPT";
      } catch (error) {
        denial = `DISPATCH_REJECTED:${String((error as Error)?.message ?? error).slice(0, 300)}`;
      }
    }
    if (replacement && decision.allowed) {
      await ctx.db.patch(replacement._id, {
        metadata: {
          ...(replacement.metadata ?? {}),
          restartContinuation: {
            ofAttemptId: prior._id, ofRunId: prior.runId, disposition, kind: decision.kind,
            interruptionKind: prior.metadata?.interruption?.kind, decidedAt: now,
            attemptsUsedBefore: decision.attemptsUsed, consumedRuntimeMs: decision.consumedRuntimeMs,
            consumedCostUsd: decision.consumedCostUsd,
          },
        },
      });
      await insertEvent(ctx, prior, {
        idempotencyKey: allowedKey, eventType: "RETRY_STARTED", workflowStep: "restart-recovery",
        actor: RESTART_CONTINUATION_ACTOR, status: "COMPLETED", startedAt: now, endedAt: now,
        commandSummary: reason,
        metadata: { replacementAttemptId: replacement._id, replacementRunId: replacement.runId, continuationKind: decision.kind,
          attemptsUsedBefore: decision.attemptsUsed, consumedRuntimeMs: decision.consumedRuntimeMs, consumedCostUsd: decision.consumedCostUsd },
      });
      return { continued: true as const, replacementAttemptId: replacement._id, kind: decision.kind };
    }
    await insertEvent(ctx, prior, {
      idempotencyKey: deniedKey, eventType: "HUMAN_INTERVENTION_REQUESTED", workflowStep: "restart-recovery",
      actor: RESTART_CONTINUATION_ACTOR, status: "FAILED", startedAt: now, endedAt: now,
      errorSummary: `Automatic continuation denied (${denial}).`,
      commandSummary: "Automatic restart continuation denied; a human must retry or revise",
      metadata: { denial, disposition },
    });
    if (workOrder && workOrder.currentExecutionRunId === undefined) {
      await ctx.db.patch(workOrder._id, {
        requiredHumanAction: `Attempt ${prior.runId} was ${String(disposition).toLowerCase()} by a worker restart; automatic continuation was denied (${denial}). Review, then retry or revise the work order.`,
        updatedAt: now,
      });
    }
    return { continued: false as const, reason: denial! };
  },
});

/** Re-binds an interrupted Verification Attempt to the exact candidate it was verifying. */
export const rebindInterruptedVerificationInternal = internalMutation({
  args: { priorAttemptId: v.id("workflowRuns"), reason: v.string() },
  handler: async (ctx, args) => {
    const prior = await ctx.db.get(args.priorAttemptId);
    const binding = prior?.verificationAttemptBinding;
    const [source, workOrder] = await Promise.all([
      binding?.sourceAttemptId ? ctx.db.get(binding.sourceAttemptId) : null,
      prior?.workOrderId ? ctx.db.get(prior.workOrderId) : null,
    ]);
    if (!prior || !binding || !source || !workOrder || prior.attemptPurpose !== "VERIFICATION") {
      throw new Error("Interrupted verification continuation lost its exact candidate binding.");
    }
    const result = await schedulePolicyV2VerificationAttempt(ctx, workOrder, source);
    const next = result.workflowRun.verificationAttemptBinding as any;
    if (next?.verificationSubjectDigest !== binding.verificationSubjectDigest
      || next?.verificationSubject?.candidateSha !== (binding.verificationSubject as any)?.candidateSha
      || next?.sourceAttemptId !== binding.sourceAttemptId) {
      throw new Error("Re-bound verification does not bind the exact interrupted candidate.");
    }
    if (result.created) {
      await ctx.db.patch(result.workflowRun._id, {
        metadata: { ...(result.workflowRun.metadata ?? {}), retryOfWorkflowRunId: prior._id, retryOfRunId: prior.runId, retryReason: args.reason },
      });
    }
    return result;
  },
});

async function failExpiredUnclaimedOfflineAttempt(ctx: any, run: any) {
  const now = Date.now();
  const reason = "The offline Attempt expired before its first canonical worker lease; no executor boundary was crossed.";
  const verifier = run.attemptPurpose === "VERIFICATION";
  await ctx.db.patch(run._id, {
    status: "FAILED",
    completedAt: now,
    failureReason: reason,
    failureClass: "RETRYABLE_INFRA",
    failureCode: "OFFLINE_CLAIM_WINDOW_EXPIRED",
    failureStage: "CLAIM",
    retryable: true,
    lease: undefined,
    executionPhase: "TERMINAL",
    runtimeDisposition: "RETRYABLE",
    runtimeDispositionReason: reason,
    runtimeReconciledAt: now,
    steps: reconcileTerminalWorkflowSteps(run.steps, "FAILED", reason, now),
    ...(verifier ? { metadata: { ...(run.metadata ?? {}), verificationSupersededAt: now } } : {}),
  });
  await insertEvent(ctx, run, {
    idempotencyKey: `factory-offline-claim-expired:${run.runId}`,
    eventType: "RUN_FAILED",
    workflowStep: run.steps[run.currentStepIndex]?.stepId,
    actor: "service:factory-control-plane",
    status: "FAILED",
    startedAt: run.startedAt,
    endedAt: now,
    errorCategory: "OFFLINE_CLAIM_WINDOW_EXPIRED",
    errorSummary: reason,
    commandSummary: "Unleased offline Attempt closed before executor admission",
    metadata: {
      disposition: "RETRYABLE",
      executorBoundaryCrossed: false,
      leaseIssued: false,
      retryRequired: true,
    },
  });
  await finishAttemptTrace(ctx, run, { status: "FAILED", completedAt: now, failureReason: reason });
  if (verifier && run.workOrderId && run.verificationAttemptBinding?.sourceAttemptId) {
    const [workOrder, sourceAttempt, verificationRun] = await Promise.all([
      ctx.db.get(run.workOrderId),
      ctx.db.get(run.verificationAttemptBinding.sourceAttemptId),
      ctx.db.query("verificationRuns").withIndex("by_run", (q: any) => q.eq("workflowRunId", run._id)).first(),
    ]);
    if (verificationRun) {
      await ctx.db.patch(verificationRun._id, {
        status: "FAILED", failedAt: now, completedAt: now,
        durationMs: Math.max(0, now - verificationRun.startedAt),
        verdict: undefined, verdictReasons: [reason],
      });
    }
    if (workOrder && sourceAttempt?.verificationSubject?.digest === run.verificationAttemptBinding.verificationSubjectDigest) {
      await ctx.db.patch(workOrder._id, {
        currentExecutionRunId: sourceAttempt._id,
        state: "AWAITING_VERIFICATION",
        verificationStatus: "PENDING",
        blockingIssue: reason,
        requiredHumanAction: "Retry independent verification for the exact unchanged candidate.",
        updatedAt: now,
      });
    }
  } else if (run.workOrderId) {
    await ctx.scheduler.runAfter(0, internal.workOrders.syncExecutionOutcome, {
      workflowRunId: run._id,
      eventType: "RUN_FAILED",
      summary: reason,
    });
  }
  return {
    claimed: false as const,
    reason: "offline-claim-window-expired",
    disposition: "RETRYABLE" as const,
    retryRequired: true as const,
    terminal: true as const,
  };
}

async function failInvalidPublicationContinuation(ctx: any, run: any, reason: string) {
  const now = Date.now();
  const continuation = run.factoryContinuation;
  for (const receiptId of [continuation?.verificationReceiptId, continuation?.resolvedVerificationReceiptId]) {
    if (!receiptId) continue;
    const receipt = await ctx.db.get(receiptId);
    if (receipt && receipt.status !== "STALE") {
      await ctx.db.patch(receipt._id, {
        status: "STALE",
        invalidatedAt: now,
        invalidationReason: "invalid-human-review-publication-authority",
      });
    }
  }
  await ctx.db.patch(run._id, {
    status: "FAILED",
    completedAt: now,
    failureReason: reason,
    lease: undefined,
    executionPhase: "TERMINAL",
    steps: reconcileTerminalWorkflowSteps(run.steps, "FAILED", reason, now),
    factoryContinuation: continuation
      ? { ...continuation, status: "CLOSED", closedAt: now, closureReason: reason }
      : undefined,
  });
  await insertEvent(ctx, run, {
    idempotencyKey: `factory-publication-invalid:${run.runId}:${continuation?.candidateRevision ?? "unknown"}`,
    eventType: "RUN_FAILED",
    workflowStep: "pull-request-publication",
    actor: "service:factory-control-plane",
    status: "FAILED",
    startedAt: now,
    endedAt: now,
    errorCategory: "PUBLICATION_AUTHORITY_INVALID",
    errorSummary: reason,
    commandSummary: "Invalid human-review publication checkpoint closed",
  });
  await finishAttemptTrace(ctx, run, {
    status: "FAILED",
    completedAt: now,
    failureReason: reason,
  });
  if (run.workOrderId) {
    await ctx.scheduler.runAfter(0, internal.workOrders.syncExecutionOutcome, {
      workflowRunId: run._id,
      eventType: "RUN_FAILED",
      summary: reason,
    });
  }
  return { claimed: false as const, reason: "publication-authority-invalid", terminal: true as const };
}

async function nextSequenceNumber(ctx: any, workflowRunId: any) {
  const events = await ctx.db.query("runEvents")
    .withIndex("by_run", (q: any) => q.eq("workflowRunId", workflowRunId))
    .collect();
  return events.reduce((max: number, event: any) => Math.max(max, event.sequenceNumber), 0) + 1;
}

async function insertEvent(ctx: any, run: any, event: any) {
  const existing = await ctx.db.query("runEvents")
    .withIndex("by_idempotency", (q: any) => q.eq("idempotencyKey", event.idempotencyKey))
    .first();
  if (existing) {
    if (existing.workflowRunId !== run._id) throw Error("EVENT_IDEMPOTENCY_SCOPE_CONFLICT");
    return { event: existing, created: false };
  }
  const eventId = await ctx.db.insert("runEvents", {
    tenantId: run.tenantId,
    projectId: run.projectId,
    workOrderId: run.workOrderId,
    workflowRunId: run._id,
    idempotencyKey: event.idempotencyKey,
    eventType: event.eventType,
    workflowStep: optionalText(event.workflowStep, 200),
    sequenceNumber: await nextSequenceNumber(ctx, run._id),
    actor: optionalText(event.actor, 200),
    toolName: optionalText(event.toolName, 200),
    commandSummary: optionalText(event.commandSummary, 500),
    status: optionalText(event.status, 100),
    startedAt: finiteNumber(event.startedAt),
    endedAt: finiteNumber(event.endedAt),
    durationMs: finiteNumber(event.durationMs),
    retryNumber: finiteNumber(event.retryNumber),
    verificationReceiptId: event.verificationReceiptId,
    verificationRunId: event.verificationRunId,
    evidenceEnvelopeIds: event.evidenceEnvelopeIds,
    evidenceArtifactIds: event.evidenceArtifactIds,
    errorCategory: optionalText(event.errorCategory, 200),
    errorSummary: optionalText(event.errorSummary, 2_000),
    traceContext: event.traceContext,
    metadata: {
      ...(event.metadata ?? {}),
      ...(executionProfileEvidence(run) ? { executionProfile: executionProfileEvidence(run) } : {}),
    },
  });
  const inserted = await ctx.db.get(eventId);
  if (inserted && run.projectId) await recordRunEventObservation(ctx, run, inserted);
  return { event: inserted, created: true };
}

async function persistVerificationPacket(ctx: any, run: any, packet: any, ownerId: string, leaseId: string) {
  if (!run.workOrderId) throw new Error("Verification requires a WorkOrder-bound Factory attempt.");
  const workOrder = await ctx.db.get(run.workOrderId);
  if (!workOrder) throw new Error("Verification WorkOrder not found.");
  if (workOrder.verificationContract?.schemaVersion === 2) {
    throw new Error("Policy-v2 verification requires a separate subject-bound Verification Attempt; legacy inline factoryContinuation and producer independence flags cannot satisfy it.");
  }
  if ((workOrder.currentRevisionNumber ?? 1) !== (run.workOrderRevisionNumber ?? 1)) {
    throw new Error("Verification packet is stale because the WorkOrder revision changed.");
  }
  const receiptRecordedAt = Date.now();
  const profileEvidence = executionProfileEvidence(run);
  const governancePolicy = await resolveGovernancePolicy(ctx, workOrder);
  const result = recomputeVerificationPacket(workOrder, packet);
  const idempotencyKey = `factory-verification:${run.runId}:${result.candidateRevision}`;
  const existing = await ctx.db
    .query("verificationRuns")
    .withIndex("by_idempotency", (q: any) => q.eq("idempotencyKey", idempotencyKey))
    .first();
  if (existing) {
    const receipt = await ctx.db
      .query("verificationReceipts")
      .withIndex("by_verification_run", (q: any) => q.eq("verificationRunId", existing._id))
      .filter((q: any) => q.eq(q.field("receiptScope"), "WORK_ORDER"))
      .first();
    return { verificationRunId: existing._id, verificationReceiptId: receipt?._id, verdict: existing.verdict, verdictReasons: existing.verdictReasons, created: false };
  }

  const verificationRunId = await ctx.db.insert("verificationRuns", {
    tenantId: run.tenantId,
    projectId: run.projectId,
    missionId: run.missionId,
    workOrderId: workOrder._id,
    workflowRunId: run._id,
    idempotencyKey,
    engineVersion: result.engineVersion,
    workOrderRevisionNumber: workOrder.currentRevisionNumber ?? 1,
    sourceRevision: result.sourceRevision,
    candidateRevision: result.candidateRevision,
    status: "COMPLETED",
    checks: result.checks.map((check: any) => ({ ...check, evidenceIds: [], evidenceKeys: undefined })),
    criterionCoverage: result.coverage.map((coverage: any) => ({ ...coverage, evidenceIds: [], evidenceKeys: undefined })),
    requirementsPassed: result.requirementsPassed,
    requirementsFailed: result.requirementsFailed,
    violations: result.violations,
    approvalRequirements: result.approvalRequirements,
    riskLevel: result.riskLevel,
    riskReasons: result.riskReasons,
    verdict: result.verdict,
    verdictReasons: result.verdictReasons,
    startedAt: result.startedAt,
    completedAt: result.completedAt,
    durationMs: result.durationMs,
    createdAt: Date.now(),
  });

  const evidenceIdByKey = new Map<string, any>();
  for (const evidence of result.evidence) {
    const artifactIds = [];
    for (const reference of evidence.artifactReferences) {
      const artifact = await ctx.db
        .query("runArtifacts")
        .withIndex("by_idempotency", (q: any) => q.eq("idempotencyKey", reference))
        .first();
      if (artifact?.workflowRunId === run._id) artifactIds.push(artifact._id);
    }
    const evidenceEnvelopeId = await ctx.db.insert("evidenceEnvelopes", {
      tenantId: run.tenantId,
      projectId: run.projectId,
      missionId: run.missionId,
      workOrderId: workOrder._id,
      workflowRunId: run._id,
      verificationRunId,
      idempotencyKey: `${idempotencyKey}:${evidence.evidenceKey}`,
      evidenceKey: evidence.evidenceKey,
      checkId: evidence.checkId,
      category: evidence.category,
      result: evidence.result,
      summary: evidence.summary,
      acceptanceCriterionIds: evidence.acceptanceCriterionIds,
      primaryCriterionId: evidence.acceptanceCriterionIds[0],
      producer: {
        actorType: "SERVICE",
        actorId: evidence.producer.id,
        role: evidence.producer.role,
        independent: evidence.producer.independent,
      },
      artifactIds,
      artifactReferences: evidence.artifactReferences,
      sourceRevision: result.sourceRevision,
      candidateRevision: result.candidateRevision,
      contentHash: evidence.contentHash,
      provenance: "LIVE",
      recordedAt: Date.now(),
      metadata: {
        ...(evidence.metadata ?? {}),
        leaseId,
        reportedBy: ownerId,
        ...(profileEvidence ? { executionProfile: profileEvidence } : {}),
      },
    });
    evidenceIdByKey.set(evidence.evidenceKey, evidenceEnvelopeId);
  }

  const checks = result.checks.map((check: any) => ({
    ...check,
    evidenceIds: check.evidenceKeys.map((key: string) => evidenceIdByKey.get(key)).filter(Boolean),
    evidenceKeys: undefined,
  }));
  const criterionCoverage = result.coverage.map((coverage: any) => ({
    ...coverage,
    evidenceIds: coverage.evidenceKeys.map((key: string) => evidenceIdByKey.get(key)).filter(Boolean),
    evidenceKeys: undefined,
  }));
  await ctx.db.patch(verificationRunId, { checks, criterionCoverage });

  const priorReceipts = await ctx.db
    .query("verificationReceipts")
    .withIndex("by_work_order", (q: any) => q.eq("workOrderId", workOrder._id))
    .collect();
  for (const receipt of priorReceipts) {
    if (receipt.status === "STALE") continue;
    await ctx.db.patch(receipt._id, {
      status: "STALE",
      invalidatedAt: Date.now(),
      invalidationReason: `superseded-by-verification:${verificationRunId}`,
    });
  }

  const allEvidenceIds = [...evidenceIdByKey.values()];
  const receiptStatus = result.verdict === "VERIFIED"
    ? "PASSED"
    : result.verdict === "REQUIRES_HUMAN_REVIEW"
      ? "PENDING"
      : "FAILED";
  const receiptValidUntil = verificationValidUntil(governancePolicy, receiptRecordedAt);
  const verificationReceiptId = await ctx.db.insert("verificationReceipts", {
    tenantId: run.tenantId,
    projectId: run.projectId,
    missionId: run.missionId,
    workOrderId: workOrder._id,
    receiptScope: "WORK_ORDER",
    workflowRunId: run._id,
    verificationRunId,
    idempotencyKey: `${idempotencyKey}:receipt`,
    verifier: `service:${ownerId}`,
    status: receiptStatus,
    result: result.verdictReasons.join(" "),
    evidenceEnvelopeIds: allEvidenceIds,
    verdict: result.verdict,
    verdictReasons: result.verdictReasons,
    checks,
    criterionCoverage,
    requirementsPassed: result.requirementsPassed,
    requirementsFailed: result.requirementsFailed,
    violations: result.violations,
    approvalRequirements: result.approvalRequirements,
    riskLevel: result.riskLevel,
    riskReasons: result.riskReasons,
    sourceRevision: result.sourceRevision,
    candidateRevision: result.candidateRevision,
    workOrderRevisionNumber: workOrder.currentRevisionNumber ?? 1,
    validUntil: receiptValidUntil,
    recordedAt: receiptRecordedAt,
    metadata: {
      engineVersion: result.engineVersion,
      serverRecomputed: true,
      leaseId,
      ...(profileEvidence ? { executionProfile: profileEvidence } : {}),
    },
  });

  const qualityGateDecisionId = await ctx.db.insert("qualityGateDecisions", {
    tenantId: run.tenantId,
    projectId: run.projectId,
    missionId: run.missionId,
    workOrderId: workOrder._id,
    workflowRunId: run._id,
    verificationRunId,
    verificationReceiptId,
    idempotencyKey: `${idempotencyKey}:quality-gate`,
    workOrderRevisionNumber: workOrder.currentRevisionNumber ?? 1,
    candidateRevision: result.candidateRevision,
    subjectDigest: legacyQualityGateSubjectDigest({
      workOrderId: String(workOrder._id),
      workOrderRevisionNumber: workOrder.currentRevisionNumber ?? 1,
      executionManifestDigest: run.executionManifestDigest,
      qualityContractDigest: workOrder.qualityContractDigest,
      candidateRevision: result.candidateRevision,
    }),
    verificationContractDigest: workOrder.verificationContractDigest,
    verificationSubjectDigest: run.verificationSubject?.digest,
    sourceAttemptId: run.verificationSubject?.sourceAttemptId,
    verificationAttemptId: run.attemptPurpose === "VERIFICATION" ? run._id : undefined,
    qualityContractDigest: workOrder.qualityContractDigest,
    executionManifestDigest: run.executionManifestDigest,
    evidenceSetDigest: qualityGateEvidenceSetDigest({
      verificationRunId: String(verificationRunId),
      verificationReceiptId: String(verificationReceiptId),
      evidenceEnvelopeIds: allEvidenceIds.map(String),
    }),
    governancePolicyId: workOrder.governancePolicyId,
    state: legacyQualityGateStateForVerdict(result.verdict),
    mode: "ENFORCED",
    reasons: result.verdictReasons,
    blockingFindingIds: result.violations,
    requiredApprovalIds: [],
    evaluatedAt: receiptRecordedAt,
    metadata: {
      engineVersion: result.engineVersion,
      serverRecomputed: true,
      verificationVerdict: result.verdict,
      subjectIdentityMode: run.verificationSubject?.digest ? "POLICY_V2" : "LEGACY_V1",
      ...(profileEvidence ? { executionProfile: profileEvidence } : {}),
    },
  });

  for (const coverage of criterionCoverage) {
    await ctx.db.insert("verificationReceipts", {
      tenantId: run.tenantId,
      projectId: run.projectId,
      missionId: run.missionId,
      workOrderId: workOrder._id,
      receiptScope: "ACCEPTANCE_CRITERION",
      acceptanceCriterionId: coverage.criterionId,
      workflowRunId: run._id,
      verificationRunId,
      idempotencyKey: `${idempotencyKey}:criterion:${coverage.criterionId}`,
      verifier: `service:${ownerId}`,
      status: coverage.status === "EVIDENCED" ? "PASSED" : "FAILED",
      result: coverage.status === "EVIDENCED" ? "Required evidence is present." : coverage.missingEvidence.join("; "),
      evidenceEnvelopeIds: coverage.evidenceIds,
      sourceRevision: result.sourceRevision,
      candidateRevision: result.candidateRevision,
      workOrderRevisionNumber: workOrder.currentRevisionNumber ?? 1,
      validUntil: receiptValidUntil,
      recordedAt: Date.now(),
      metadata: {
        engineVersion: result.engineVersion,
        serverRecomputed: true,
        leaseId,
        ...(profileEvidence ? { executionProfile: profileEvidence } : {}),
      },
    });
  }

  const trace = await ensureAttemptTrace(ctx, run);
  const verificationObservationKey = `verification:${verificationRunId}`;
  await recordTraceObservation(ctx, trace, {
    idempotencyKey: verificationObservationKey,
    type: "EVALUATOR",
    name: "Independent verification",
    startedAt: result.startedAt,
    endedAt: result.completedAt,
    durationMs: result.durationMs,
    status: result.verdict === "VERIFIED" ? "SUCCESS" : "FAILED",
    input: {
      sourceRevision: result.sourceRevision,
      candidateRevision: result.candidateRevision,
      workOrderRevisionNumber: workOrder.currentRevisionNumber ?? 1,
    },
    output: {
      verdict: result.verdict,
      verdictReasons: result.verdictReasons,
      requirementsPassed: result.requirementsPassed,
      requirementsFailed: result.requirementsFailed,
    },
    verificationRunId,
    evidenceEnvelopeIds: allEvidenceIds,
    metadata: {
      engineVersion: result.engineVersion,
      acceptanceAuthority: false,
      ...(profileEvidence ? { executionProfile: profileEvidence } : {}),
    },
  });
  for (const check of checks) {
    await recordTraceObservation(ctx, trace, {
      idempotencyKey: `${verificationObservationKey}:check:${check.checkId}`,
      parentIdempotencyKey: verificationObservationKey,
      type: check.metadata?.commandClass ? "TOOL" : "EVALUATOR",
      name: check.name,
      startedAt: check.startedAt,
      endedAt: check.completedAt,
      durationMs: check.durationMs,
      status: check.status === "PASS" ? "SUCCESS" : "FAILED",
      toolName: check.metadata?.commandClass ? String(check.metadata.commandClass) : undefined,
      output: { status: check.status, summary: check.summary },
      error: check.status === "PASS" ? undefined : { message: check.summary },
      verificationRunId,
      evidenceEnvelopeIds: check.evidenceIds,
      metadata: {
        category: check.category,
        mandatory: check.mandatory,
        acceptanceAuthority: false,
        ...(profileEvidence ? { executionProfile: profileEvidence } : {}),
      },
    });
  }

  await insertEvent(ctx, run, {
    idempotencyKey: `${idempotencyKey}:started`, eventType: "VERIFICATION_STARTED",
    workflowStep: "independent-verification", actor: `service:${ownerId}`, status: "RUNNING",
    startedAt: result.startedAt, verificationRunId,
    commandSummary: `Independent verification started for ${result.candidateRevision.slice(0, 12)}`,
    metadata: { traceParentObservationKey: verificationObservationKey },
  });
  for (const check of checks) {
    await insertEvent(ctx, run, {
      idempotencyKey: `${idempotencyKey}:check:${check.checkId}:started`,
      eventType: "VERIFICATION_CHECK_STARTED", workflowStep: "independent-verification",
      actor: `service:${ownerId}`, status: "RUNNING", startedAt: check.startedAt,
      verificationRunId, commandSummary: `Started ${check.name}`,
      metadata: { checkId: check.checkId, category: check.category, mandatory: check.mandatory, traceParentObservationKey: verificationObservationKey },
    });
    if (check.metadata?.commandClass) {
      await insertEvent(ctx, run, {
        idempotencyKey: `${idempotencyKey}:command:${check.checkId}:requested`, eventType: "COMMAND_REQUESTED",
        workflowStep: "independent-verification", actor: `service:${ownerId}`, status: "REQUESTED",
        startedAt: check.startedAt, verificationRunId, commandSummary: `Verification command requested for ${check.name}`,
        metadata: { checkId: check.checkId, commandClass: check.metadata.commandClass },
      });
      await insertEvent(ctx, run, {
        idempotencyKey: `${idempotencyKey}:command:${check.checkId}:decision`,
        eventType: check.metadata.commandDenied ? "COMMAND_DENIED" : "COMMAND_APPROVED",
        workflowStep: "independent-verification", actor: `service:${ownerId}`,
        status: check.metadata.commandDenied ? "DENIED" : "APPROVED", startedAt: check.startedAt,
        verificationRunId, commandSummary: `${check.metadata.commandDenied ? "Denied" : "Approved"} ${check.name}`,
        metadata: { checkId: check.checkId, commandClass: check.metadata.commandClass },
      });
    }
    await insertEvent(ctx, run, {
      idempotencyKey: `${idempotencyKey}:check:${check.checkId}`,
      eventType: check.status === "PASS" ? "VERIFICATION_CHECK_PASSED" : "VERIFICATION_CHECK_FAILED",
      workflowStep: "independent-verification", actor: `service:${ownerId}`, status: check.status,
      startedAt: check.startedAt, endedAt: check.completedAt, durationMs: check.durationMs,
      verificationRunId, evidenceEnvelopeIds: check.evidenceIds,
      commandSummary: `${check.name}: ${check.summary}`,
      metadata: { checkId: check.checkId, category: check.category, mandatory: check.mandatory, traceParentObservationKey: verificationObservationKey },
    });
  }
  for (const [evidenceKey, evidenceEnvelopeId] of evidenceIdByKey) {
    await insertEvent(ctx, run, {
      idempotencyKey: `${idempotencyKey}:evidence:${evidenceKey}`,
      eventType: "EVIDENCE_CREATED", workflowStep: "independent-verification", actor: `service:${ownerId}`,
      status: "RECORDED", verificationRunId, evidenceEnvelopeIds: [evidenceEnvelopeId],
      commandSummary: `Evidence recorded for ${evidenceKey}`,
    });
  }
  await insertEvent(ctx, run, {
    idempotencyKey: `${idempotencyKey}:receipt-created`, eventType: "VERIFICATION_RECEIPT_CREATED",
    workflowStep: "independent-verification", actor: `service:${ownerId}`, status: result.verdict,
    startedAt: result.startedAt, endedAt: result.completedAt, verificationRunId,
    verificationReceiptId, evidenceEnvelopeIds: allEvidenceIds,
    commandSummary: `Verification verdict: ${result.verdict}`,
    metadata: { qualityGateDecisionId, verdictReasons: result.verdictReasons, requirementsPassed: result.requirementsPassed, requirementsFailed: result.requirementsFailed },
  });

  let humanReview: any;
  if (result.verdict === "REQUIRES_HUMAN_REVIEW") {
    humanReview = await pauseForHumanReview(ctx, {
      run,
      workOrder,
      verificationRunId,
      verificationReceiptId,
      sourceRevision: result.sourceRevision,
      candidateRevision: result.candidateRevision,
    });
  }

  return {
    verificationRunId,
    verificationReceiptId,
    qualityGateDecisionId,
    verdict: result.verdict,
    verdictReasons: result.verdictReasons,
    paused: Boolean(humanReview),
    approvalDecisionId: humanReview?.approvalDecisionId,
    created: true,
  };
}

async function pauseForHumanReview(ctx: any, input: {
  run: any;
  workOrder: any;
  verificationRunId: any;
  verificationReceiptId: any;
  sourceRevision: string;
  candidateRevision: string;
}) {
  const now = Date.now();
  const policy = await resolveGovernancePolicy(ctx, input.workOrder);
  const idempotencyKey = `factory-human-review:${input.run.runId}:${input.candidateRevision}${input.run.verificationSubject?.version === 2 ? `:${input.verificationReceiptId}` : ""}`;
  let approval = await ctx.db.query("approvalDecisions")
    .withIndex("by_idempotency", (q: any) => q.eq("idempotencyKey", idempotencyKey))
    .first();
  if (!approval) {
    const approvalDecisionId = await ctx.db.insert("approvalDecisions", {
      tenantId: input.workOrder.tenantId,
      projectId: input.workOrder.projectId,
      workOrderId: input.workOrder._id,
      workflowRunId: input.run._id,
      idempotencyKey,
      approvalType: "HUMAN_REVIEW",
      requestedAction: `Approve verified candidate ${input.candidateRevision.slice(0, 12)} for pull-request publication`,
      riskLevel: input.workOrder.riskLevel,
      requestedBy: "factory-verification/v1",
      status: "PENDING",
      workOrderRevisionNumber: input.workOrder.currentRevisionNumber ?? 1,
      expiresAt: approvalExpiresAt(input.workOrder.riskLevel, policy, now),
      createdAt: now,
      metadata: {
        authorityBoundary: "Approval authorizes publication of this exact independently verified commit only.",
        dispatchPreview: "Unconditional approval resumes the same Attempt at pull-request publication. Agent execution and independent verification do not run again.",
        verificationRunId: input.verificationRunId,
        verificationReceiptId: input.verificationReceiptId,
        candidateRevision: input.candidateRevision,
        sourceRevision: input.sourceRevision,
        ...(input.run.verificationSubject?.version === 2 ? { verificationSubjectDigest: input.run.verificationSubject.digest, sourceAttemptId: input.run._id } : {}),
      },
    });
    approval = await ctx.db.get(approvalDecisionId);
  }
  if (!approval) throw new Error("Human-review approval request could not be persisted.");
  if (approval.expiresAt) {
    await ctx.scheduler.runAt(approval.expiresAt, internal.workOrders.expireFactoryHumanReviewCheckpointInternal, {
      approvalDecisionId: approval._id,
    });
  }

  await ctx.db.patch(input.verificationReceiptId, {
    validUntil: verificationValidUntil(policy, now),
  });
  await ctx.db.patch(input.run._id, {
    status: "PAUSED",
    lease: undefined,
    checkpointAt: now,
    checkpointSummary: `Awaiting human review of verified candidate ${input.candidateRevision.slice(0, 12)}`,
    checkpointLease: input.run.lease ?? input.run.checkpointLease,
    executionPhase: "AWAITING_HUMAN_REVIEW",
    humanInterventions: (input.run.humanInterventions ?? 0) + 1,
    factoryContinuation: {
      status: "AWAITING_HUMAN_REVIEW",
      verificationRunId: input.verificationRunId,
      verificationReceiptId: input.verificationReceiptId,
      approvalDecisionId: approval._id,
      workOrderRevisionNumber: input.workOrder.currentRevisionNumber ?? 1,
      sourceRevision: input.sourceRevision,
      candidateRevision: input.candidateRevision,
      pausedAt: now,
    },
  });
  await insertEvent(ctx, input.run, {
    idempotencyKey: `${idempotencyKey}:intervention`,
    eventType: "HUMAN_INTERVENTION_REQUESTED",
    workflowStep: "independent-verification",
    actor: "service:factory-verification/v1",
    status: "PENDING",
    startedAt: now,
    verificationRunId: input.verificationRunId,
    verificationReceiptId: input.verificationReceiptId,
    commandSummary: `Human review required for ${input.candidateRevision.slice(0, 12)}`,
    metadata: { approvalDecisionId: approval._id, candidateRevision: input.candidateRevision },
  });
  await insertEvent(ctx, input.run, {
    idempotencyKey: `${idempotencyKey}:paused`,
    eventType: "RUN_PAUSED",
    workflowStep: "independent-verification",
    actor: "service:factory-verification/v1",
    status: "PAUSED",
    startedAt: now,
    verificationRunId: input.verificationRunId,
    verificationReceiptId: input.verificationReceiptId,
    commandSummary: "Factory attempt paused before pull-request publication",
    metadata: { approvalDecisionId: approval._id, candidateRevision: input.candidateRevision },
  });
  await ctx.db.insert("workOrderEvents", {
    tenantId: input.workOrder.tenantId,
    projectId: input.workOrder.projectId,
    workOrderId: input.workOrder._id,
    workflowRunId: input.run._id,
    idempotencyKey: `${idempotencyKey}:work-order-event`,
    eventType: "APPROVAL_REQUESTED",
    actorType: "SYSTEM",
    summary: `Human review requested for verified candidate ${input.candidateRevision.slice(0, 12)}`,
    timestamp: now,
    metadata: { approvalDecisionId: approval._id, verificationReceiptId: input.verificationReceiptId },
  });
  await ctx.db.patch(input.workOrder._id, {
    state: "AWAITING_APPROVAL",
    approvalStatus: "PENDING",
    currentExecutionRunId: input.run._id,
    blockingIssue: undefined,
    requiredHumanAction: `Review evidence for candidate ${input.candidateRevision.slice(0, 12)}. Unconditional approval resumes this same Attempt at publication.`,
    updatedAt: now,
  });
  return { approvalDecisionId: approval._id };
}

async function resolveGovernancePolicy(ctx: any, workOrder: any) {
  if (workOrder.governancePolicyId) {
    const direct = await ctx.db.get(workOrder.governancePolicyId);
    if (direct) return direct;
  }
  if (workOrder.projectId) {
    const projectPolicy = await ctx.db.query("governancePolicies")
      .withIndex("by_project_active", (q: any) => q.eq("projectId", workOrder.projectId).eq("active", true))
      .first();
    if (projectPolicy) return projectPolicy;
  }
  return DEFAULT_GOVERNANCE_POLICY;
}

function normalizeRemoteFailure(value: any) {
  if (!value || typeof value !== "object") return undefined;
  const failureClass = ["RETRYABLE_INFRA", "RETRYABLE_EXECUTION", "NON_RETRYABLE_RESULT", "UNKNOWN"].includes(value.class)
    ? value.class as "RETRYABLE_INFRA" | "RETRYABLE_EXECUTION" | "NON_RETRYABLE_RESULT" | "UNKNOWN"
    : undefined;
  const code = optionalText(value.code, 200);
  const stage = optionalText(value.stage, 200);
  const summary = optionalText(value.summary, 1_000);
  if (!failureClass || !code || !stage || !summary || typeof value.retryable !== "boolean") return undefined;
  const retryable = failureClass === "RETRYABLE_INFRA" || failureClass === "RETRYABLE_EXECUTION";
  if (value.retryable !== retryable) throw new Error("Remote failure retryability conflicts with its class.");
  return { class: failureClass, code, stage, retryable, summary };
}

function optionalText(value: unknown, max: number): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function verificationAuthorityStatusFromPacket(packet: any): "PASS" | "FAIL" | undefined {
  const check = (packet?.checks ?? []).find(
    (item: any) => item?.verifierId === "factory-verification-authority",
  );
  if (!check) return undefined;
  return check.status === "PASS" ? "PASS" : "FAIL";
}

export const reconcileObservedCost = mutation({
  args: { workflowRunId: v.id("workflowRuns"), reason: v.string() },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.workflowRunId);
    const workOrder = run?.workOrderId ? await ctx.db.get(run.workOrderId) : null;
    if (!run || !workOrder?.tenantId || !workOrder.projectId) throw new Error("Attempt is unavailable or unauthorized.");
    const access = await requireWorkspaceAccess(ctx, workOrder.tenantId, workOrder.projectId, {
      permission: COMPANY_PERMISSIONS.UPDATE_DELIVERY,
    });
    assertAuthorizedDeliveryRecord(access, workOrder);
    if (run.projectId !== workOrder.projectId || run.tenantId !== workOrder.tenantId
      || !["FAILED", "CANCELED", "COMPLETED"].includes(run.status)) {
      throw new Error("Historical cost reconciliation requires a terminal Attempt in this WorkOrder scope.");
    }
    const reason = args.reason.trim();
    if (!reason || reason.length > 1000) throw new Error("A reconciliation reason of 1 to 1000 characters is required.");
    const result = await reconcileFabObservedCost(ctx, run);
    if (result.deltaUsd > 0) {
      await ctx.db.insert("activities", {
        tenantId: workOrder.tenantId, projectId: workOrder.projectId,
        actorType: "HUMAN", action: "ATTEMPT_OBSERVED_COST_RECONCILED",
        description: reason, targetType: "WORK_ORDER", targetId: workOrder._id,
        metadata: { workflowRunId: run._id, ...result, source: "PERSISTED_FAB_MODEL_COMPLETION_EVENTS",
          costCompleteness: "UNCONFIRMED", reservationReleased: false },
      });
    }
    return result;
  },
});
import { executionProfileEvidence, assertReportedExecutionProfileEvidence, validateStoredOfflineResponse } from "../lib/offlineStoredResponse";
