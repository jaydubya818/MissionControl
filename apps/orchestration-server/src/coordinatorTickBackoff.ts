/**
 * Adaptive coordinator tick interval (MissionControl #262).
 *
 * Every tick reads all tasks, the INBOX tasks and all agents from Convex. At a fixed 30 s interval that cost
 * about 1.7 GB of database I/O in four days on an idle qualification deployment. An idle or failing tick now
 * doubles the delay up to a ceiling; any coordinator action returns to the base interval.
 */
export type CoordinatorTickResult = {
  error?: string;
  decompositions?: number;
  decompositionErrors?: number;
  delegations?: number;
  stuckAlerts?: number;
  escalations?: number;
} | null | undefined;

export function coordinatorTickWasActive(result: CoordinatorTickResult): boolean {
  if (!result || result.error) return false;
  return (result.decompositions ?? 0) + (result.decompositionErrors ?? 0) + (result.delegations ?? 0)
    + (result.stuckAlerts ?? 0) + (result.escalations ?? 0) > 0;
}

export function nextCoordinatorTickDelay(previousDelayMs: number, result: CoordinatorTickResult,
  baseMs: number, maxIdleMs: number): number {
  const base = Math.max(1_000, baseMs);
  const ceiling = Math.max(base, maxIdleMs);
  if (coordinatorTickWasActive(result)) return base;
  return Math.min(ceiling, Math.max(base, previousDelayMs) * 2);
}
