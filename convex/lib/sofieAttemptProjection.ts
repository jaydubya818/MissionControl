// Read-only projection of authoritative `workflowRuns` (Attempts) for the Sofie enterprise.read path.
// Every field is copied from a stored record; absent source fields are null. Nothing is inferred
// (no progress percentages, no synthesized states). No authority is granted by this projection.
// Pure module: safe to import from Convex non-test files (no package-root imports).

const denied = (): never => { throw Error('ENTERPRISE_ACCESS_DENIED'); };
export const SOFIE_MAX_ATTEMPTS = 200;
const MAX_RECEIPTS_PER_ATTEMPT = 20;
const MAX_ARTIFACTS_PER_ATTEMPT = 50;
const n = <T>(value: T | undefined): T | null => (value === undefined ? null : value);

type Scoped = { tenantId?: unknown; projectId?: unknown; missionId?: unknown };
const inScope = (mission: any, row: Scoped) =>
  row.tenantId === mission.tenantId && row.projectId === mission.projectId && row.missionId === mission._id;

export function publicationState(run: any) {
  const c = run?.factoryContinuation;
  return c ? {
    status: c.status as string, candidateRevision: c.candidateRevision as string, sourceRevision: c.sourceRevision as string,
    verificationReceiptId: String(c.verificationReceiptId), publishedAt: n<number>(c.publishedAt), publicationValidUntil: n<number>(c.publicationValidUntil),
  } : null;
}

export function projectAttempts(input: { mission: any; runs: any[]; receipts: any[]; artifacts: any[] }) {
  const { mission } = input;
  if (!input.runs.every(r => inScope(mission, r)) || !input.receipts.every(r => inScope(mission, r))
    || !input.artifacts.every(a => inScope(mission, a))) return denied();
  const truncated = input.runs.length > SOFIE_MAX_ATTEMPTS;
  const attempts = input.runs.slice(0, SOFIE_MAX_ATTEMPTS).map(run => {
    const lease = run.lease ?? null;
    const receipts = input.receipts
      .filter(r => r.workflowRunId === run._id || r.verificationAttemptId === run._id)
      .slice(0, MAX_RECEIPTS_PER_ATTEMPT)
      .map(r => ({ id: r._id, status: r.status, verdict: n<string>(r.verdict), candidateRevision: n<string>(r.candidateRevision),
        validUntil: n<number>(r.validUntil), invalidatedAt: n<number>(r.invalidatedAt) }));
    const failed = run.failureClass !== undefined || run.failureCode !== undefined || run.failureReason !== undefined;
    const q = run.executionQuarantine;
    const d = run.retryDecision;
    return {
      id: run._id, runId: run.runId, workOrderId: n<string>(run.workOrderId), workOrderRevisionId: n<string>(run.workOrderRevisionId),
      purpose: n<string>(run.attemptPurpose), status: run.status, executionPhase: n<string>(run.executionPhase),
      executionEnvironment: n<string>(run.executionEnvironment),
      worker: { workerId: n<string>(lease?.workerId), workerSessionId: n<string>(lease?.workerSessionId), workerGeneration: n<number>(lease?.workerGeneration),
        claimedBy: n<string>(run.executionClaimedBy), hostId: n<string>(run.executorHostId), sandboxAllocationId: n<string>(run.sandboxAllocationId) },
      timestamps: { startedAt: n<number>(run.startedAt), claimedAt: n<number>(run.executionClaimedAt), heartbeatAt: n<number>(run.executionHeartbeatAt),
        leaseExpiresAt: n<number>(lease?.expiresAt ?? run.executionLeaseExpiresAt), completedAt: n<number>(run.completedAt), runtimeReconciledAt: n<number>(run.runtimeReconciledAt) },
      failure: failed ? { class: n<string>(run.failureClass), code: n<string>(run.failureCode), stage: n<string>(run.failureStage),
        retryable: n<boolean>(run.retryable), reason: n<string>(run.failureReason) } : null,
      recovery: {
        disposition: n<string>(run.runtimeDisposition), reason: n<string>(run.runtimeDispositionReason),
        staleRecoveryCount: n<number>(run.executionStaleRecoveryCount), attemptNumber: n<number>(run.executionAttemptNumber),
        retryOfClaimId: n<string>(run.executionRetryOfClaimId), retryReason: n<string>(run.executionRetryReason),
        quarantine: q ? { code: q.code, reason: q.reason, quarantinedAt: q.quarantinedAt } : null,
        retryDecision: d ? { allowed: d.allowed, sourceAttemptId: n<string>(d.sourceAttemptId), replacementAttemptId: n<string>(d.replacementAttemptId) } : null,
      },
      continuation: publicationState(run),
      verification: { sourceAttemptId: n<string>(run.verificationAttemptBinding?.sourceAttemptId), evidenceState: n<string>(run.evidenceState), receipts },
      candidate: { headSha: n<string>(run.headSha), treeSha: n<string>(run.treeSha), executionBaseSha: n<string>(run.executionBaseSha) },
      artifactIds: input.artifacts.filter(a => a.workflowRunId === run._id).map(a => String(a._id)).sort().slice(0, MAX_ARTIFACTS_PER_ATTEMPT),
    };
  });
  return { attempts, attemptsTruncated: truncated };
}
