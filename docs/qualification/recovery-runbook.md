# Recovery scenarios and clean repeat — runbook (Workstream D)

Prepared for the primary session, which alone may run it against the
qualification control plane. Nothing here has been executed against a hosted
deployment. Component tests (below) are preparation, not qualification
evidence for Phase 3–8.

Companion records: [roadmap](autonomous-factory-roadmap.md),
[worker runtime operations](../software-factory/worker-runtime-operations.md),
[workstream record](workstreams/ws-D.md).

## 1. Recovery mechanisms (map)

| Mechanism | Where | Authoritative rule |
| --- | --- | --- |
| Worker identity | `convex/workspaceHostBindings.ts`, `factoryHostReporter.ts` | Stable worker ID; new session per process start; server increments generation on session change |
| Attempt lease (acquire) | `factory/attempts.ts` `claimInternal`, `lib/factoryAttempt.ts` `evaluateAttemptClaim` | Claimable only PENDING/RUNNING with no active lease; 15–120 s; worker capacity counted server-side across sessions. Lost claim response (D-5, owner-approved 2026-11-29): the same worker session retries with the same lease ID and gets the identical lease back only while it is live and nothing ran (`factoryLeaseHasExecutionEvidence`) |
| Lease renew | `renewInternal`, `renewAttemptLease`; worker `execute()` heartbeat | Exact lease ID + owner + worker/session/generation, unexpired, Attempt RUNNING, no cancellation, registration current. Worker: a rejection stops at once; transport errors/hangs are retried only until `confirmedFrom + lease − 2 × heartbeat` (stop ≥ 20 s before expiry) |
| Lease expiry / reclaim | `factoryAttemptRequiresReplacementOnClaim`, `failLostAttempt` | An expired RUNNING lease is never handed to a new executor: next claim marks the Attempt FAILED with `runtimeDisposition: LOST` and requires a replacement Attempt (remote backends: `RETRYABLE_INFRA`) |
| Report / publication fencing | `reportInternal`, `authorizePublicationInternal` | Require the active matching lease and current registration; a terminal report clears the lease |
| Cancellation | `workflowRuns.requestCancellation` | Factory Attempts become CANCELED immediately with the lease cleared; the worker learns through renewal (`cancellation-requested` / `attempt-not-running`); refused once publication is authorized |
| Service-command replay | `serviceCommands.ts` `authorize` / `claim` / `deny` / `complete`, `serviceCommandReceipts` | HMAC envelope, TTL ≤ 5 min, 30 s skew; one receipt per `commandId`, forever; any reuse is denied (`command-replay-detected`) |
| Duplicate dispatch | `workOrders.dispatchWorkOrder` | `idempotencyKey` → `<key>:dispatched` event returns the existing run |
| Worker restart / resume | `factoryAttemptWorker.ts` `stop()`, `index.ts` SIGTERM/SIGINT | Graceful stop aborts in-flight Attempts and (after the Workstream D fix) writes no terminal outcome; the lease expires and MC classifies LOST |
| Accounting journal | `accountingDeliveryJournal.ts` | fsync + link publish, retained temporaries, restart recovery of a complete temporary; boundary hooks tested in `accountingDelivery.test.ts` |

Hard cases pinned by tests in this workstream:
`convex/__tests__/recoveryHardCases.test.ts` (replay, expiry, forged reuse,
lost action, expired-lease revival, reclaim fencing, restart fencing,
cancellation, terminal→running, late report) and two worker cases in
`apps/orchestration-server/src/__tests__/factoryAttemptWorker.test.ts`.

## 2. Pre-flight (every scenario)

1. Confirm you own the live workload. The helper refuses
   `adept-goldfish-756` without `--i-own-this-workload` and always refuses
   `gallant-cassowary-27`, `rightful-grasshopper-709`, `different-gopher-55`.
2. Exactly one Attempt RUNNING for the target worker
   (`CODEX_WORKER_MAX_CONCURRENT_RUNS=1`). Record its `_id`, `runId`,
   `lease.leaseId`, `lease.workerSessionId`, `lease.workerGeneration`,
   `lease.expiresAt`.
3. Find the worker PID: the node process running the orchestration server
   (`pgrep -fl orchestration-server`), not the `pnpm` wrapper.
4. Dry run first:
   `node scripts/recovery-scenario.mjs --deployment <name> --scenario <id>`.
   It prints the injections, the expected transitions and read-only evidence
   commands. `--execute --worker-pid <pid>` only sends the listed signals to a
   process whose command line is recognized as the factory worker.
5. Evidence capture is read-only (`npx convex data <table> --deployment <name>`).
   Never print environment values or secrets; redact before committing.

## 3. Scenarios

Lease 120 s, heartbeat 20 s (`FACTORY_ATTEMPT_LEASE_DURATION_MS`,
`HEARTBEAT_INTERVAL_MS`). "T0" is the injection instant.

### 3.1 `stop-worker-mid-attempt` (SIGTERM)

- Injection: SIGTERM to the worker while the harness runs. Reversible: restart
  the worker with the launcher.
- Expected: no `attempts.report` with a terminal after T0; no CANCELED.
  Attempt stays RUNNING until `lease.expiresAt`. After the restart, the new
  session (generation +1) cannot renew or report for the old lease
  (`worker-registration-stale`). The first claim after expiry returns
  `worker-lease-lost-new-attempt-required` and writes FAILED / LOST with a
  `RUN_FAILED` event, `errorCategory: FACTORY_WORKER_LOST`.
- Evidence: `workflowRuns` row before/after; `runEvents` for the run;
  `serviceCommandReceipts` after T0 (capabilities and statuses only); worker
  log lines `[factory-worker]`; `workspaceHostBindings` session/generation.
- Pass: exactly one execution owner over time; no push/PR/permit after T0;
  WorkOrder shows a failure requiring retry, not "canceled".
- Before the fix the worker reported terminal CANCELED here (confirmed by test).

### 3.2 `kill-worker-mid-attempt` (SIGKILL)

- Injection: SIGKILL. Reversible: restart the worker.
- Expected: as 3.1 without any shutdown evidence packet. Claim before expiry:
  `attempt-already-leased`; capacity for the stable worker ID stays occupied
  until expiry. Workspace is preserved (`PRESERVE_FOR_OPERATOR_INSPECTION`).
- Evidence: as 3.1, plus `git -C <checkout> worktree list` and the ownership
  manifest under `.mission-control/worker-state/` (read only; never edit).
- Pass: no second executor started for the same Attempt; recovery is a new
  Attempt through the governed retry path.

### 3.3 `partition-worker-past-lease` (SIGSTOP, then SIGCONT after 160 s)

Simulates a worker that is still running but has lost Convex contact (the
control plane sees exactly what a network drop produces: no renewals). Prefer
this to a real network drop: toggling the Mac's network also cuts the primary
session's own tools and the GitHub helper.

- Injection: SIGSTOP at T0; SIGCONT at T0 + lease + 2 heartbeats. The helper
  sends SIGCONT on its own exit or interruption so the worker is never left
  frozen. Manual fallback: `kill -CONT <pid>`.
- Expected: on resume the next renewal returns `lease-expired` (or
  `attempt-not-running` if another poll already closed it as LOST); the worker
  aborts locally and every late report is rejected with "requires the active
  matching lease". If the same worker polls before anyone else, its own claim
  closes the Attempt as LOST; it never resumes execution of it.
- Pass: no accepted `attempts.report` or publication command after
  `lease.expiresAt`; serviceCommandReceipts after that instant are FAILED/DENIED
  for this Attempt.

### 3.4 `operator-cancel-running` (manual, UI)

- Injection: cancel the running Attempt from the run inspector with a reason.
- Expected: immediate CANCELED, lease cleared, `CANCELLATION_REQUESTED` and
  `RUN_CANCELED` events; next renewal `cancellation-requested` or
  `attempt-not-running`; worker aborts and writes nothing terminal. Refused
  while `factoryContinuation.status` is `PUBLICATION_AUTHORIZED`.
- Pass: no publication after the cancel instant; the worker becomes idle.

### 3.5 Not scripted (protected or offline-only)

| Case | Why | Coverage |
| --- | --- | --- |
| Revoke the service identity (remove the two service variables) | Credential/deployment change: primary-session decision; reversible only with a new `convex env set` | Every command then fails `service-command-secret-not-configured` (denied receipts) |
| Command replay / expired envelope / forged reuse | Needs a signing secret; must not be replayed against hosted deployments | `recoveryHardCases.test.ts` |
| Journal write failure | Host filesystem fault injection | `accountingDelivery.test.ts` boundary cases |

## 4. Clean repeat

Goal: a second run that provably starts from the same empty application state,
with a new Mission and nothing carried over except declared, versioned
learning records.

### 4.1 Reset

1. **Stop** the worker (SIGTERM) and let every RUNNING Attempt reach a terminal
   or LOST state (wait > 120 s after the last renewal). Pending accounting
   entries must be ACKNOWLEDGED before the repeat (inspect only; never edit the
   journal).
2. **Repository** (`mc-qualification-todo`, owned by the primary session):
   record the baseline commit `B` and its tree `T = git rev-parse B^{tree}`.
   The repeat run's base must be exactly `B`. Leave prior factory branches and
   PRs in place as run-1 evidence (do not delete); confirm no open factory PR
   targets the default branch.
3. **Worker checkout**: a new clone in a new directory (new
   `CODEX_WORKER_CHECKOUT_ROOT`), checked out at `B`; no
   `.mission-control/worktrees`, `git worktree list` shows one entry,
   `git status --porcelain` is empty. Restart the worker (new session and
   generation) and confirm the host binding reports `baseCommit = B`,
   `dirty: false`.
4. **Control plane**: submit a **new Mission** through the canonical intake
   with the same intent text. Never reuse or re-plan the run-1 Mission, plan,
   WorkOrders or Attempts, and never dispatch a retry of a run-1 Attempt.
5. **No injected code**: nobody commits to the repository between runs; the
   only inputs are the Mission intent text and the factory's own outputs.

### 4.2 Proof of no carry-over (record each value)

| Check | Command / source | Pass |
| --- | --- | --- |
| Empty workspace digest | `git -C <checkout> ls-tree -r --full-tree B \| shasum -a 256` before the run, compared with run 1's recorded value | Identical digests; tree contains no application files |
| Clean checkout | `git status --porcelain --ignored`, `ls .mission-control` | Empty / absent |
| Fresh worker identity | `workspaceHostBindings` session ID and generation | Session differs from run 1; generation increased |
| New Mission and plan | `missions`, `missionPlans` rows | New IDs; `_creationTime` after the repeat start; plan revision 1 |
| New WorkOrders / Attempts only | `workOrders`, `workflowRuns` filtered to the new Mission | Every row created after the repeat start; none references a run-1 WorkOrder, Attempt or `retryOfWorkflowRunId` |
| Base revision | Attempt `executionManifest.repository.baseSha` | Equals `B` |
| No stale receipts consumed | `serviceCommandReceipts` after the repeat start | Only new command IDs; zero `replayDetectedAt` |
| Declared learning carry-over | `learningSignals`, `memoryConsolidations`, `factoryMemoryDocuments` created between runs | Listed in the run record; none contains application source |

Record `B`, `T`, both digests, the run-1 and run-2 Mission IDs and plan IDs, and
the worker session/generation pairs in the qualification record.
