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

## LEADS (not reproduced end to end; not fixed)

1. Lost claim response burns an Attempt: if `attempts.claim` commits but the
   response is lost, the worker forgets the lease ID; after expiry the claim
   path marks the Attempt LOST although no executor started.
   `classifyFactoryAttemptReconciliation` has a `NOT_STARTED → RETRYABLE` case
   that `claimInternal` does not use.
2. A receipt whose action was lost after the side effect stays `RECEIVED`
   forever; no reconciler, and the worker cannot read the outcome by command id
   (current behavior pinned in the test).
3. One failed heartbeat (any transient error) aborts the Attempt immediately,
   although the 120 s lease allows several 20 s retries.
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
