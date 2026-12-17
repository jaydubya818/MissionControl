/**
 * Poll-health and operational-error tracking for the Factory worker poll loops (observability only).
 *
 * A worker's legacy `lastError` mixes every failure kind and is only cleared by specific work, so a poll that
 * failed once kept showing as failing after later polls succeeded. This module records the poll lifecycle
 * separately. Everything it retains is a stable code from a closed set, a timestamp, a count or an identifier
 * that the status already exposes: no exception text, provider output or payload is stored, so the public
 * /health representation cannot carry sensitive message content through these fields.
 *
 * Poll outcomes:
 * - SUCCEEDED: every step of the poll completed and no dependency is unresolved. Only this clears the current
 *   error and degradation, resets consecutive failures and advances lastSucceededAt.
 * - DEGRADED: the round trips completed (communication is fresh) but a dependency is unresolved or incomplete,
 *   for example orphan reconciliation still failing inside its throttle window, or a cleanup with failed
 *   resources. It is never recovery: the current error is kept and the degradation is reported.
 * - FAILED: a step threw or returned a malformed response.
 * - SKIPPED: no request was made (for example no shared slot). Neither success nor failure.
 * It never retries, signs, dispatches or changes any control.
 */

/** Signed service commands expire one minute after issue; a poll older than that has certainly finished. */
export const POLL_REQUEST_BUDGET_MS = 60_000;

/** Denial reasons the Mission Control service-command gate actually emits (convex/serviceCommands.ts). */
const KNOWN_DENIAL_CODES = new Set([
  "signature-invalid",
  "service-command-secret-not-configured",
  "command-scope-mismatch",
  "command-replay-detected",
  "command-evidence-invalid",
  "payload-too-large",
  "payload-json-invalid",
]);

export type ErrorClass = "TRANSPORT_FAILED" | "SERVICE_COMMAND_DENIED" | "UNCLASSIFIED";
export type PollStage = "OFFLINE_REPLAY" | "RECONCILIATION" | "DISCOVERY" | "CLAIM";
export type PollFailureCode = ErrorClass | "MALFORMED_RESPONSE";
export type PollDegradationCode = "RECONCILIATION_UNRESOLVED" | "CLEANUP_INCOMPLETE";
export type PollSkipCode = "SHARED_SLOT_UNAVAILABLE";
export type PollFreshness = "NEVER_SUCCEEDED" | "FRESH" | "STALE" | "DEGRADED" | "FAILING";

export interface ClassifiedError {
  code: ErrorClass;
  /** Only a value from KNOWN_DENIAL_CODES; never free text. */
  denialCode: string | null;
}

/** Map an error to a closed set of codes. The message is read here and then discarded. */
export function classifyError(error: unknown): ClassifiedError {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const denied = /^Service command denied \(([a-z-]{1,64})\)\.?$/.exec(message.trim());
  if (denied) return { code: "SERVICE_COMMAND_DENIED", denialCode: KNOWN_DENIAL_CODES.has(denied[1]) ? denied[1] : null };
  if (/\b(fetch failed|socket hang up|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|EPIPE|network error)\b/i.test(message)) {
    return { code: "TRANSPORT_FAILED", denialCode: null };
  }
  return { code: "UNCLASSIFIED", denialCode: null };
}

/** Accept an identifier only if it is short and made of identifier characters. */
export function safeIdentifier(value: unknown): string | null {
  const text = typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
  return /^[A-Za-z0-9_.:-]{1,128}$/.test(text) ? text : null;
}

export interface PollFailureRecord {
  at: number;
  stage: PollStage;
  code: PollFailureCode;
  denialCode: string | null;
}

export interface WorkerPollHealth {
  lastStartedAt: number | null;
  /** A complete poll with nothing unresolved. */
  lastSucceededAt: number | null;
  /** Round trips completed (SUCCEEDED or DEGRADED): communication freshness, not readiness. */
  lastCommunicatedAt: number | null;
  lastDegradedAt: number | null;
  lastFailedAt: number | null;
  lastSkippedAt: number | null;
  lastSkipCode: PollSkipCode | null;
  consecutiveFailures: number;
  totalFailures: number;
  /** The current poll failure; cleared only by a later SUCCEEDED poll. */
  currentError: PollFailureRecord | null;
  /** The current unresolved dependency; cleared only by a later SUCCEEDED poll. */
  currentDegradation: PollDegradationCode | null;
  /** History: the most recent poll failure, retained after recovery. */
  lastFailure: PollFailureRecord | null;
  staleAfterMs: number;
  freshness: PollFreshness;
}

/** Idle ceiling + one base interval + the signed-request budget. */
export function pollStaleAfterMs(pollIntervalMs: number, maxIdleMs: number): number {
  return Math.max(pollIntervalMs, maxIdleMs) + pollIntervalMs + POLL_REQUEST_BUDGET_MS;
}

export class PollHealthTracker {
  private lastStartedAt: number | null = null;
  private lastSucceededAt: number | null = null;
  private lastCommunicatedAt: number | null = null;
  private lastDegradedAt: number | null = null;
  private lastFailedAt: number | null = null;
  private lastSkippedAt: number | null = null;
  private lastSkipCode: PollSkipCode | null = null;
  private consecutiveFailures = 0;
  private totalFailures = 0;
  private currentError: PollFailureRecord | null = null;
  private currentDegradation: PollDegradationCode | null = null;
  private lastFailure: PollFailureRecord | null = null;

  constructor(private readonly staleAfterMs: number, private readonly now: () => number = Date.now) {}

  started(): void {
    this.lastStartedAt = this.now();
  }

  /** Every step of this poll completed and no dependency is unresolved. */
  succeeded(): void {
    const at = this.now();
    this.lastSucceededAt = at;
    this.lastCommunicatedAt = at;
    this.consecutiveFailures = 0;
    this.currentError = null;
    this.currentDegradation = null;
  }

  /** Round trips completed but a dependency is unresolved: communication is fresh, recovery is not complete. */
  degraded(code: PollDegradationCode): void {
    const at = this.now();
    this.lastCommunicatedAt = at;
    this.lastDegradedAt = at;
    this.currentDegradation = code;
  }

  failed(stage: PollStage, failure: ClassifiedError | "MALFORMED_RESPONSE"): void {
    const at = this.now();
    const record: PollFailureRecord = failure === "MALFORMED_RESPONSE"
      ? { at, stage, code: "MALFORMED_RESPONSE", denialCode: null }
      : { at, stage, code: failure.code, denialCode: failure.denialCode };
    this.lastFailedAt = at;
    this.consecutiveFailures += 1;
    this.totalFailures += 1;
    this.currentError = record;
    this.lastFailure = { ...record };
  }

  /** The poll did not run. Neither success nor failure. */
  skipped(code: PollSkipCode): void {
    this.lastSkippedAt = this.now();
    this.lastSkipCode = code;
  }

  snapshot(): WorkerPollHealth {
    const now = this.now();
    const freshness: PollFreshness = this.currentError !== null
      ? "FAILING"
      : this.currentDegradation !== null
        ? "DEGRADED"
        : this.lastSucceededAt === null
          ? "NEVER_SUCCEEDED"
          : now - this.lastSucceededAt > this.staleAfterMs ? "STALE" : "FRESH";
    return {
      lastStartedAt: this.lastStartedAt,
      lastSucceededAt: this.lastSucceededAt,
      lastCommunicatedAt: this.lastCommunicatedAt,
      lastDegradedAt: this.lastDegradedAt,
      lastFailedAt: this.lastFailedAt,
      lastSkippedAt: this.lastSkippedAt,
      lastSkipCode: this.lastSkipCode,
      consecutiveFailures: this.consecutiveFailures,
      totalFailures: this.totalFailures,
      currentError: this.currentError ? { ...this.currentError } : null,
      currentDegradation: this.currentDegradation,
      lastFailure: this.lastFailure ? { ...this.lastFailure } : null,
      staleAfterMs: this.staleAfterMs,
      freshness,
    };
  }
}

export interface OperationalErrorRecord<K extends string = string> {
  code: K;
  at: number;
  count: number;
  /** The run or owner the failure belongs to, captured by the failing operation itself. */
  subjectId: string | null;
}

/** Most recent failure per non-poll category, as codes only. Never cleared by poll success. */
export class OperationalErrorLog<C extends string, K extends string = string> {
  private readonly records = new Map<C, OperationalErrorRecord<K>>();

  constructor(private readonly categories: readonly C[], private readonly now: () => number = Date.now) {}

  record(category: C, code: K, subjectId?: unknown): void {
    const previous = this.records.get(category);
    this.records.set(category, { code, at: this.now(), count: (previous?.count ?? 0) + 1, subjectId: safeIdentifier(subjectId) });
  }

  snapshot(): Record<C, OperationalErrorRecord<K> | null> {
    const out = {} as Record<C, OperationalErrorRecord<K> | null>;
    for (const category of this.categories) {
      const record = this.records.get(category);
      out[category] = record ? { ...record } : null;
    }
    return out;
  }
}
