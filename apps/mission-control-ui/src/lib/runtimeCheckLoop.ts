/**
 * Schedule for the runtime-contract check (RuntimeCompatibilityGate).
 *
 * Before: one `runtimeCompatibility.get` every 10 s per open tab, hidden or not (6 calls/min per tab, measured on
 * the qualification deployment; the query returns a constant that changes only on a backend deploy).
 * Now: every 60 s while the tab is visible, nothing while it is hidden, and an immediate check when it becomes
 * visible again, so a client/backend skew is still caught before the operator can act on a returning tab.
 * Failures keep their fast retry (1 s, then 5 s after three) so a backend that is still starting is found quickly.
 */
export const RUNTIME_CHECK_OK_MS = 60_000;

export function nextRuntimeCheckDelayMs(consecutiveFailures: number): number {
  if (consecutiveFailures <= 0) return RUNTIME_CHECK_OK_MS;
  return consecutiveFailures >= 3 ? 5_000 : 1_000;
}

export type RuntimeCheckLoopDeps = {
  /** Resolves true when the check succeeded, false when it failed. Must not throw. */
  check: () => Promise<boolean>;
  isHidden: () => boolean;
  /** Subscribes to visibility changes; returns the unsubscribe function. */
  onVisibilityChange: (listener: () => void) => () => void;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (id: unknown) => void;
};

export function createRuntimeCheckLoop(deps: RuntimeCheckLoopDeps) {
  let timer: unknown = null;
  let stopped = false;
  let inFlight = false;
  let failures = 0;

  const clear = () => { if (timer !== null) { deps.clearTimer(timer); timer = null; } };
  const schedule = () => {
    clear();
    if (stopped || deps.isHidden()) return; // hidden: paused until the visibility listener resumes it
    timer = deps.setTimer(() => { timer = null; void run(); }, nextRuntimeCheckDelayMs(failures));
  };
  const run = async () => {
    if (stopped || inFlight) return;
    inFlight = true;
    try {
      failures = (await deps.check()) ? 0 : failures + 1;
    } finally {
      inFlight = false;
    }
    schedule();
  };

  const unsubscribe = deps.onVisibilityChange(() => {
    if (stopped) return;
    if (deps.isHidden()) { clear(); return; }
    clear();
    void run();
  });

  return {
    start() { void run(); },
    stop() { stopped = true; clear(); unsubscribe(); },
  };
}
