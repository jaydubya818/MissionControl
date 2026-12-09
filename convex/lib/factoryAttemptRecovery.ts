import type { AttemptLease } from "./factoryAttempt";

/**
 * Restart recovery for Factory Attempts (issue #254).
 *
 * Pure policy only. It decides how an interrupted Attempt is recorded and whether the
 * same authorized WorkOrder may be continued once, automatically, without a new human
 * approval. It cannot dispatch, approve, publish or mutate anything.
 *
 * Invariants:
 *  - An interrupted Attempt is terminal. It is never resumed in place: a harness
 *    process that died mid-run has no trustworthy in-memory state, so recovery is
 *    always a replacement Attempt on a fresh branch and worktree. The interrupted
 *    worktree and evidence are preserved.
 *  - The continuation is automatic at most once per WorkOrder revision and Task
 *    lineage, and only inside the frozen Factory budget (attempts, runtime, cost).
 *  - A candidate that already exists is never re-run: it goes to a fresh Verification
 *    Attempt that must bind to the exact same candidate SHA.
 */

export const LEASE_SWEEP_GRACE_MS = 5_000;
export const MAX_AUTOMATIC_RESTART_CONTINUATIONS = 1;
export const RESTART_CONTINUATION_ACTOR = "service:factory-restart-recovery";

export type AttemptInterruptionKind = "GRACEFUL_SHUTDOWN" | "LEASE_EXPIRED";
export type InterruptionDisposition = "INTERRUPTED" | "LOST";

export function interruptionDisposition(kind: AttemptInterruptionKind): InterruptionDisposition {
  return kind === "GRACEFUL_SHUTDOWN" ? "INTERRUPTED" : "LOST";
}

export interface AttemptLastCheckpoint {
  executionPhase?: string;
  currentStepId?: string;
  lastEvent?: { idempotencyKey: string; eventType: string; workflowStep?: string; at: number };
  lastArtifact?: { idempotencyKey: string; artifactType: string; contentHash?: string; at: number };
  headSha?: string;
  treeSha?: string;
  leaseHeartbeatAt?: number;
  eventsObserved: number;
  artifactsObserved: number;
}

const at = (row: any) => Number(row?.sequenceNumber ?? row?.sequence ?? row?._creationTime ?? row?.createdAt ?? 0);
const time = (row: any) => Number(row?._creationTime ?? row?.createdAt ?? row?.startedAt ?? 0);

/** The exact last durable point of the interrupted Attempt, from persisted rows only. */
export function deriveLastCheckpoint(input: { run: any; events: any[]; artifacts: any[] }): AttemptLastCheckpoint {
  const { run } = input;
  const lastEvent = [...input.events].sort((left, right) => at(right) - at(left) || time(right) - time(left))[0];
  const lastArtifact = [...input.artifacts].sort((left, right) => time(right) - time(left))[0];
  return {
    executionPhase: run.executionPhase,
    currentStepId: run.steps?.[run.currentStepIndex]?.stepId,
    ...(lastEvent ? { lastEvent: {
      idempotencyKey: String(lastEvent.idempotencyKey),
      eventType: String(lastEvent.eventType),
      workflowStep: lastEvent.workflowStep,
      at: time(lastEvent),
    } } : {}),
    ...(lastArtifact ? { lastArtifact: {
      idempotencyKey: String(lastArtifact.idempotencyKey),
      artifactType: String(lastArtifact.artifactType),
      contentHash: lastArtifact.contentHash,
      at: time(lastArtifact),
    } } : {}),
    ...(typeof run.headSha === "string" ? { headSha: run.headSha } : {}),
    ...(typeof run.treeSha === "string" ? { treeSha: run.treeSha } : {}),
    ...(run.lease?.heartbeatAt !== undefined ? { leaseHeartbeatAt: run.lease.heartbeatAt } : {}),
    eventsObserved: input.events.length,
    artifactsObserved: input.artifacts.length,
  };
}

export interface InterruptedPortionAccounting {
  /** Execution time actually spent under the lease; dead time after the last heartbeat is excluded. */
  wallClockMs: number;
  /** Measured spend, else the reservation ceiling, else null. Never both. */
  costUsd: number | null;
  costBasis: "MEASURED" | "RESERVATION_CEILING" | "UNAVAILABLE";
}

/**
 * Cost and time of the interrupted portion, computed once at the single terminal
 * transition. A crash charges time only up to the last confirmed heartbeat (the gap to
 * expiry is dead time); a graceful stop charges up to the stop.
 */
export function interruptedPortionAccounting(input: {
  kind: AttemptInterruptionKind;
  lease?: AttemptLease;
  now: number;
  costAuthorization?: { reservedCostUsd?: number; actualCost?: { status?: string; usd?: number } };
  reservedCostUsd?: number;
}): InterruptedPortionAccounting {
  const claimedAt = input.lease?.claimedAt ?? input.now;
  const endedAt = input.kind === "GRACEFUL_SHUTDOWN"
    ? input.now
    : Math.min(input.now, input.lease?.heartbeatAt ?? input.now);
  const measured = input.costAuthorization?.actualCost;
  if (measured?.status === "MEASURED" && Number.isFinite(measured.usd)) {
    return { wallClockMs: Math.max(0, endedAt - claimedAt), costUsd: measured.usd!, costBasis: "MEASURED" };
  }
  const reserved = input.costAuthorization?.reservedCostUsd ?? input.reservedCostUsd;
  return Number.isFinite(reserved)
    ? { wallClockMs: Math.max(0, endedAt - claimedAt), costUsd: reserved!, costBasis: "RESERVATION_CEILING" }
    : { wallClockMs: Math.max(0, endedAt - claimedAt), costUsd: null, costBasis: "UNAVAILABLE" };
}

export interface AttemptInterruptionRecord {
  schema: "factory-attempt-interruption/v1";
  kind: AttemptInterruptionKind;
  disposition: InterruptionDisposition;
  reason: string;
  interruptedAt: number;
  holder: { leaseId?: string; ownerId?: string; workerId?: string; workerSessionId?: string; workerGeneration?: number };
  lease: { claimedAt?: number; heartbeatAt?: number; expiresAt?: number };
  lastCheckpoint: AttemptLastCheckpoint;
  accounting: InterruptedPortionAccounting;
  workspace: "PRESERVED_FOR_RECOVERY";
}

export function buildInterruptionRecord(input: {
  kind: AttemptInterruptionKind;
  reason: string;
  now: number;
  lease?: AttemptLease;
  lastCheckpoint: AttemptLastCheckpoint;
  accounting: InterruptedPortionAccounting;
}): AttemptInterruptionRecord {
  return {
    schema: "factory-attempt-interruption/v1",
    kind: input.kind,
    disposition: interruptionDisposition(input.kind),
    reason: input.reason,
    interruptedAt: input.now,
    holder: {
      leaseId: input.lease?.leaseId,
      ownerId: input.lease?.ownerId,
      workerId: input.lease?.workerId,
      workerSessionId: input.lease?.workerSessionId,
      workerGeneration: input.lease?.workerGeneration,
    },
    lease: { claimedAt: input.lease?.claimedAt, heartbeatAt: input.lease?.heartbeatAt, expiresAt: input.lease?.expiresAt },
    lastCheckpoint: input.lastCheckpoint,
    accounting: input.accounting,
    workspace: "PRESERVED_FOR_RECOVERY",
  };
}

/** The only shape a worker may send to announce its own graceful stop. */
export function parseInterruptionPacket(packet: unknown): { kind: "GRACEFUL_SHUTDOWN"; reason: string } {
  const value = packet as { interruption?: { kind?: unknown; reason?: unknown } } | undefined;
  if (!value || typeof value !== "object" || Object.keys(value).join(",") !== "interruption"
    || value.interruption?.kind !== "GRACEFUL_SHUTDOWN"
    || typeof value.interruption.reason !== "string") {
    throw new Error("A worker interruption report must contain only a typed GRACEFUL_SHUTDOWN interruption.");
  }
  const reason = value.interruption.reason.trim().slice(0, 500);
  return { kind: "GRACEFUL_SHUTDOWN", reason: reason || "Worker shut down gracefully." };
}

export type ContinuationDenial =
  | "NOT_INTERRUPTED"
  | "ATTEMPT_NOT_TERMINAL"
  | "CANCELLATION_REQUESTED"
  | "WORK_ORDER_NOT_CURRENT"
  | "WORK_ORDER_REVISION_CHANGED"
  | "CANDIDATE_ALREADY_CAPTURED"
  | "PUBLICATION_ALREADY_STARTED"
  | "ALREADY_CONTINUED"
  | "AUTOMATIC_CONTINUATION_LIMIT"
  | "BUDGET_UNAVAILABLE"
  | "MAX_ATTEMPTS_EXHAUSTED"
  | "MAX_RUNTIME_EXHAUSTED"
  | "MAX_COST_EXHAUSTED"
  | "VERIFICATION_BINDING_MISSING"
  | "VERIFICATION_CANDIDATE_STALE"
  | "VERIFICATION_SOURCE_NOT_CURRENT";

export type ContinuationDecision =
  | { allowed: true; kind: "IMPLEMENTATION_RETRY" | "VERIFICATION_REBIND"; attemptsUsed: number; consumedRuntimeMs: number; consumedCostUsd: number }
  | { allowed: false; reason: ContinuationDenial };

/** Time and spend one Attempt consumed, each Attempt counted exactly once. */
export function attemptConsumption(run: any, now: number): { runtimeMs: number; costUsd: number } {
  const interruption = run.metadata?.interruption as AttemptInterruptionRecord | undefined;
  const authorization = run.executionCostAuthorization;
  const measured = authorization?.actualCost?.status === "MEASURED" && Number.isFinite(authorization.actualCost.usd)
    ? authorization.actualCost.usd as number : undefined;
  const reserved = authorization?.reservedCostUsd ?? run.reservedCostUsd;
  const runtimeMs = interruption?.accounting
    ? interruption.accounting.wallClockMs
    : Math.max(0, (run.completedAt ?? now) - (run.startedAt ?? now));
  return {
    runtimeMs,
    costUsd: measured ?? (Number.isFinite(reserved) ? reserved : 0),
  };
}

export function evaluateAutomaticContinuation(input: {
  prior: any;
  workOrder: any;
  /** Every Attempt on the WorkOrder, the prior one included. */
  attempts: any[];
  budget?: { maxCostUsd?: number; maxRuntimeMinutes?: number; maxAttempts?: number };
  /** Verification only: the producer candidate the interrupted verifier was bound to. */
  verificationSource?: any;
  /** Verification only: the newest candidate-ready producer Attempt of the WorkOrder. */
  currentCandidateSourceId?: string;
  now: number;
}): ContinuationDecision {
  const { prior, workOrder, attempts, budget, now } = input;
  const deny = (reason: ContinuationDenial): ContinuationDecision => ({ allowed: false, reason });
  const interruption = prior?.metadata?.interruption as AttemptInterruptionRecord | undefined;
  if (!interruption || !["INTERRUPTED", "LOST"].includes(prior?.runtimeDisposition ?? "")) return deny("NOT_INTERRUPTED");
  if (prior.status !== "FAILED") return deny("ATTEMPT_NOT_TERMINAL");
  if (prior.cancellationRequestedAt) return deny("CANCELLATION_REQUESTED");
  if (attempts.some((attempt) => attempt._id !== prior._id && attempt.metadata?.retryOfWorkflowRunId === prior._id)) {
    return deny("ALREADY_CONTINUED");
  }
  const verifier = prior.attemptPurpose === "VERIFICATION";
  const revision = workOrder?.currentRevisionNumber ?? 1;
  // After the outcome sync the execution slot is empty; before it, it still names this Attempt.
  // Anything else, an active Attempt, or a newer Attempt of the same purpose means this one is not current.
  if (!workOrder || ["CANCELED", "SUPERSEDED", "DONE"].includes(workOrder.state)
    || (workOrder.currentExecutionRunId !== undefined && workOrder.currentExecutionRunId !== prior._id)
    || attempts.some((attempt) => attempt._id !== prior._id && attempt._id !== prior.verificationAttemptBinding?.sourceAttemptId
      && (["PENDING", "RUNNING", "PAUSED"].includes(attempt.status)
      || ((attempt.attemptPurpose ?? "IMPLEMENTATION") === (prior.attemptPurpose ?? "IMPLEMENTATION")
        && (attempt.startedAt ?? 0) > (prior.startedAt ?? 0))))) return deny("WORK_ORDER_NOT_CURRENT");
  if ((prior.workOrderRevisionNumber ?? 1) !== revision) return deny("WORK_ORDER_REVISION_CHANGED");
  if (!verifier) {
    if (prior.candidateReadyAt !== undefined || prior.verificationSubject !== undefined || typeof prior.headSha === "string") {
      return deny("CANDIDATE_ALREADY_CAPTURED");
    }
    if (prior.pullRequestUrl || prior.factoryContinuation?.status) return deny("PUBLICATION_ALREADY_STARTED");
  }
  const sameLineage = attempts.filter((attempt) =>
    (attempt.attemptPurpose ?? "IMPLEMENTATION") === (prior.attemptPurpose ?? "IMPLEMENTATION")
    && (attempt.workOrderRevisionNumber ?? 1) === revision
    && (attempt.parentTaskId ?? undefined) === (prior.parentTaskId ?? undefined)
    && (!verifier || attempt.verificationAttemptBinding?.verificationSubjectDigest === prior.verificationAttemptBinding?.verificationSubjectDigest));
  if (sameLineage.filter((attempt) => attempt.metadata?.restartContinuation).length >= MAX_AUTOMATIC_RESTART_CONTINUATIONS) {
    return deny("AUTOMATIC_CONTINUATION_LIMIT");
  }
  if (!budget || !Number.isSafeInteger(budget.maxAttempts) || (budget.maxAttempts ?? 0) < 1
    || !Number.isFinite(budget.maxRuntimeMinutes) || (budget.maxRuntimeMinutes ?? 0) <= 0
    || !Number.isFinite(budget.maxCostUsd) || (budget.maxCostUsd ?? 0) <= 0) return deny("BUDGET_UNAVAILABLE");
  const attemptsUsed = sameLineage.length;
  if (attemptsUsed >= budget.maxAttempts!) return deny("MAX_ATTEMPTS_EXHAUSTED");
  const consumed = sameLineage.map((attempt) => attemptConsumption(attempt, now));
  const consumedRuntimeMs = consumed.reduce((total, item) => total + item.runtimeMs, 0);
  const consumedCostUsd = consumed.reduce((total, item) => total + item.costUsd, 0);
  if (consumedRuntimeMs >= budget.maxRuntimeMinutes! * 60_000) return deny("MAX_RUNTIME_EXHAUSTED");
  if (consumedCostUsd >= budget.maxCostUsd!) return deny("MAX_COST_EXHAUSTED");
  if (verifier) {
    const binding = prior.verificationAttemptBinding;
    const subject = binding?.verificationSubject;
    const source = input.verificationSource;
    if (!binding?.sourceAttemptId || !subject?.candidateSha || !binding.verificationSubjectDigest) {
      return deny("VERIFICATION_BINDING_MISSING");
    }
    if (!source || source._id !== binding.sourceAttemptId || input.currentCandidateSourceId !== String(source._id)
      || (source.workOrderRevisionNumber ?? 1) !== revision
      || source.verificationContractDigest !== workOrder.verificationContractDigest) {
      return deny("VERIFICATION_SOURCE_NOT_CURRENT");
    }
    if (source.headSha !== subject.candidateSha || source.verificationSubject?.digest !== binding.verificationSubjectDigest
      || source.verificationSubject?.candidateSha !== subject.candidateSha) {
      return deny("VERIFICATION_CANDIDATE_STALE");
    }
    return { allowed: true, kind: "VERIFICATION_REBIND", attemptsUsed, consumedRuntimeMs, consumedCostUsd };
  }
  return { allowed: true, kind: "IMPLEMENTATION_RETRY", attemptsUsed, consumedRuntimeMs, consumedCostUsd };
}
