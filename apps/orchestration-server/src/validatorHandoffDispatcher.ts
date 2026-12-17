import type { ConvexHttpClient } from "convex/browser";
import { ConvexActions } from "./convexCalls.js";
import { IdlePollGate, idleMaxMs } from "./idlePollGate.js";
import { OperationalErrorLog, PollHealthTracker, classifyError, pollStaleAfterMs, type ClassifiedError, type OperationalErrorRecord, type WorkerPollHealth } from "./workerPollHealth.js";
import { createSignedServiceCommand } from "./serviceCommandClient.js";

/**
 * Validator handoff dispatcher.
 *
 * Once a human has accepted an implementation WorkOrder (state DONE with a COMPLETE handoff), its Mission validator
 * WorkOrder is READY to verify that exact accepted candidate. This worker discovers such validators through a signed,
 * repository-scoped, read-only service query and starts each verification with the signed
 * `verification.adopt-candidate` command (`serviceCommands:verifyAcceptedCandidate`), exactly the command a person
 * would otherwise have to send by hand.
 *
 * It decides nothing itself and cannot widen authority: acceptance, approvals and revisions stay human, the server
 * re-validates every precondition inside its own transaction, and the only identity used is the service identity.
 * Polling rides the same IdlePollGate backoff as the other workers (no new fast poll); a dispatch through this
 * server wakes it.
 */

const DISPATCH_WINDOW_MS = 5 * 60_000;
const FAILURE_BACKOFF_BASE_MS = 30_000;
const FAILURE_BACKOFF_MAX_MS = 10 * 60_000;
const MAX_PER_TICK = 3;

export interface ValidatorHandoffScope {
  projectId: string;
  repositoryId: string;
}

export interface ValidatorHandoffStatus {
  enabled: boolean;
  lastPollAt: number | null;
  dispatchedCount: number;
  duplicateCount: number;
  failedCount: number;
  lastError: string | null;
  poll: WorkerPollHealth;
  /** What the last discovery answered. MALFORMED is a failed poll; EMPTY is a legitimate idle discovery. */
  discovery: { outcome: "UNKNOWN" | "EMPTY" | "ELIGIBLE" | "MALFORMED"; eligibleCount: number | null; at: number | null };
  operationalErrors: { dispatch: OperationalErrorRecord<ValidatorDispatchErrorCode> | null };
}

type ValidatorDispatchErrorCode = ClassifiedError["code"] | "DISPATCH_REFUSED";

interface EligibleHandoff {
  workOrderId: string;
  predecessorWorkOrderId: string;
  expectedCandidateSha: string;
  validatorRevisionNumber: number;
  factoryDefinitionVersionId: string;
}

function validHandoff(value: unknown): value is EligibleHandoff {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Partial<EligibleHandoff>;
  return [row.workOrderId, row.predecessorWorkOrderId, row.factoryDefinitionVersionId]
    .every(id => typeof id === "string" && id.trim().length > 0) &&
    typeof row.expectedCandidateSha === "string" && /^[a-f0-9]{40}$/i.test(row.expectedCandidateSha) &&
    typeof row.validatorRevisionNumber === "number" && Number.isSafeInteger(row.validatorRevisionNumber) &&
    row.validatorRevisionNumber > 0;
}

export class ValidatorHandoffDispatcher {
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private readonly idleGate: IdlePollGate;
  private polling = false;
  private stopped = false;
  private dispatchedCount = 0;
  private duplicateCount = 0;
  private failedCount = 0;
  private lastPollAt: number | null = null;
  private lastError: string | null = null;
  private readonly pollHealth: PollHealthTracker;
  private readonly operationalErrors: OperationalErrorLog<"dispatch", ValidatorDispatchErrorCode>;
  private discovery: ValidatorHandoffStatus["discovery"] = { outcome: "UNKNOWN", eligibleCount: null, at: null };
  /** Per-handoff in-process failure backoff so a persistent refusal (for example no qualified Verification Factory)
   * is not re-sent every tick. Cleared by restart; the server-side checks remain authoritative either way. */
  private readonly failures = new Map<string, { count: number; retryAt: number }>();

  constructor(
    private readonly client: Pick<ConvexHttpClient, "action">,
    private readonly enabled: boolean,
    private readonly scope: ValidatorHandoffScope | undefined,
    /** Called after a dispatch so the Attempt worker claims the new Verification Attempt promptly. */
    private readonly onDispatched?: () => void,
    private readonly pollIntervalMs = boundedInteger(process.env.VALIDATOR_HANDOFF_POLL_MS, 5_000, 300_000, 15_000),
    private readonly now: () => number = Date.now,
  ) {
    const maxIdleMs = idleMaxMs(process.env.FACTORY_IDLE_POLL_MAX_MS);
    this.idleGate = new IdlePollGate(this.pollIntervalMs, maxIdleMs);
    this.pollHealth = new PollHealthTracker(pollStaleAfterMs(this.pollIntervalMs, maxIdleMs), this.now);
    this.operationalErrors = new OperationalErrorLog(["dispatch"] as const, this.now);
  }

  start() {
    if (!this.enabled || !this.scope || this.pollTimer || this.stopped) return;
    this.pollTimer = setInterval(() => { if (this.idleGate.due(this.now())) void this.tick(); }, this.pollIntervalMs);
    void this.tick();
  }

  /** Poll on the next timer tick instead of waiting out an idle backoff (a dispatch just happened here). */
  wake() {
    this.idleGate.wake();
  }

  async stop() {
    this.stopped = true;
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
  }

  status(): ValidatorHandoffStatus {
    return {
      enabled: this.enabled && Boolean(this.scope),
      lastPollAt: this.lastPollAt,
      dispatchedCount: this.dispatchedCount,
      duplicateCount: this.duplicateCount,
      failedCount: this.failedCount,
      lastError: this.lastError,
      poll: this.pollHealth.snapshot(),
      discovery: { ...this.discovery },
      operationalErrors: this.operationalErrors.snapshot(),
    };
  }

  /** One discovery poll plus at most MAX_PER_TICK dispatches. Re-entrant ticks return immediately. */
  async tick(): Promise<{ dispatched: number }> {
    if (!this.enabled || !this.scope || this.polling || this.stopped) return { dispatched: 0 };
    this.polling = true;
    this.lastPollAt = this.now();
    this.pollHealth.started();
    let dispatched = 0;
    let listed = false;
    try {
      const discovery = await this.command("listValidatorHandoffs", "verification.list-handoffs", {
        projectId: this.scope.projectId,
        repositoryId: this.scope.repositoryId,
        limit: MAX_PER_TICK,
      });
      listed = true;
      const wellFormed = Array.isArray(discovery?.eligible) && discovery.eligible.every(validHandoff);
      const eligible: EligibleHandoff[] = wellFormed ? discovery.eligible.slice(0, MAX_PER_TICK) : [];
      for (const handoff of eligible) {
        if (this.stopped) break;
        if (await this.dispatch(handoff)) dispatched += 1;
      }
      if (dispatched > 0) this.lastError = null;
      this.discovery = wellFormed
        ? { outcome: discovery.eligible.length > 0 ? "ELIGIBLE" : "EMPTY", eligibleCount: discovery.eligible.length, at: this.now() }
        : { outcome: "MALFORMED", eligibleCount: null, at: this.now() };
      if (wellFormed) this.pollHealth.succeeded();
      else this.pollHealth.failed("DISCOVERY", "MALFORMED_RESPONSE");
    } catch (error) {
      this.lastError = safeError(error);
      this.pollHealth.failed("DISCOVERY", classifyError(error));
      console.error(`[validator-handoff] Poll failed: ${this.lastError}`);
    } finally {
      // Work resets the cadence; an idle or failed poll backs off like the other workers.
      this.idleGate.record(listed && dispatched > 0, this.now());
      this.polling = false;
    }
    if (dispatched > 0) this.onDispatched?.();
    return { dispatched };
  }

  private async dispatch(handoff: EligibleHandoff): Promise<boolean> {
    if (!this.scope) return false;
    const key = `${handoff.workOrderId}:${handoff.expectedCandidateSha}:${handoff.validatorRevisionNumber}`;
    const now = this.now();
    const failure = this.failures.get(key);
    if (failure && failure.retryAt > now) return false;
    try {
      await this.command("verifyAcceptedCandidate", "verification.adopt-candidate", {
        workOrderId: handoff.workOrderId,
        factoryDefinitionVersionId: handoff.factoryDefinitionVersionId,
        predecessorWorkOrderId: handoff.predecessorWorkOrderId,
        expectedCandidateSha: handoff.expectedCandidateSha,
        reason: `Automatic independent verification of the human-accepted candidate ${handoff.expectedCandidateSha.slice(0, 12)} `
          + `of predecessor ${handoff.predecessorWorkOrderId} (validator handoff dispatcher).`,
      }, `validator-handoff:${key}:${Math.floor(now / DISPATCH_WINDOW_MS)}`);
      this.failures.delete(key);
      this.dispatchedCount += 1;
      return true;
    } catch (error) {
      const message = safeError(error);
      // A replayed commandId means another tick or server already sent this exact command in the window.
      if (/command-replay-detected/.test(message)) {
        this.duplicateCount += 1;
        return false;
      }
      const count = (failure?.count ?? 0) + 1;
      this.failures.set(key, { count, retryAt: now + Math.min(FAILURE_BACKOFF_MAX_MS, FAILURE_BACKOFF_BASE_MS * 2 ** (count - 1)) });
      this.failedCount += 1;
      this.lastError = message;
      const classified = classifyError(error);
      this.operationalErrors.record("dispatch", classified.code === "UNCLASSIFIED" ? "DISPATCH_REFUSED" : classified.code, handoff.workOrderId);
      console.error(`[validator-handoff] Dispatch of ${handoff.workOrderId} refused: ${message}`);
      return false;
    }
  }

  private async command(
    action: "listValidatorHandoffs" | "verifyAcceptedCandidate",
    capability: "verification.list-handoffs" | "verification.adopt-candidate",
    payload: Record<string, unknown>,
    commandId?: string,
  ): Promise<any> {
    if (!this.scope) throw new Error("Validator handoff scope is unavailable.");
    const command = createSignedServiceCommand({
      capability,
      projectId: this.scope.projectId,
      repositoryId: this.scope.repositoryId,
      commandId,
      payload,
    });
    return await this.client.action(ConvexActions.serviceCommands[action] as any, command as any) as any;
  }
}

function boundedInteger(value: string | undefined, min: number, max: number, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
}

function safeError(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).slice(0, 300);
}
