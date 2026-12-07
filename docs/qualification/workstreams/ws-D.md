# Workstream D — Reliability and Recovery

Branch `ws/d-reliability-recovery` from base `75e5a9b` (PR #251 line, contract 64).
Scope: orchestration-server and convex recovery paths; TDD. Nothing was run
against a hosted deployment; no worker, Mission, dispatch or model call was
started. Preparation and component tests only: no roadmap phase is qualified
by this work.

## Commits

| SHA | Change |
| --- | --- |
| `60acd16` | fix(factory-worker): never report a local abort as operator cancellation (+2 failing-first tests) |
| `1bf628a` | test(convex): 19 recovery hard cases against real handlers |
| `bae4eea` | docs + guarded helper: `docs/qualification/recovery-runbook.md`, `scripts/recovery-scenario.mjs`, `scripts/lib/recovery-scenario.mjs` (+7 tests) |
| this commit | workstream record |

## CONFIRMED (reproduced by a test I ran)

**D-1. Worker shutdown reported an in-flight Attempt as operator-CANCELED.**
`FactoryAttemptWorker.stop()` (called on SIGTERM/SIGINT) aborts the controller
while the lease is still healthy; the adapter returns CANCELED and the worker
sent `terminal: { status: "CANCELED" }`. MC then recorded
`runtimeDisposition: CANCELLED` and synced the WorkOrder as "canceled, re-open
or replace", contradicting the documented disposition for a worker restart
(`LOST`, replacement Attempt; remote backends `RETRYABLE_INFRA`,
`docs/software-factory/worker-runtime-operations.md`).
Failing test first: `leaves an Attempt interrupted by worker shutdown to
lease-expiry LOST reconciliation, never CANCELED` → `expected [ 'CANCELED' ] to
deeply equal []`. Fix: on shutdown the worker sends any non-terminal evidence
from that packet, writes no terminal, and leaves the lease to expire.

**D-2. A rejected executor-evidence write was reported as CANCELED.**
Same root cause (`emit` aborts on a rejected event write). Failing test first:
`records rejected executor evidence as a FAILED Attempt` →
`expected [ 'CANCELED' ] to deeply equal [ 'FAILED' ]`. Fix: a non-COMPLETED
terminal after a local abort is reported FAILED. Safe because MC is the only
author of operator cancellation: it sets CANCELED and clears the lease first, so
the worker's next renewal fails (`leaseHealthy=false`) and it never reports.

Fix location: the `report` closure in `apps/orchestration-server/src/factoryAttemptWorker.ts`
(one rule covers the harness, remote-bundle, offline and catch-path terminals).

## Verified behaving correctly (no defect; now pinned by tests)

`convex/__tests__/recoveryHardCases.test.ts`, real handlers, in-memory DB:
replayed command id after success and after failure (one side effect, receipt
`attemptCount: 2`); expired envelope denied before scope resolution; forged
envelope reusing a completed id cannot rewrite its receipt; action lost after
commit stays single-effect; lease expired while worker running is not revived;
old holder fenced after reclaim (`lease-mismatch`) and after restart
(`worker-registration-stale`); cancellation stops renewal before terminal;
COMPLETED/FAILED/CANCELED never renewed or claimed; late terminal report after
expiry or after cancellation rejected with no writes; expired RUNNING lease
requires a replacement Attempt.

## Second pass (principal request): heartbeat and lost-claim leads

**D-3 CONFIRMED and FIXED — one failed heartbeat aborted the Attempt.** Any
renewal transport error set `leaseHealthy=false` and aborted at once, although
the 120 s lease leaves room for several 20 s retries. Failing first: `tolerates
one transient heartbeat transport failure inside the lease TTL and completes`
→ `expected 1 to be greater than or equal to 3` (aborted after the first
renewal).

**D-4 CONFIRMED and FIXED — a hung renewal never stopped execution.** The
interval skipped while a renewal was in flight, so a request that never
answered let execution run past lease expiry. Failing first: `stops before
lease expiry when a renewal call hangs without any response` → timed out (no
stop).

Fix (`execute()` in `factoryAttemptWorker.ts`): the worker records the local
send time of the request behind the last confirmed lease (claim, heartbeat or
`assertActive`). A transport error is retried on the next interval. A definite
MC answer (`renewed:false`, cancellation) still stops at once. Every interval,
even while a renewal is in flight, stops execution once
`unconfirmedLeaseDeadline = confirmedFrom + lease − 2 × heartbeat` passes.
Detection is therefore at most `lease − heartbeat` (100 s of 120 s) after the
last confirmation. Since MC's expiry is at least `sentAt + lease`, the worker
stops at least one heartbeat before the lease can expire. Terminal reports and
`assertActive` no longer wait on a renewal once the lease is lost.
`assertActive` (which guards push/publication) stays strict, with no tolerance.
Safety tests: rejection stops on the first renewal; continuous transport
failure and a hung renewal both stop before the (scaled) lease expiry with no
terminal, push or PR; a pure test bounds the production values strictly inside
the TTL.

**D-5 CONFIRMED, then FIXED (owner-approved 2026-11-29) — a lost claim
response turned the Attempt LOST.** Before the owner decision, two tests were
kept as `it.fails`:
- worker: after a lost claim response the retry used a new lease ID (`expected
  '<new uuid>' to be '<first uuid>'`);
- convex: `evaluateAttemptClaim` refused the same lease ID and worker session
  while the lease was active (`attempt-already-leased`).

Both are now passing tests.

Fix:
- **Worker:** on a claim transport error it keeps `{leaseId, first send time}`
  for that Attempt and retries with the same lease ID. The entry is cleared on
  any definite answer. The heartbeat TTL budget counts from the first send.
- **MC (`claimInternal`, `lib/factoryAttempt.ts`):** a reclaim is allowed only
  when all of the following hold:
  - the Attempt is RUNNING;
  - the original lease is unexpired;
  - lease ID, service owner, worker ID, worker session and generation all match;
  - `factoryLeaseHasExecutionEvidence` is false: no renewal, and no run event
    except MC's own claim event and no artifact since `claimedAt`.

  The reclaim returns the identical committed lease (not extended). It patches
  nothing, and the claim event and trace are idempotent, so replays are
  idempotent and never create a second lease. The worker's own lease is not
  counted twice against its capacity. Every other path is unchanged: expired →
  LOST; cancelled/terminal → not claimable; capability fence → throws first.
- **Refusal tests:** different worker, session, generation, lease ID or owner;
  no worker identity; legacy lease; execution evidence true or unknown;
  CANCELED/COMPLETED/FAILED/PENDING; expired lease (LOST + lease-id replay).
  Evidence detection covers renewal, a worker event, an artifact, a missing
  lease (fails closed), and ignores pre-claim dispatch events.
- **End to end (fourth pass):** `convex/__tests__/ownLeaseReclaim.test.ts`
  drives the real `claimInternal` handler on an in-memory database. Covered:
  - same-session reclaim after a lost response returns the identical lease with
    zero writes;
  - a replay returns the same lease, writes nothing, counts capacity as 0 both
    times, and leaves exactly one live lease and one claim event;
  - a different (restarted) session is refused;
  - a renewal, a worker event or an artifact causes a refusal;
  - a capability-fenced Attempt is refused (throws) before any decision;
  - an expired lease is not reclaimed and closes as FAILED/LOST.

  Only `factoryWorkerEligibility` is stubbed, keeping its capacity rule; its
  full matrix is in `factoryWorkerRuntime.test.ts`.
- **Defect found by those tests and fixed:** a reclaim re-upserted the
  "Executor selected" trace observation, rewriting its timestamps (2 failing
  tests: unexpected `traceObservations` patch). A resumed lease now skips that
  write.

Clock assumption: the margin holds while worker-to-Convex clock skew stays
under one heartbeat (20 s). Commands enforce 30 s skew; record skew at worker
start before live runs.

Commands (second pass): before the fix, the two confirming tests (tolerance and
hung renewal) failed as quoted above. In the same run the rejection and
continuous-failure tests also failed, but only because the first failure never
released its fixture gate; the rejection test passed when run alone, and the
fixture now always releases gates. After the fix, all 5 heartbeat/TTL tests pass (3 consecutive runs).
The two D-5 tests failed as quoted, then were marked `it.fails`. Third pass
(owner-approved D-5): 7 convex tests (reclaim, idempotent replay, 5 evidence)
and the worker test failed before the fix (`expected { ok: false … } to deeply
equal { ok: true, … }`; `factoryLeaseHasExecutionEvidence is not a function`;
worker lease ID mismatch) and pass after it. The refusal cases pass both
before and after, which pins the existing refusals. Full-suite results are in the Evidence table.

## LEADS (not reproduced end to end; not fixed)

1. Lost claim response: CONFIRMED and FIXED as D-5 above.
2. A receipt whose action was lost after the side effect stays `RECEIVED`
   forever; no reconciler, and the worker cannot read the outcome by command id
   (current behavior pinned in the test).
3. One failed heartbeat: now FIXED as D-3. Residual: a terminal report waits on
   an in-flight renewal while the lease is still healthy, and the Convex HTTP
   client has no request timeout, so a hung call can stall that worker slot
   (no writes happen, MC still fences).
4. `deny` writes a receipt before authentication: unauthenticated callers can
   add unbounded DENIED rows and pre-occupy a guessable command id
   (security/abuse lead for the security workstream).
5. Operator cancellation makes a Factory Attempt CANCELED immediately while the
   process may run until its next heartbeat (≤ 20 s); check that a replacement
   dispatched in that window cannot share the host worktree.
6. Legacy `durableCodexWorker.ts` also maps local aborts to CANCELED; legacy
   path, out of scope.
7. Concurrent duplicate delivery of one command relies on Convex OCC; the
   in-memory harness cannot model it.

## Evidence (commands run on the Mac worktree)

| Command | Result |
| --- | --- |
| `pnpm exec vitest run src/__tests__/factoryAttemptWorker.test.ts -t "worker shutdown\|rejected executor evidence"` (before fix) | 2 failed (assertions above) |
| same (after fix) | 2 passed |
| `apps/orchestration-server: pnpm exec vitest run` | 71 files: 68 passed, 3 skipped; 858 passed, 11 skipped, 0 failed |
| `apps/orchestration-server: pnpm exec tsc --noEmit` | exit 0 |
| `pnpm exec vitest run convex/__tests__` | 178 files, 2024 passed, 0 failed |
| `pnpm exec tsc --noEmit -p convex` | exit 0 |
| `pnpm exec vitest run scripts/lib/recovery-scenario.test.mjs` | 7 passed |
| `node scripts/check-factory-docs.mjs`, `node scripts/check-repository-secrets.mjs` | PASS |
| Second pass: `apps/orchestration-server: pnpm exec vitest run` | 863 passed, 1 expected fail (D-5), 11 skipped, 0 failed |
| Second pass: `apps/orchestration-server: pnpm exec tsc --noEmit` | exit 0 |
| Second pass: `vitest run convex/__tests__/recoveryHardCases.test.ts` | 19 passed, 1 expected fail (D-5) |
| Third pass (D-5 fix): `apps/orchestration-server: pnpm exec vitest run` | 864 passed, 11 skipped, 0 failed |
| Third pass: `apps/orchestration-server: pnpm exec tsc --noEmit` | exit 0 |
| Third pass: `pnpm exec vitest run convex/__tests__` | 178 files, 2045 passed, 0 failed (`recoveryHardCases`: 40) |
| Third pass: `pnpm exec tsc --noEmit -p convex`; `node scripts/check-convex-authorization.mjs` | exit 0; ratchet PASS |
| Fourth pass: `ownLeaseReclaim`, `recoveryHardCases` and the attempt/lease/claim files (`factoryAttempt`, `factoryCandidateBaseAuthority`, `factoryVerificationRetry`, `factoryWorkerRuntime`, `executionWorkerAuthority`, `localCandidateRecovery`) | 8 files, 133 passed |
| Fourth pass: `pnpm exec vitest run convex/__tests__`; `tsc --noEmit -p convex`; authorization ratchet | 179 files, 2053 passed; exit 0; PASS |

Environment note: the shared worktree install skipped devDependencies
(`NODE_ENV=production`); this worktree was reinstalled with
`NODE_ENV=development pnpm install --frozen-lockfile --prod=false`. Lockfile unchanged.

## Dependencies on the primary session / next actions

- Live recovery scenarios (runbook §3) and the clean repeat (§4) need the owned
  workload on `adept-goldfish-756`; run them only from the primary session,
  dry-run first, with `--i-own-this-workload`.
- Behavior change to know before a live run: after this fix a SIGTERM restart
  leaves the interrupted Attempt RUNNING until lease expiry (≤ 120 s) and holds
  the stable worker's capacity slot until then.
- Integration: touches only `factoryAttemptWorker.ts` (`report` closure) and its
  test file in shared code; no schema, contract or Convex function change, no
  runtime contract bump.
