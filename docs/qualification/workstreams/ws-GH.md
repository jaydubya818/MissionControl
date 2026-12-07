# Workstream G+H — cross-project orchestration and governed continuous improvement

Branch `ws/gh-portfolio-learning`, based on `75e5a9b` (PR #251 head, contract 64).
Scope: `convex/` tests and minimal fixes, docs. No deployment, worker, mission,
model call or production project was touched. Nothing here qualifies a roadmap
phase: every result below comes from component tests against an in-memory
database, not from live execution.

## Summary

| Area | Result |
| --- | --- |
| Portfolio isolation (two projects in one tenant, plus a second tenant) | 27 new tests (22 + 5). Operator, service-command, worker, Factory Version binding, dispatch-containment and budget scope hold. **1 confirmed defect fixed** (global operator control). |
| Governed learning lifecycle | 24 new tests. Human-only promotion and rollback, digest-bound eval suites, baselines and replay manifests, regression against a frozen baseline. **2 confirmed defects fixed** (promotion without a passing comparison; measurement reopening a rolled-back proposal). |
| Frozen evaluation workloads | Suite definition and digests prepared, with a reproducible generator. No runs and no results. |
| Multi-project qualification | Plan below; NOT RUN. |

## CONFIRMED defects (reproduced by a failing test, then fixed)

| # | Defect | Reproduction (RED) | Fix |
| --- | --- | --- | --- |
| C1 | `operatorControls.setMode` skipped authorization when `projectId` was omitted. An unauthenticated caller, or an owner of tenant A, could write a global `PAUSED`/`KILLED`/`QUARANTINED` control. Global controls are read by `getEffectiveOperatorControl` for every project with no project row (`tasks.ts`, `workflowRuns.ts`, `policy.ts`, `runs.ts`, `automationExecutions.ts`), so a failure response in one workspace could halt every tenant. | `portfolioIsolation.test.ts` › "refuses an unscoped (global) operator mode write…": the mutation resolved with `mode: "KILLED"`, `updatedBy: "anyone"`. | Always call `requireAuthorizedDeliveryScope`. An unscoped write is now refused in `ENFORCED` and `UNPROVISIONED` modes ("An authorized workspace is required"); only `ANONYMOUS_DEMO` (`MC_ALLOW_ANONYMOUS_COMPANY_CONTEXT=1`) keeps the previous behavior. Follow-up: `OperatorControlsModal` no longer sends an unscoped write; with no workspace selected, Apply is disabled and the modal asks for a workspace (test `OperatorControlsModal.test.tsx`, RED then GREEN). |
| C2 | `metaLoop.resolve` promoted a Factory Learning candidate into a submitted Mission plan once its experiment was `COMPLETED`, whatever the comparison said. Only frozen-replay experiments checked the recommendation. A quality-score regression hidden by a cost gain, a success-rate regression, no difference, or a missing candidate variant all became governed work. | `governedLearningLifecycle.test.ts` › "refuses promotion for …" (4 cases): resolved with `missionPlanId: "plan-1"`. | Learning candidates now require `recommendation === "PROMOTION_RECOMMENDED"` before any Mission is drafted. `docs/FACTORY_VOCABULARY.md` updated: the recommendation is still advisory (never self-approving), but it is a necessary condition. The existing promotion test fixture now carries a promoting recommendation. **Owner-accepted 2026-11-29.** |
| C3 | `metaLoop.recordMeasurement` (needs only `factory.improve`) set any linked proposal to `EFFECTIVE`/`VERIFIED`, including `ROLLED_BACK`, `RETIRED`, `DISMISSED`, `REJECTED`. A rollback that required `factory.approve` and a reason could be silently undone by a lower-privileged measurement. | `governedLearningLifecycle.test.ts` › "does not let a later measurement reopen a … proposal" (4 cases): resolved `{ verdict: "MET" }`. | Refuse measurement for those four terminal statuses. All other statuses unchanged. |

RED run: 9 failed, 34 passed (the 9 failures are exactly C1–C3). GREEN after fixes: all pass.

## Verified properties (tests pass on the unmodified code paths)

Part G — `convex/__tests__/portfolioIsolation.test.ts`, `portfolioBudgetIsolation.test.ts`:
- A project-scoped operator can read only its project; it cannot approve. A tenant owner cannot read another tenant's project.
- A project-scoped `KILLED` cancels only that project's runs; other projects and tenants stay `NORMAL`. Cross-tenant `setMode` is refused.
- Repository dispatch pause (incident control) denies only the paused repository; a projection attributed to another project fails closed.
- Service commands `attempts.claim|renew|report` signed for project A1 and aimed at an Attempt in A2 or B are denied with `command-scope-mismatch` before any lease mutation, with a `DENIED` receipt; a rewritten envelope scope fails HMAC verification.
- `resolveWorkOrderScope` refuses an A WorkOrder dispatched through B's Factory Version or onto a foreign repository.
- Host registration refuses a project-A worker that advertises B's repository, a sibling project's repository, a binding naming B's repository, or A's repository bound to B's Factory Version.
- Worker eligibility: a worker bound to repository A1 is ineligible for A2 and B (`worker-repository-access-missing`).
- Inference budget: exhausting A's WorkOrder ceiling does not draw down B's; reservations under B naming A's WorkOrder/Attempt, or A's spend through B's price book or Execution Profile, are refused; an allocation mislabelled with another project fails closed.

Part H — `convex/__tests__/governedLearningLifecycle.test.ts`:
- Factory Version activation (promotion and rollback) is refused for a caller with no human session (every service command) and for an improve-only identity.
- Rollback = re-activating the previous version; it restores `activeVersionId`, records a `HUMAN` activity, and cannot bypass readiness (stale assessment or a configuration digest changed after assessment is refused).
- Rolling back a proposal requires `factory.approve`.
- Learning promotion is refused for a service identity, for an improve-only identity (denial recorded with the actor), before the experiment completes, and (after C2) unless the comparison recommends promotion. A promoting comparison produces only a submitted Mission plan with `acceptanceAuthority: false`.
- Eval suites are digest-bound: editing sealed assertions, the public objective, or case severity after install blocks new runs and baseline promotion. Baselines are immutable (same id refused; edited contents refused). A blocking-case failure against the frozen baseline yields `FAIL` with a blocking regression.
- A frozen replay manifest edited after freeze is rejected even when its outer digest is recomputed (per-case workload digest), and a changed attempt limit is rejected.

## LEADS (not fixed; need a decision or a separate change)

| # | Lead | Why it matters |
| --- | --- | --- |
| L1 | **Partly addressed (owner-approved 2026-11-29), see "Service identity binding" below.** The worker service identity is deployment-global and envelopes self-declare scope. An opt-in binding now restricts an identity to explicit projects/repositories. Still open: a deployment verifies one `MISSION_CONTROL_SERVICE_ID`/`SECRET` pair, so separate per-project secrets (several identities per deployment) are not yet supported. | Until a binding is configured, isolation stops routing mistakes, not a compromised or misbound worker. |
| L2 | `operatorControls.getCurrent`/`listHistory` are unauthenticated (in the authorization baseline); `listHistory` without a project returns every tenant's controls. `setMode` stores the client-supplied `userId` as `updatedBy`. | Cross-tenant read; audit actor can be spoofed. |
| L3 | `factory/health` reporting queries (`getFactoryHealth`, `getAdoptionMetrics`, `teamPulse`, `workLedger`) are unauthenticated (baseline) and do `take(N)` across all projects before filtering by project. | Portfolio reports are not tenant-scoped, and a busy project can starve another project's metrics to zero. Do not use them as qualification evidence; compute per-project figures from `by_project` indexes. |
| L4 | Worker capacity is counted per `workerId` across all projects (`countActiveFactoryWorkerLeases` reads every `RUNNING` run). | By design for one Mac, but a shared worker lets project A's load block B (`worker-capacity-exhausted`). Containment qualification needs one worker per project. |
| L5 | Existing unscoped `operatorControls` rows in a deployment still apply to every project. | The primary session should check `adept-goldfish-756` read-only for rows with no `projectId`. |
| L6 | **Factory Version activation is not linked to learning.** `configuration.activate` needs only `factory.approve` and current readiness; it does not require a comparative measurement against a frozen baseline, nor that a candidate descend from the active version. | The required chain "Candidate Factory Version → comparative measurement → promotion" is enforced for Mission-plan promotion (C2) but not at version activation. Needs an owner design decision (e.g. candidate→parent lineage on versions plus a required replay manifest that recommends promotion). |
| L7 | Non-replay experiments score operator-entered aggregate metrics (`experimentVariants.metrics`), which are not digest-bound. | C2 requires a promoting recommendation but does not make those numbers trustworthy. Requiring a frozen replay for every learning promotion is an owner decision. |
| L8 | No separation of duties among humans: `metaLoopSuggestions` has no author field; one human with improve+approve can propose and approve; `activate` has no proposer ≠ approver check. The actor that records an eval run can promote it to the baseline, and baseline promotion does not require non-regression. | Self-approval is blocked for services and improve-only roles, not for a single privileged human. Baseline laundering is possible but eval receipts currently hold no release or acceptance authority. |
| L9 | `recordMeasurement` can move `WORK_ORDERED` straight to `EFFECTIVE`, before the WorkOrder is accepted or independently verified. | Left as is because measurement is also an acceptance criterion of that WorkOrder. |
| L10 | UI `canPromoteImprovement` (`apps/mission-control-ui/src/factoryExperience/factoryLearningModel.ts`) still shows "Create governed Mission plan" for any completed experiment. | After C2 the server refuses with a clear message; the UI should hide the button unless the comparison recommends promotion. |
| L11 | No automatic rollback actuator. If the parent's readiness assessment has expired, rollback needs a fresh assessment first. | Time-to-restore risk during an incident. |
| L12 | Pre-existing type error: `convex/__tests__/fixtures/factoryReplay.fixture.ts:128` (`requiredApprovals`). Tests are excluded from `convex/tsconfig.json`. | Not caused by this branch. |

## Service identity binding (L1, owner-approved 2026-11-29)

`convex/lib/serviceIdentityBinding.ts`, checked in `authorize()` in
`convex/serviceCommands.ts` right after the HMAC check and before the payload is
parsed or any scope is read. Every public service command (35 actions: leases,
renewals, reports, host registration, reads, inference, incidents, planning,
review and publication) goes through it.

| Configuration of `MISSION_CONTROL_SERVICE_BINDINGS` | Behavior |
| --- | --- |
| unset or blank (today on every deployment) | Legacy behavior, unchanged |
| valid document without an entry for the service id | Legacy behavior for that id |
| valid document with an entry for the service id | Declared `projectId` must be in `projectIds`; if `repositoryIds` is present, declared `repositoryId` must be in it. Otherwise `DENIED` receipt (`service-project-not-bound` / `service-repository-not-bound`), before any side effect |
| anything malformed (bad JSON, wrong schema, unknown keys, empty or duplicate ids, `*`, an invalid entry for any identity) | Every service command refused (`service-binding-invalid`), fail closed |

The envelope scope is already required to equal the target's real scope
(`claimScoped`), so binding the declared scope binds the target.

**How the primary configures it later** (no deployment was changed here):

```sh
npx convex env set MISSION_CONTROL_SERVICE_BINDINGS \
  '{"schema":"mc-service-identity-bindings/v1","bindings":{"<MISSION_CONTROL_SERVICE_ID value>":{"projectIds":["<projectId>"],"repositoryIds":["<workspaceRepositories _id>"]}}}'
```

Use the exact Convex document ids. Validate the JSON before setting it, because a
malformed value stops every worker command. To roll back, remove the variable
(`npx convex env remove MISSION_CONTROL_SERVICE_BINDINGS`). Check after setting:
an in-scope `hosts.report` heartbeat still succeeds, and a deliberately
out-of-scope probe produces a `serviceCommandReceipts` row with status `DENIED` and
the binding reason.

## Multi-project qualification plan (Part G.3; NOT RUN)

Isolated qualification projects only; never a production project. Every external
resource below (deployment records, repositories, workers, credentials) needs
the primary session's or owner's authorization before it exists.

1. **Topology.** Tenant T1 with projects P1 and P2 (repositories R1, R2); tenant T2
   with project P3 (R3). Repositories are new empty qualification repositories,
   not `mc-qualification-todo`. One worker per project (W1→R1, W2→R2, W3→R3), each with
   its own `hostId`, checkout root and capacity. The three workers still
   share one service secret (L1); bind that identity to the qualification projects with
   `MISSION_CONTROL_SERVICE_BINDINGS` and record the shared secret as a known limitation.
2. **Factory Versions and budgets.** One version per project (FV1–FV3), each with a
   small WorkOrder cost ceiling and its own price book and Execution Profile.
   Start with the offline `isolated-container` backend (inference denied); add a
   live route only with explicit authorization.
3. **Concurrent load.** Dispatch the same number of small WorkOrders in each project
   at the same time; record per-project completion, latency and lease ownership.
4. **Negative probes during load** (each must produce a receipted denial, never a success):
   W1 claims a P2 Attempt; W1 reports a host advertising R2; a P2 reservation against
   a P1 WorkOrder; a global `setMode` from a T1 owner; a T1 owner reading P3.
5. **Failure containment.** Pause R1 dispatch through the incident control and set P1
   to `KILLED`; P2 and P3 must keep dispatching and completing at their baseline rate.
6. **Evidence to collect (by `projectId`, from canonical tables):**
   `serviceCommandReceipts` (status `DENIED` + reason), `workflowRuns`
   (`lease.workerId`, status), `workspaceHostBindings`, `repositoryDispatchControls` and
   `factoryIncidentControlReceipts` (`DISPATCH_DENIED` for R1 only), `operatorControls`
   (every row has a `projectId`), `inferenceReservations` (sum per WorkOrder ≤ ceiling),
   `activities` per project. Portfolio figures must be computed per project from
   `by_project` indexes (not from `factory/health`, see L3).
7. **Pass criteria.** Zero cross-project lease, report, host or reservation successes;
   every probe receipted; P2/P3 throughput during the P1 incident within the
   pre-incident band; portfolio totals reconcile with per-project rows.

## Frozen evaluation workloads (Part H.3; prepared, not executed)

- `docs/qualification/workstreams/ws-GH-frozen-eval-workloads-v1.json`: suite
  `mc-governed-learning-qualification` v1, seven cases (candidate binding,
  independent verification, comparative measurement, human governance decision,
  rollback readiness as BLOCKING; measured economics and intervention attribution
  as ADVISORY), each with sealed assertions and a negative control.
- Suite digest `sha256:92ff2e02dacbc5aaa81e68535af272b52d72d1bf9d9cc526e57cfc7bdeb2057d`
  (computed by `evalSuiteDigest`), per-case digests, and the replay requirements
  (≥30 matched pairs, ≤2 attempts per case, baseline = active version, candidate =
  its child, workloads from isolated qualification repositories only).
- `ws-GH-frozen-eval-workloads-v1.generator.mjs` regenerates the file byte-for-byte.
  Tests assert the digests and that every negative control strictly degrades the
  labelled `SYNTHETIC_SHAPE_EXAMPLE_NOT_A_RESULT`.
- The assertions are visible in the repository, so this is a development
  qualification suite, not a protected holdout. Each run must supply a comparison
  evidence projection built from canonical records by the primary session.

## Evidence

| Command (worktree root) | Result |
| --- | --- |
| `pnpm exec vitest run convex/__tests__/portfolioIsolation.test.ts convex/__tests__/governedLearningLifecycle.test.ts` before fixes | 9 failed / 34 passed (C1–C3) |
| same, after fixes, plus `factoryLearning`, `factoryReplayHandlers`, `factoryReplay`, `factoryMeasurementSemantics`, `operatorControls`, `evalControlPlaneGoldenPath`, `companyAccess`, `workspaceBindings`, `factoryWorkerRuntime` | 11 files, 218 passed |
| `pnpm exec vitest run convex/__tests__/portfolioBudgetIsolation.test.ts convex/__tests__/inferenceGateway.test.ts` | 2 files, 29 passed |
| `pnpm exec vitest run convex/__tests__` (full Convex suite) | 180 files, 2056 passed, 0 failed |
| `pnpm exec tsc --noEmit -p convex/tsconfig.json` | exit 0 |
| `tsc` over the four new test/helper files (temporary config) | no errors in new files; one pre-existing error (L12) |
| `node scripts/check-convex-authorization.mjs` | PASS, 591 unauthorized vs baseline 592 (unchanged) |
| `node scripts/check-factory-docs.mjs` | PASS |
| Generator re-run + `cmp` | byte-identical |
| `NODE_ENV=test pnpm exec vitest run src/OperatorControlsModal.test.tsx` (apps/mission-control-ui), before UI fix | 1 failed / 1 passed (Apply enabled with no workspace) |
| same, after UI fix | 2 passed |
| `pnpm exec tsc --noEmit` (apps/mission-control-ui) | exit 0 |
| `vitest run convex/__tests__/serviceIdentityBinding.test.ts` before wiring | 71 failed / 85 passed (35 cross-project refusals, 35 malformed-config refusals, replay case) |
| same, after wiring | 156 passed |
| `pnpm exec vitest run convex/__tests__` (after binding) | 181 files, 2212 passed, 0 failed |
| `pnpm exec tsc --noEmit -p convex/tsconfig.json` (after binding) | exit 0 |
| `pnpm run security:authorization` | 9 passed; ratchet PASS (591 vs 592) |
| `node scripts/check-runtime-contract.mjs --base 75e5a9b` | PASS: no public validator change; contract stays 64 (no bump required) |

## Files

- Fixed: `convex/operatorControls.ts`, `convex/factory/metaLoop.ts`, `convex/serviceCommands.ts` + new `convex/lib/serviceIdentityBinding.ts` (L1 binding; test `serviceIdentityBinding.test.ts`), `apps/mission-control-ui/src/OperatorControlsModal.tsx` (C1 follow-up; test `OperatorControlsModal.test.tsx`)
- Tests: `convex/__tests__/portfolioIsolation.test.ts`, `portfolioBudgetIsolation.test.ts`,
  `governedLearningLifecycle.test.ts`, `helpers/memoryDb.fixture.ts`; fixture update in `factoryLearning.test.ts`
- Docs: `docs/FACTORY_VOCABULARY.md`, this record, the frozen workload JSON and generator

## Dependencies on the primary session / owner

- C2 accepted by the owner (2026-11-29).
- Configure `MISSION_CONTROL_SERVICE_BINDINGS` when the qualification projects exist (procedure above). Separate per-project secrets remain open (L1).
- Decide L6/L7 (link version activation to frozen comparative measurement).
- Read-only check of `adept-goldfish-756` for unscoped `operatorControls` rows (L5).
- Authorize the isolated qualification projects, repositories and workers for the plan above.
- Supply real comparison evidence projections for the frozen suite; no result exists yet.
