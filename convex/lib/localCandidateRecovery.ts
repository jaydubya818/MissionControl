import { computeCanonicalHash } from "./genomeHash";

const ATTEMPT_LOCAL_FIELDS = [
  "_id", "_creationTime", "lease", "completedAt", "failureReason", "failureClass", "failureCode",
  "failureStage", "retryable", "retryDecision", "executionPhase", "verificationSubject", "candidateReadyAt",
  "executionBaseSha", "headSha", "treeSha", "pullRequestNumber", "pullRequestId", "pullRequestProviderId",
  "pullRequestUrl", "pullRequestDraftAtPublication", "publishedAt", "factoryContinuation", "returnHandoff",
  "executorInvocationId", "primaryTraceId", "sandboxAllocationId", "sandboxResultDigest", "sandboxTeardownVerifiedAt",
  "executionCostAuthorization", "spentUsd", "reservedCostUsd", "executionCheckpoint", "executionQuarantine",
  "cancellationRequestedAt", "cancellationRequestedBy", "executionClaimId", "executionClaimedBy",
  "executionClaimedAt", "executionLeaseExpiresAt", "executionHeartbeatAt", "executionAttemptNumber",
  "executionStaleRecoveryCount", "executionRetryOfClaimId", "executionRetryReason", "executionBindingDigest",
  "verificationAttemptBinding", "verificationIsolationAttestation", "routingDecisionId", "routingDecisionDigest",
  "executionRoutingSnapshot", "evidenceState", "humanInterventions",
] as const;

export function buildLocalCandidateRecoveryRows(input: {
  failedAttempt: any;
  recoveryRunId: string;
  requestedAt: number;
  actorId: string;
  reason: string;
  previousLease: {
    leaseId: string;
    workerId: string;
    workerSessionId: string;
    workerGeneration: number;
  };
  sourceCandidate: { candidateSha: string; treeSha: string; sourceRevision: string };
  structuredResult: unknown;
  structuredResultArtifactId: string;
  structuredResultContentHash: string;
  structuredResultClaimLeaseId: string;
  structuredResultClaimWorkerId: string;
  structuredResultClaimWorkerSessionId: string;
  structuredResultClaimWorkerGeneration: number;
}) {
  const recoveryManifest = {
    ...input.failedAttempt.executionManifest,
    causation: {
      ...input.failedAttempt.executionManifest.causation,
      workflowRunId: input.recoveryRunId,
    },
  };
  const recoveryAttempt: any = { ...input.failedAttempt };
  for (const key of ATTEMPT_LOCAL_FIELDS) delete recoveryAttempt[key];
  Object.assign(recoveryAttempt, {
    runId: input.recoveryRunId,
    executionManifest: recoveryManifest,
    executionManifestDigest: `sha256:${computeCanonicalHash(recoveryManifest)}`,
    status: "PENDING",
    currentStepIndex: 0,
    totalSteps: 1,
    steps: [{
      stepId: "candidate-attestation",
      status: "PENDING",
      kind: "GATE",
      isolation: "READ_ONLY",
      failurePolicy: "BLOCK",
      retryCount: 0,
    }],
    context: { source: "local-candidate-recovery", recoverySourceAttemptId: input.failedAttempt._id },
    initialInput: `Attest the exact unpublished candidate from failed Attempt ${input.failedAttempt.runId}.`,
    checkpointSummary: "Exact failed-publication candidate is awaiting local attestation without executor replay.",
    checkpointAt: input.requestedAt,
    runtimeDisposition: "RECOVERABLE",
    runtimeDispositionReason: input.reason,
    runtimeReconciledAt: input.requestedAt,
    startedAt: input.requestedAt,
    metadata: {
      localCandidateRecovery: {
        sourceAttemptId: input.failedAttempt._id,
        sourceExecutionManifestDigest: input.failedAttempt.executionManifestDigest,
        sourceCandidateSha: input.sourceCandidate.candidateSha,
        sourceTreeSha: input.sourceCandidate.treeSha,
        sourceRevision: input.sourceCandidate.sourceRevision,
        structuredResult: input.structuredResult,
        structuredResultArtifactId: input.structuredResultArtifactId,
        structuredResultContentHash: input.structuredResultContentHash,
        structuredResultClaimLeaseId: input.structuredResultClaimLeaseId,
        structuredResultClaimWorkerId: input.structuredResultClaimWorkerId,
        structuredResultClaimWorkerSessionId: input.structuredResultClaimWorkerSessionId,
        structuredResultClaimWorkerGeneration: input.structuredResultClaimWorkerGeneration,
        requestedAt: input.requestedAt,
        requestedBy: input.actorId,
        reason: input.reason,
        previousLease: input.previousLease,
      },
    },
  });
  return {
    recoveryAttempt,
    sourcePatch: {
      retryDecision: {
        allowed: true,
        reason: input.reason,
        evaluatedAt: input.requestedAt,
        sourceAttemptId: String(input.failedAttempt._id),
      },
    },
  };
}

/** Creates a completed, non-executing source continuation. The caller binds a
 * new canonical subject after insert because the source Attempt id is part of
 * that subject's identity. */
export function buildVerificationCandidateContinuation(input: {
  failedAttempt: any;
  continuationRunId: string;
  requestedAt: number;
  actorId: string;
  reason: string;
  failedVerificationAttemptId: string;
  failedVerificationRunId: string;
}) {
  const executionManifest = {
    ...input.failedAttempt.executionManifest,
    causation: {
      ...input.failedAttempt.executionManifest?.causation,
      workflowRunId: input.continuationRunId,
    },
  };
  const continuation: any = { ...input.failedAttempt };
  for (const key of ATTEMPT_LOCAL_FIELDS) delete continuation[key];
  Object.assign(continuation, {
    runId: input.continuationRunId,
    executionManifest,
    executionManifestDigest: `sha256:${computeCanonicalHash(executionManifest)}`,
    isMutating: false,
    status: "COMPLETED",
    currentStepIndex: 1,
    totalSteps: 1,
    steps: [{
      stepId: "candidate-reattestation",
      status: "DONE",
      kind: "GATE",
      isolation: "READ_ONLY",
      failurePolicy: "BLOCK",
      retryCount: 0,
      completedAt: input.requestedAt,
    }],
    context: { source: "verification-candidate-continuation", sourceAttemptId: input.failedAttempt._id },
    initialInput: `Re-attest the exact candidate from failed source Attempt ${input.failedAttempt.runId}.`,
    checkpointSummary: "Exact unchanged candidate re-attested without executor replay.",
    checkpointAt: input.requestedAt,
    runtimeDisposition: "RECOVERABLE",
    runtimeDispositionReason: input.reason,
    runtimeReconciledAt: input.requestedAt,
    startedAt: input.requestedAt,
    completedAt: input.requestedAt,
    metadata: {
      verificationCandidateContinuation: {
        sourceAttemptId: input.failedAttempt._id,
        sourceExecutionManifestDigest: input.failedAttempt.executionManifestDigest,
        failedVerificationAttemptId: input.failedVerificationAttemptId,
        failedVerificationRunId: input.failedVerificationRunId,
        candidateSha: input.failedAttempt.headSha,
        treeSha: input.failedAttempt.treeSha,
        sourceRevision: input.failedAttempt.executionBaseSha,
        requestedAt: input.requestedAt,
        requestedBy: input.actorId,
        reason: input.reason,
        executorReplay: false,
      },
    },
  });
  return continuation;
}

/** Re-homes an accepted predecessor's exact, immutable Git candidate under a
 * VALIDATOR WorkOrder as a completed, non-executing source Attempt, so the
 * existing Policy V2 verification scheduler can run a separate Verification
 * Attempt against it under the validator's own frozen contract. The executor
 * is never replayed. The caller binds a new canonical subject after insert
 * because the source Attempt id and WorkOrder identity are part of it. */
export function buildValidatorCandidateAdoption(input: {
  predecessorAttempt: any;
  validatorWorkOrder: any;
  adoptionRunId: string;
  requestedAt: number;
  actorId: string;
  reason: string;
}) {
  const source = input.predecessorAttempt;
  const validator = input.validatorWorkOrder;
  if (validator?.missionRole !== "VALIDATOR" || !validator.missionId) {
    throw new Error("Candidate adoption requires a Mission validator WorkOrder.");
  }
  if (source?.status !== "COMPLETED" || source.attemptPurpose !== "IMPLEMENTATION") {
    throw new Error("Candidate adoption requires a completed implementation Attempt.");
  }
  if (!source.executionManifestDigest || !source.executionBaseSha || !source.headSha || !source.treeSha
    || source.verificationSubject?.kind === "FILE_OUTPUT") {
    throw new Error("Candidate adoption requires an exact durable Git candidate identity.");
  }
  if (source.missionId !== validator.missionId || source.tenantId !== validator.tenantId
    || source.projectId !== validator.projectId || source.repositoryId !== validator.repositoryId) {
    throw new Error("Candidate adoption is outside the validator's Mission, workspace and repository scope.");
  }
  if (!validator.verificationContractDigest || !validator.qualityContractDigest) {
    throw new Error("Candidate adoption requires the validator's frozen verification contract.");
  }
  const executionManifest = {
    ...source.executionManifest,
    causation: { ...source.executionManifest?.causation, workflowRunId: input.adoptionRunId },
  };
  const adopted: any = { ...source };
  for (const key of ATTEMPT_LOCAL_FIELDS) delete adopted[key];
  delete adopted.parentTaskId;
  Object.assign(adopted, {
    runId: input.adoptionRunId,
    workOrderId: validator._id,
    workOrderRevisionNumber: validator.currentRevisionNumber ?? 1,
    workOrderRevisionId: validator.currentRevisionId,
    verificationContractDigest: validator.verificationContractDigest,
    qualityContractDigest: validator.qualityContractDigest,
    missionId: validator.missionId,
    missionRole: "VALIDATOR",
    attemptPurpose: "IMPLEMENTATION",
    executionManifest,
    executionManifestDigest: `sha256:${computeCanonicalHash(executionManifest)}`,
    isMutating: false,
    status: "COMPLETED",
    currentStepIndex: 1,
    totalSteps: 1,
    steps: [{
      stepId: "candidate-adoption",
      status: "DONE",
      kind: "GATE",
      isolation: "READ_ONLY",
      failurePolicy: "BLOCK",
      retryCount: 0,
      completedAt: input.requestedAt,
    }],
    context: { source: "validator-candidate-adoption", predecessorAttemptId: source._id },
    initialInput: `Adopt the exact accepted candidate from Attempt ${source.runId} for independent validation.`,
    checkpointSummary: "Exact accepted candidate adopted for independent validation without executor replay.",
    checkpointAt: input.requestedAt,
    runtimeDisposition: "RECOVERABLE",
    runtimeDispositionReason: input.reason,
    runtimeReconciledAt: input.requestedAt,
    startedAt: input.requestedAt,
    completedAt: input.requestedAt,
    metadata: {
      validatorCandidateAdoption: {
        predecessorAttemptId: source._id,
        predecessorWorkOrderId: source.workOrderId,
        predecessorExecutionManifestDigest: source.executionManifestDigest,
        candidateSha: source.headSha,
        treeSha: source.treeSha,
        sourceRevision: source.executionBaseSha,
        requestedAt: input.requestedAt,
        requestedBy: input.actorId,
        reason: input.reason,
        executorReplay: false,
      },
    },
  });
  return adopted;
}
