// Controlled, reversible recovery-scenario planning for Factory qualification.
// Pure functions only: the CLI (scripts/recovery-scenario.mjs) owns side effects.
// Runbook: docs/qualification/recovery-runbook.md

export const QUALIFICATION_DEPLOYMENT = "adept-goldfish-756";
// Hosted deployments outside this workload's authority. Never overridable here.
export const FORBIDDEN_DEPLOYMENTS = Object.freeze(["gallant-cassowary-27", "rightful-grasshopper-709", "different-gopher-55"]);
export const LEASE_MS = 120_000; // FACTORY_ATTEMPT_LEASE_DURATION_MS
export const HEARTBEAT_MS = 20_000;

const READ_ONLY_EVIDENCE = ["workflowRuns", "runEvents", "serviceCommandReceipts", "workOrders", "workOrderEvents"];

export const SCENARIOS = Object.freeze({
  "stop-worker-mid-attempt": {
    summary: "Graceful worker shutdown (SIGTERM) while one Attempt is RUNNING.",
    signals: [{ signal: "SIGTERM", afterMs: 0 }],
    expected: [
      "Worker aborts the harness and writes NO terminal outcome (no CANCELED, no FAILED); it sends one typed GRACEFUL_SHUTDOWN interruption while it still holds the lease.",
      "Attempt is FAILED with runtimeDisposition INTERRUPTED within seconds (not after lease expiry), lease cleared, metadata.interruption records the holder and exact last checkpoint, workspace preserved.",
      "If the interruption cannot be delivered the lease expires and the lost-lease sweeper closes the Attempt as LOST (event FACTORY_WORKER_LOST) without waiting for a claim.",
      "A replacement Attempt is dispatched once by the system (actorType SYSTEM, restart-continuation event) inside the frozen Factory budget; a candidate is then verified by a fresh Verification Attempt.",
      "No push, no pull request, no publication permit for the interrupted Attempt.",
    ],
  },
  "kill-worker-mid-attempt": {
    summary: "Crash (SIGKILL) of the worker process while one Attempt is RUNNING.",
    signals: [{ signal: "SIGKILL", afterMs: 0 }],
    expected: [
      "No terminal report from the worker; serviceCommandReceipts show no attempts.report after the kill instant.",
      "Restarted worker registers a new session/generation; renew/report from the old lease identity are fenced (worker-registration-stale).",
      "Claim before expiry: attempt-already-leased. Claim after expiry: FAILED / LOST, replacement Attempt required; the old worktree is preserved for inspection.",
    ],
  },
  "partition-worker-past-lease": {
    summary: "Freeze the worker (SIGSTOP) beyond the lease, then resume it (SIGCONT): a worker that is still running but lost Convex contact.",
    signals: [{ signal: "SIGSTOP", afterMs: 0 }, { signal: "SIGCONT", afterMs: LEASE_MS + 2 * HEARTBEAT_MS }],
    expected: [
      "On resume the next renewal returns lease-expired (or the Attempt is already LOST); the worker aborts locally.",
      "No report from the resumed worker is accepted (Factory attempt report requires the active matching lease).",
      "Exactly one execution owner at any instant: no second claimant runs the same Attempt; recovery is a new Attempt.",
    ],
  },
  "operator-cancel-running": {
    summary: "Operator cancels a RUNNING Attempt in the UI (manual step; no signal).",
    signals: [],
    expected: [
      "MC sets CANCELED immediately, clears the lease, records CANCELLATION_REQUESTED and RUN_CANCELED.",
      "Next worker renewal returns cancellation-requested or attempt-not-running; the worker aborts and does not report.",
      "No publication after the cancellation instant.",
    ],
  },
});

export function parseArguments(argv) {
  const options = { execute: false, owned: false, deployment: undefined, scenario: undefined, workerPid: undefined };
  for (let index = 0; index < argv.length; index++) {
    const value = argv[index];
    if (value === "--execute") options.execute = true;
    else if (value === "--i-own-this-workload") options.owned = true;
    else if (value === "--deployment") options.deployment = argv[++index];
    else if (value === "--scenario") options.scenario = argv[++index];
    else if (value === "--worker-pid") options.workerPid = Number(argv[++index]);
    else throw new Error(`Unknown argument: ${value}`);
  }
  return options;
}

/** Returns a refusal reason, or null when the request may proceed. */
export function refusal(options) {
  if (!options.deployment) return "An explicit --deployment is required (use 'local' for a local backend).";
  if (options.deployment !== "local" && !/^[a-z]+-[a-z]+-\d+$/.test(options.deployment)) return "Deployment name is invalid.";
  if (FORBIDDEN_DEPLOYMENTS.includes(options.deployment)) return `Deployment ${options.deployment} is outside this workload's authority.`;
  if (options.deployment === QUALIFICATION_DEPLOYMENT && !options.owned) {
    return `${QUALIFICATION_DEPLOYMENT} is the live qualification control plane; pass --i-own-this-workload only from the session that owns it.`;
  }
  if (!SCENARIOS[options.scenario]) return `Unknown --scenario. Choose one of: ${Object.keys(SCENARIOS).join(", ")}.`;
  if (options.execute && SCENARIOS[options.scenario].signals.length
    && !(Number.isSafeInteger(options.workerPid) && options.workerPid > 1)) {
    return "--execute requires --worker-pid of the factory worker process.";
  }
  return null;
}

export function plan(options) {
  const scenario = SCENARIOS[options.scenario];
  const target = options.deployment === "local" ? "" : ` --deployment ${options.deployment}`;
  return {
    mode: options.execute ? "EXECUTE" : "DRY_RUN",
    deployment: options.deployment,
    scenario: options.scenario,
    summary: scenario.summary,
    injections: scenario.signals.map((step) => ({ ...step, pid: options.workerPid ?? "<worker-pid>" })),
    expected: scenario.expected,
    evidence: READ_ONLY_EVIDENCE.map((table) => `npx convex data ${table} --limit 50 --format jsonl${target}`),
    evidenceNote: options.deployment === "local"
      ? "Without --deployment the CLI reads .env.local: confirm it targets the local backend before running these."
      : "Read-only. Never print secret values; redact environment values from captured output.",
  };
}
