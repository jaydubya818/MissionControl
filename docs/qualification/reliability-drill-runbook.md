# Reliability qualification: recovery drill driver and duplicate-execution proof

Prepared for the primary session. **Nothing here has been executed against the live Mission
`ms7g9h8hg3aqay0yaq4mf33dyn8ke2py` or the shared deployment `adept-goldfish-756`.** The driver is dry-run by
default; every test uses fakes or an in-memory model. Run it only after the to-do application has been
independently verified.

This extends, and does not replace, [recovery-runbook.md](recovery-runbook.md) (Workstream D, PR #254): the
mechanism map, pre-flight and the four single-signal scenarios stay there. This page adds the end-to-end
drill (interrupt through fresh verification), the exact records that prove each step, the execution-ID and
human-intervention capture, and the at-most-once tests.

## 1. Driver

```sh
# Dry run (default): prints the plan, the proof per step and the read-only capture commands. Sends and reads nothing.
node scripts/qualification/reliability-drill.mjs plan --deployment adept-goldfish-756 --scenario kill-worker-mid-attempt

# Execute (primary session only; refuses adept-goldfish-756 without --i-own-this-workload):
node scripts/qualification/reliability-drill.mjs run --deployment adept-goldfish-756 --scenario kill-worker-mid-attempt \
  --worker-pid <pid> --target-run <workflowRuns _id> --out-dir <evidence dir> --execute --i-own-this-workload

# Offline re-evaluation of a saved bundle, human-intervention ledger, summary
node scripts/qualification/reliability-drill.mjs evaluate --bundle <evidence dir>/bundle.json
node scripts/qualification/reliability-drill.mjs intervene --ledger <evidence dir>/interventions.jsonl --kind MANUAL_WORKER_RESTART --reason "..." --step recover
node scripts/qualification/reliability-drill.mjs summary --ledger <evidence dir>/interventions.jsonl
```

Scenarios (reusing `scripts/lib/recovery-scenario.mjs`): `stop-worker-mid-attempt` (SIGTERM),
`kill-worker-mid-attempt` (SIGKILL), `partition-worker-past-lease` (SIGSTOP, SIGCONT after lease plus two
heartbeats; the driver always thaws the worker on exit or interruption).

Safety properties (all pinned by `scripts/qualification/reliability-drill.test.mjs`):

- Refuses the three other hosted deployments always; refuses `adept-goldfish-756` without `--i-own-this-workload`.
- `--execute` requires the worker PID, the target Attempt `_id` and an output directory. It refuses a PID whose
  command line is not a recognised factory worker, and a target that is not the single RUNNING Attempt with an
  unexpired lease for that worker. All refusals happen before any signal.
- Convex is read only through `npx convex data <table>` and `npx convex logs --history --success --jsonl`. There is
  no `convex run`, no deploy and no dev command in the driver.
- Captured rows are an allow-listed projection (`CAPTURE_FIELDS`); manifests, workflow snapshots and environment
  values are never copied into the bundle.
- The capture itself produces `HttpApi` calls (about one per table per poll). Exclude the drill window from any
  resource measurement, or measure it as its own scenario.

## 2. Steps and the records that prove each one

`T0` is the wall-clock instant the first signal is sent (`bundle.injectedAt`). `target` is the interrupted
Attempt. The evaluator (`evaluateDrill`) turns a missing record into a failed check: an incomplete capture
cannot pass.

| Step | Pass condition | Proving records |
| --- | --- | --- |
| baseline | Target RUNNING with a lease whose `expiresAt > T0` | `workflowRuns[target]`: `status`, `lease.{leaseId, workerId, workerSessionId, workerGeneration, expiresAt}` |
| interrupt | No renewal after `T0 + one heartbeat` | `bundle.timeline` (signal, pid, instant); `workflowRuns[target].lease.heartbeatAt` |
| detect | Control plane acted only at or after the last `lease.expiresAt` (no premature steal) | `workflowRuns[target].completedAt >= lease.expiresAt`; the detection latency is reported |
| recover | FAILED, `runtimeDisposition: LOST`, lease cleared, exactly one `RUN_FAILED` | `runEvents` with `idempotencyKey = factory-worker-lost:<runId>:<leaseId>`, `errorCategory: FACTORY_WORKER_LOST`, `metadata.priorLeaseId` equal to the original lease |
| duplicate-protection | One distinct lease ever; nothing authored by a worker, and no renew or report accepted, after expiry | `runEvents` with `factory-lease:<runId>:<leaseId>:claimed` (count 1); `runEvents` and `runArtifacts` created after expiry; `serviceCommandReceipts` for `attempts.renew` and `attempts.report` after expiry must not be `SUCCEEDED` (denied, failed or absent); `replayDetectedAt` is reported |
| retry | A new Attempt, from the factory's retry path, with a new lease | `workflowRuns[retry].metadata.retryOfWorkflowRunId == target._id`, different `runId`, same `workOrderId`, created at or after `target.completedAt`; `workOrderEvents` `RUN_RETRIED` (its `actorType` says who initiated); the retry's own `factory-lease:...:claimed` key differs from the target's |
| artifact-preservation | Every pre-T0 artifact id and `contentHash` still present; workspace kept | `runArtifacts[target]` before and after; `RUN_FAILED.metadata.workspaceCleanup == PRESERVE_FOR_OPERATOR_INSPECTION` |
| fresh-verification | A VERIFICATION Attempt created after T0, COMPLETED, bound to the retry, on a new subject | `workflowRuns` with `attemptPurpose: VERIFICATION`, `verificationAttemptBinding.sourceAttemptId == retry._id`, `verificationSubjectDigest` different from the interrupted Attempt's subject, id absent from the before snapshot |
| interventions | Counter reported | Section 4 |

Host-level corroboration (read-only, outside the evaluator): `workspaceHostBindings[worker].workerRuntime`
shows a new `sessionId` and a higher `generation` after the worker restarts, and the old session's renew and
report are fenced (`worker-registration-stale`, see the existing hard-case tests).

## 3. Capturing execution IDs

The bundle's `executionIds` block and `logs` array give one trace from the user-visible records to Convex
executions:

| ID | Source |
| --- | --- |
| Attempt `_id`, `runId` | `workflowRuns` (target, retry, verification) |
| `leaseId`, `workerSessionId`, `workerGeneration` | `workflowRuns[target].lease` before T0 |
| Convex `executionId` and `requestId` | `npx convex logs --history 2000 --success --jsonl`, filtered to `serviceCommands:claim\|renew\|report\|complete\|deny` and `factory/attempts:claimInternal\|renewInternal\|reportInternal` within `[T0 - 60 s, observedAt]` (`pickExecutionLogs`) |
| Receipt `commandId` | `serviceCommandReceipts` (capability, status, reason) |

The log history is bounded; for a drill that outlives it, run `npx convex logs --history 5000 --success --jsonl`
into a file during the drill and pass it through `pickExecutionLogs`.

## 4. Human-intervention counter

Every human action during the drill is appended to the ledger (`intervene`). The counter is
`humanInterventions` in the evaluation; planned approval gates and supervisor restarts are reported separately
so a restart by launchd is not mistaken for an operator.

| Kind | Counts | Meaning |
| --- | --- | --- |
| `MANUAL_WORKER_RESTART`, `MANUAL_DISPATCH`, `MANUAL_RETRY`, `MANUAL_CANCEL`, `WORKSPACE_EDIT`, `CONFIG_CHANGE`, `DATA_FIX`, `ESCALATION_ANSWER` | yes | Any action that changes system state or content |
| `APPROVAL_GATE` | no (`requiredApprovals`) | A declared, planned approval |
| `SUPERVISOR_RESTART` | no (`supervisorRestarts`) | KeepAlive or another supervisor restarted the worker |
| `OBSERVATION` | no | Read-only inspection |

The counter cannot be understated by omission for the one action every drill needs: a `RUN_RETRIED` event whose
`actorType` is `HUMAN` is counted as a derived `MANUAL_RETRY` when the ledger has no matching entry
(`derivedFromRecords` in the output).

## 5. What the code guarantees, and what the tests prove

Duplicate-execution protection, from the code:

1. **One lease per Attempt.** `evaluateAttemptClaim` (`convex/lib/factoryAttempt.ts`) refuses a claim while a
   lease is unexpired (`attempt-already-leased`), except the exact same-worker, same-session, same-lease retry of
   a lost claim response while nothing has run under it (own-lease reclaim, D-5).
2. **No hand-over after expiry.** `factoryAttemptRequiresReplacementOnClaim` makes the next claim of an expired
   RUNNING lease close the Attempt as FAILED/LOST (`failLostAttempt`, `factory-worker-lost:<runId>:<leaseId>`
   idempotency key) and require a replacement Attempt. An expired lease ID is never re-granted
   (`expiredFactoryLeaseIdIsReplay`).
3. **Identity binding.** The Attempt is bound to one host binding; `claimInternal` rejects any other worker ID
   (`worker-identity-mismatch`), and capacity is counted per stable worker ID across sessions.
4. **Fencing.** Renew and report require the exact lease ID, owner, worker, session and generation, an unexpired
   lease, a RUNNING Attempt and a current registration (`renewAttemptLease`, `activeLeaseMatches`,
   `factoryLeaseRegistrationIsCurrent`).
5. **Idempotent records.** Claim events use `factory-lease:<runId>:<leaseId>:claimed`; terminal LOST uses
   `factory-worker-lost:...`; artifacts and results use `factory:<runId>:...` keys bound to one Attempt;
   `dispatchWorkOrder` replays an `idempotencyKey` to the existing run; command receipts are one per `commandId`.
6. **Serializable mutations.** Claim and renew are Convex mutations; concurrent claims over the same Attempt
   document conflict and retry (OCC), and the loser observes the winner's lease.

New tests (this branch), real handlers throughout:

- `convex/__tests__/attemptAtMostOnce.test.ts` runs the real `claimInternal` and `renewInternal` under an
  optimistic-concurrency model (`helpers/occStore.ts`) that **forces overlapping transactions**:
  five claimants with distinct lease IDs yield exactly one lease and one claim event; duplicate delivery of one
  claim converges on one identical lease; a second worker identity cannot claim; a holder's renewal beats a
  concurrent claimant; after expiry, racing claimants (including the original lease ID) get no execution, exactly
  one LOST transition and one `RUN_FAILED` event are written, the follow-up is scheduled once, and the former
  holder's renew and re-claim are refused. Removing the conflict detection from the model makes three of these
  tests fail, so they do depend on the isolation they claim.
- Limits, stated plainly: the OCC store is a model of Convex's documented serializability, not Convex's
  scheduler. Worker admission is stubbed as in `ownLeaseReclaim.test.ts` (capacity is raised to 8 so capacity
  cannot be what excludes the second claimant). Same-session duplicate polling is excluded server-side only by
  lease identity; the worker additionally refuses to start a run it already holds (`active` set in
  `factoryAttemptWorker.ts`).
- `scripts/qualification/reliability-drill.test.mjs` pins the evaluator (one passing recovery, 15 single-fault
  mutations that must fail, empty capture cannot pass), the refusals, and the driver with fake process, clock and
  Convex.

## 6. Findings that change how to run the drill

- **There is no automatic continuation of a LOST Attempt on a persistent worker.** `failLostAttempt` closes the
  Attempt and schedules `syncExecutionOutcome`; the retry-budget policy (`evaluateRemoteRetryPolicy`,
  `RETRYABLE_INFRA`) applies to the remote-sandbox backend. Recovery of a persistent-worker Attempt is a new
  `dispatchWorkOrder` with `retryOfWorkflowRunId` (the orchestration endpoint at
  `apps/orchestration-server/src/index.ts` accepts it). Expect the `retry` step to be human-initiated, and to
  count as one intervention, unless an automation is added. This is the gap to close before claiming zero-touch
  recovery.
- **Lease-loss detection is lazy.** The only code path that closes an expired RUNNING lease is the next
  `claimInternal` of that Attempt (`failLostAttempt`; `classifyFactoryAttemptReconciliation` has no caller in
  `convex/`). The restarted worker's poll includes RUNNING Attempts, so detection latency is
  `restart time + poll interval` after expiry, not just the lease. If the worker is never restarted, the Attempt
  stays RUNNING with an expired lease and nothing closes it. The driver reports the real latency
  (`detectionLatencyMs`); decide whether a Convex-side sweeper is wanted before treating detection as automatic.
- **Worker restart.** After SIGKILL or SIGTERM somebody must start the worker again. Record whether that was
  launchd (`SUPERVISOR_RESTART`) or an operator (`MANUAL_WORKER_RESTART`). Do not signal or restart the live
  LaunchAgent `com.missioncontrol.orchestration.qualification` outside the owning session.
- **PR #254 changed live worker behaviour after SIGTERM** (deploy-owner note): on shutdown the worker no longer
  reports CANCELED for the in-flight Attempt; it leaves the lease to expire (up to 120 s) and Mission Control then
  classifies it LOST. Any graceful restart of the live worker therefore costs the running Attempt and needs a
  replacement Attempt. This is intended, but it is a change in what a routine restart does.

## 7. Restart-recovery drill (issue #254): graceful restart must not lose the Attempt

Behavior since this change (see the PR for the coordinated-restart note): a worker that receives SIGTERM sends one
typed `GRACEFUL_SHUTDOWN` interruption while it still holds the lease. Control plane records the Attempt FAILED with
`runtimeDisposition: INTERRUPTED`, `metadata.interruption` (holder identity, exact last checkpoint, interrupted-portion
time and cost, workspace `PRESERVED_FOR_RECOVERY`), and queues a continuation decision. A crash is closed as `LOST` by the
event-driven lost-lease sweeper at `lease.expiresAt + 5 s` (no claim needed). The decision dispatches one replacement
Attempt (`actorType SYSTEM`, `restart-continuation:<attemptId>` event, no human approval) only inside the frozen Factory
budget; otherwise it records `HUMAN_INTERVENTION_REQUESTED` with the denial reason. The replacement's candidate still goes
through a fresh Verification Attempt; an interrupted Verification Attempt is re-bound to the same candidate SHA.

**Isolated workload only.** Run on a throwaway qualification repository and WorkOrder that nobody depends on, with its own
worker registration, never on the WO-002 verification Attempt or its worker. Pre-conditions: the Convex deployment carrying
this change (schema widened with `INTERRUPTED`), a worker started from this branch, a Factory version whose `budget` allows
at least two Attempts, and `--i-own-this-workload` given by the owner of that workload.

| # | Scenario | Command | Expected verdict |
| --- | --- | --- | --- |
| 1 | Graceful restart | `reliability-drill.mjs run --scenario stop-worker-mid-attempt ...` then start the worker again | Attempt `INTERRUPTED` within seconds of the signal, replacement Attempt by `SYSTEM`, `humanInterventions: 0` |
| 2 | Crash, worker returns | `--scenario kill-worker-mid-attempt`, restart worker after expiry | `LOST` closed by sweeper (completedAt - expiry about 5 s) before the restart, one replacement |
| 3 | Crash, worker never returns | `--scenario kill-worker-mid-attempt`, leave the worker stopped | `LOST` still recorded with no claim; replacement stays PENDING (nothing to run it) |
| 4 | Zombie | `--scenario partition-worker-past-lease` | Resumed worker fenced; no accepted renew or report after closure |
| 5 | Budget | Set the version budget `maxAttempts: 1` on the isolated workload first, then scenario 1 | Denied (`MAX_ATTEMPTS_EXHAUSTED`), `HUMAN_INTERVENTION_REQUESTED`, no second Attempt |
| 6 | Stale revision | Revise the WorkOrder between interruption and the decision (hold the worker down) | Denied (`WORK_ORDER_REVISION_CHANGED`), nothing dispatched |

Procedure per scenario: `plan` (dry run), `run ... --execute --i-own-this-workload`, then `evaluate --bundle`. Success is
`verdict: PASS` plus the ledger summary showing `humanInterventions: 0` for scenarios 1 to 3. Record the interruption record
(`workflowRuns[target].metadata.interruption`) and the `restart-continuation` event ids as the execution evidence.

