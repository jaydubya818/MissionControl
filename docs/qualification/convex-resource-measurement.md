# Convex resource measurement harness and browser subscription audit

Read-only throughout. The harness only runs `npx convex logs --history ... --success --jsonl` (or analyses a saved
JSONL file); it calls no Convex function, writes nothing to a deployment, and creates no load. The UI findings
below were measured from one read-only log read of `adept-goldfish-756` on 2026-12-07; no deployment or live
worker was touched.

Recorded baseline (idle, same method): **84 to 13.8 function calls/min, an 83.6% reduction**
(`RECORDED_BASELINE`; `node scripts/qualification/convex-resource-harness.mjs baseline`).

## 1. Harness

```sh
node scripts/qualification/convex-resource-harness.mjs scenarios
node scripts/qualification/convex-resource-harness.mjs sample --deployment <name> --scenario idle --phase before --set measurements.json --window-ms 600000 --note "worker idle, no browser"
node scripts/qualification/convex-resource-harness.mjs sample --deployment <name> --scenario idle --phase after  --set measurements.json
node scripts/qualification/convex-resource-harness.mjs sample --from-file saved.jsonl --scenario recovery --phase after --set measurements.json   # offline
node scripts/qualification/convex-resource-harness.mjs table --set measurements.json
```

What a sample is: every `Completion` log event in the trailing `--window-ms` of the log history, counted as a
function call (cached query results included; `executedPerMin` and `cachedShare` are reported alongside). Each
sample records calls/min and MB read/min, a breakdown by caller (`SyncWorker` = browser subscriptions, `HttpApi` =
workers and CLI, `Action`, `Cron`) and by scenario category (lease-renewal, verification, planning, recovery,
worker-registration, receipts, worker-execution, other), and the 15 busiest functions.

Scenarios (the operator arranges the condition; the harness does not create load): `idle`, `active-execution`,
`browser-subscriptions`, `multiple-workers`, `planning`, `verification`, `worker-restart`, `lease-renewal`,
`recovery`. Each declares callers that must be absent and categories that must be present. A sample that breaks
its scenario is stored with `valid: false` and its problems, and the table marks it INVALID: for example an idle
sample with any `SyncWorker` traffic is a browser measurement, not an idle one. The table prints before and
after calls/min, the change, MB read/min, warnings and the recorded baseline; `table` also prints per-function
deltas per scenario.

Method rules:

- `convex logs --history N` returns the newest N events and then keeps streaming; the harness stops it after 60 s
  and keeps the partial output. If N events came back and cover less than the window, the sample warns that older
  events were cut off (raise `--history`); if fewer than N came back, it warns that the log does not reach back
  that far. Rates always use the covered span.
- Keep the arrangement stable for the whole window (at least 10 minutes; under 2 minutes is flagged unreliable).
- The reliability drill's own capture (`npx convex data`) appears as `HttpApi` calls. Do not sample during it.
- Before and after must use the same deployment, scenario, window and worker count (`--note`).

Tests: `scripts/qualification/convex-resource-harness.test.mjs` (rate arithmetic, window and truncation handling,
contamination detection, scenario coverage, the 83.6% baseline, table rendering, and that the log reader only ever
invokes `convex logs --history`).

## 2. Browser subscription audit (apps/mission-control-ui)

Observed rate: 10 to 40 calls/min per tab. Reproduced from the deployment logs: a tab opened for 159 s produced 72
`SyncWorker` calls (27/min including the initial load, 25.6/min after the first 100 s). Convex subscriptions are
push-based, so a query costs a call on subscribe and on every re-execution caused by a write to anything it read;
the busy writers are worker heartbeats, run events and task updates. Per-function breakdown of that tab:

| Function (SyncWorker) | Calls | Executed | MB read | Mounted by | Status |
| --- | ---: | ---: | ---: | --- | --- |
| `runtimeCompatibility.get` | 16 | 1 | 0 | `RuntimeCompatibilityGate`, a one-shot `convex.query` on a **10 s timer**, hidden or not | **Fixed**: 60 s visible, paused hidden |
| `featureFlags.isEnabled` | 16 | 7 | 0 | `useFlag` in the shell (4 flags), re-run in bursts | Open (see 3) |
| `agents.listAll` | 7 | 5 | 0.01 | header metrics, re-runs on agent heartbeat writes | Open; small payload |
| `analytics.recentHarnessEvents` | 5 | 2 | 0.67 | `useHarnessAnimation` in `AppShellV2`, always mounted | **Fixed**: gated |
| `tasks.listAll` | 4 | 4 | 21.2 | header and nav counts | Already gated (#262); still the heaviest by bytes |
| `analytics.schematicOverview` | 3 | 3 | 6.1 | `useNavGroupsWithCounts`, always mounted (scans runs, activities, toolCalls, tasks, graph nodes) | **Fixed**: gated |
| `missions.get` | 1 | 1 | 3.7 | not found in this tree's `src` (only `missions.getScoped`); likely a different client or build | Open: identify the caller |
| `workOrders.revisionHistory`, `approvalQueue`, `approvals.listPending`, `companyContext.*` | 2 to 4 each | 1 to 3 | under 0.5 | view-level and session | Fine |

### Implemented (UI only, no backend change, no deploy)

1. **`RuntimeCompatibilityGate` poll** (`src/lib/runtimeCheckLoop.ts`): 10 s to 60 s while visible, no timer while
   the tab is hidden, an immediate check when it becomes visible, unchanged 1 s / 5 s retry while the backend is
   failing. Saves about 5 calls/min per visible tab and 6/min per hidden tab. Correctness: the query returns a
   constant that changes only when the backend is redeployed; a skew is still caught within 60 s on a visible tab
   and at once on return to a hidden one, before the operator can act. Tests: `src/lib/runtimeCheckLoop.test.ts`.
2. **`analytics.schematicOverview` in the nav counts and `analytics.recentHarnessEvents` in the harness status
   label** now use `useGatedQuery` (paused while the tab is hidden or idle for 5 minutes, last value kept on
   screen, resumed on the next input). Pages that render the overview themselves keep their own live
   subscription, and Convex shares identical subscriptions, so nothing visible on a page goes stale. The pending
   approvals badge stays live on purpose. Tests: `src/shellV2/shellSubscriptionGate.test.tsx` (hidden pauses,
   last counts stay, visible resumes, approvals never pause, no-workspace skip unchanged).

### Proposed, not implemented

- **Narrow `tasks.listAll` for the shell** (5.3 MB per execution; header and nav only need a count and the title
  of one task). A `tasks.countByProject` query and a `tasks.get` by ID would remove the largest single read.
  Needs a new Convex function, so it needs the deploy owner.
- **`agents.listAll` projection** (status, `lastHeartbeatAt`, count) for the header: smaller, but it still re-runs
  on every heartbeat; do not gate it on idle, because the "last seen" label must not go falsely offline on a
  visible wall display.
- **Batch the shell's four `featureFlags.isEnabled` subscriptions** into one query.
- **Identify the `missions.get` (3.7 MB) subscriber.** It is not in this tree.

## 3. Unexplained pattern to chase with the harness

`featureFlags.isEnabled`, `agents.listAll` and `analytics.recentHarnessEvents` re-ran together at roughly 60 s
intervals (log offsets 576, 641 and 701 s), partly as cached results, which fits a periodic re-subscription or
heartbeat-driven writes rather than data changes. Not diagnosed here. To settle it, sample `browser-subscriptions`
with the tab visible and again hidden: hidden should fall to zero for the gated functions.

## 4. Expected effect and how to confirm it

Per visible tab, steady state: about 6/min to about 1/min for the compatibility check, and the two gated
subscriptions stop re-executing while hidden or idle (about 6 MB per `schematicOverview` execution avoided).
These are predictions from the log shape, not measurements of the new build: take a `browser-subscriptions`
before and after sample with one visible tab, then one hidden tab, on the same deployment once the UI is built
and served.
