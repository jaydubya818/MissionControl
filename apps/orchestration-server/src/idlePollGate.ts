/**
 * Idle backoff for the Factory worker poll loops (MissionControl #262).
 *
 * An idle qualification worker polled Convex about 84 times a minute (about 3.6M calls a month against a
 * 1M-call plan): the Attempt poll, the Mission planning claim and the host/route-health reports. The timer still
 * fires at the base interval, but a tick is skipped while the gate says the worker has been idle. Any work (or a
 * wake() from a dispatch through this server) returns to the base interval. Active Attempts are unaffected:
 * leases are renewed by their own heartbeat timers, not by the poll.
 */
export class IdlePollGate {
  private delayMs: number;
  private nextDueAt = 0;

  constructor(private readonly baseMs: number, private readonly maxIdleMs: number) {
    this.baseMs = Math.max(1_000, baseMs);
    this.maxIdleMs = Math.max(this.baseMs, maxIdleMs);
    this.delayMs = this.baseMs;
  }

  /** True when a poll should run now. */
  due(now = Date.now()): boolean {
    return now >= this.nextDueAt;
  }

  /** Record a finished poll. Idle (or failed) polls double the delay up to the ceiling; work resets it. */
  record(hadWork: boolean, now = Date.now()): number {
    this.delayMs = hadWork ? this.baseMs : Math.min(this.maxIdleMs, this.delayMs * 2);
    // Allow for timer jitter so a tick due at the boundary is not skipped for a whole base interval.
    this.nextDueAt = now + this.delayMs - Math.floor(this.baseMs / 2);
    return this.delayMs;
  }

  /** Poll on the next timer tick (new work may exist). */
  wake(): void {
    this.delayMs = this.baseMs;
    this.nextDueAt = 0;
  }
}

export function idleMaxMs(envValue: string | undefined, fallbackMs = 60_000): number {
  const parsed = Number(envValue);
  return Number.isFinite(parsed) && parsed >= 1_000 ? Math.min(parsed, 300_000) : fallbackMs;
}
