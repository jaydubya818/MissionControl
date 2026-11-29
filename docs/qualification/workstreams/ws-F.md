# Workstream F — MyEve and Sofie integration

Branch `ws/f-myeve-integration`, draft PR against `claude/mc-multi-receiver-20261117` (PR #250 head).
No Phase is qualified by this work: everything below is source analysis and component tests.

## Base decision

The code to change (`sofieExecutionPermits*`, `lib/permitLifecycle.ts`, `lib/executionPermitAuthority.ts`)
exists only on the hosted line. Verified: `origin/fix/hosted-capability-policy-owner-scope` (`12e636d`) is an
ancestor of the pushed PR #250 head `756fb53` (one commit ahead). PR #251 (`75e5a9b`) has none of it.
This branch was therefore reset to `origin/claude/mc-multi-receiver-20261117` (`756fb53`) and the draft PR
targets that branch. The unpushed integration branch was read only, never used as a base.

References: MC `756fb53` (hosted line, PR #250 head); MyEve `b41fcf33`
(`origin/codex/hosted-factory-runtime-20261110`, the newest MyEve line that contains the installed MC client;
the local checkout's `codex/t3code` branch has none of it). MyEve was read through `git archive`; nothing in
`/Users/jaywest/Myeve` was modified. All MC line numbers below are on `756fb53`.

## Gap matrix

CONFIRMED = cited to file:line on the named commit (and reproduced by a test where noted). LEAD = not reproduced.

| Area | Finding | Evidence | Class |
| --- | --- | --- | --- |
| Mission submission | Sofie proposes (stable `intentKey`), owner authorizes, submit creates one unscoped DRAFT; retries return the same Mission. No execution authority. | MC `convex/sofieEnterprise.ts:103-110` (propose), `:117-128` (submit; Mission `idempotencyKey sofie-proposal:<id>`), `:42-63` (owner decide) | CONFIRMED (exists) |
| Mission submission | MyEve's MC project is fixed by environment; no project discovery. | MyEve `b41fcf33` `apps/eve/lib/missioncontrol/consumer.ts:30` | CONFIRMED |
| Identity / authorization | Per-connection HMAC envelope; owner decisions need the authenticated owner session; app gets `executionAuthority: NONE`. | MC `convex/lib/executionPermitAuthority.ts:32-42,83-92`; `convex/lib/installedSofieTransport.ts:6-18` | CONFIRMED (exists) |
| Identity / authorization | `enterprise.read`/`inspect` responses are unsigned; only `enterprise.result` is HMAC-signed. | MC `convex/sofieEnterprise.ts:70-76` | CONFIRMED (by design) |
| Progress sync | Poll-only. MyEve polls `enterprise.read` and per-permit `readControl`; MC push exists only for permit controls and is off unless `MC_SOFIE_CONTROL_DELIVERY_ENABLED=true`. | MC `convex/sofiePermitControlDelivery.ts:8`; MyEve `apps/eve/lib/missioncontrol/owner-reconciliation.ts:23-37` | CONFIRMED |
| Progress sync | No service-authenticated permit/WorkOrder status readback; `inspect` requires the owner session. | MC `convex/sofieExecutionPermitState.ts:72-81` | CONFIRMED — **fixed** (`readStatus`) |
| Reconciliation | Lost submission acks reconciled by `enterprise.inspect`, not by resending; controls by pull + acknowledge. | MC `convex/sofieEnterprise.ts:91-102`; `convex/sofieExecutionPermitState.ts:194-217` | CONFIRMED (exists) |
| Reconciliation | MyEve cannot see that its permit's Plan or WorkOrder revision is no longer current except via a failed admission. | MC `convex/lib/executionPermitAuthority.ts:53-61` (checked only at admission) | CONFIRMED — **fixed** (`planCurrent`, `revisionCurrent`) |
| Cancellation MC→MyEve | Owner revoke and Plan supersede/reject/replace issue a permit control (fence). | MC `convex/lib/permitLifecycle.ts:17-30`; `convex/missions.ts:1064,1144,1301`; `convex/sofieExecutionPermitState.ts:64-71` | CONFIRMED (exists) |
| Cancellation MC→MyEve | WorkOrder supersession and revision change do not revoke bound permits or issue a control. **Not an authority gap:** the service admission path denies SUPERSEDED/CANCELED WorkOrders and any applied revision change before writing a receipt (`convex/lib/executionPermitAuthority.ts:59,72`). Remaining gap is notification parity with Plan supersession (MyEve is not told; it can now detect it with `readStatus`). No Mission cancel mutation exists on this line. | MC `convex/workOrders.ts:5960-6052`; test `sofiePermitAdmissionAuthority.test.ts` (3 cases) | Authority: DISPROVED by test (downgraded). Notification: CONFIRMED, not fixed |
| Cancellation MyEve→MC | No endpoint: the connection-only capability allow-list was read/ack only. | MC `convex/lib/executionPermitAuthority.ts:95` | CONFIRMED (test RED) — **fixed** (`requestCancel`) |
| Approval communication | Prepared permit requests return `OWNER_APPROVAL_REQUIRED`; owner approves in MC UI or the hosted confirmation bridge; `needsYou` in `enterprise.read`. No push of pending approvals to MyEve. | MC `convex/sofieExecutionPermitState.ts:151-174`; `convex/sofieConfirmations.ts:18-29`; `convex/sofieEnterprise.ts:168` | CONFIRMED (exists); push: LEAD |
| Artifact / evidence | MC pulls MyEve's Result and verifies it against permit and pins; MyEve reads MC's scoped canonical Result. | MC `convex/sofieFactoryResults.ts:11-35`; `convex/sofieEnterprise.ts:89-90` | CONFIRMED (exists) |
| Artifact / evidence | No branch/worktree/commit readback in the status projection (handoff id/outcome only). | MC `convex/sofieEnterprise.ts:160-162` | CONFIRMED (read path); Result path: LEAD |
| Mission correlation | Durable: intent key → proposal → `missionId`; permit unique by `(connection, intentKey)` and by binding. | MC `convex/sofieEnterprise.ts:107,126`; `convex/sofieExecutionPermitState.ts:28-40` | CONFIRMED (exists) |
| Mission correlation | MyEve uses a fresh random `commandId` per call; MC keys admission receipts by `(connection, commandId)` with no per-permit uniqueness, so an admission retried under a new id yields another ADMISSION receipt. | MyEve `apps/eve/lib/missioncontrol/admit-execution.ts:34,36`, `consumer.ts:33,38`, `owner-reconciliation.ts:31`; MC `convex/sofieExecutionPermitState.ts:90,99-105` | Random ids: CONFIRMED. Second concurrently live ADMISSION receipt for one permit under a fresh id: CONFIRMED by test (characterization, not fixed). Actual double dispatch in MyEve: LEAD |
| Single agent per permit | Permit binds one WorkOrder and one Work tuple. | MC `convex/schema.ts:2065-2071` | CONFIRMED |
| Single scheduler | MyEve keeps its own Work claim/lease/heartbeat loop and `FactoryWorkDriver`. | MyEve `apps/eve/lib/engineering/worker.ts:51-53`, `factory-work-driver.ts:33` | Code CONFIRMED; boundary conflict: LEAD |
| Resume / handoff | No in-place resume or agent-to-agent handoff in the permit protocol. | absence in `convex/sofieExecutionPermitState.ts` | LEAD |
| MyEve integration tests | All 8 `apps/eve/lib/missioncontrol/*.integration.test.ts` files gate on `skipIf(!connection)` (Postgres). | MyEve `b41fcf33` | Gating CONFIRMED; skip counts: LEAD (not run) |

## Changes (commit `f1f5eef`)

| Change | Files |
| --- | --- |
| `sofieExecutionPermits:requestCancel` (capability `enterprise.requestPermitCancel`, payload `mc-permit-cancel-request/v1` `{connectionId, permitId, correlationId, reason}`, reason `OWNER_CANCELED_WORK` or `WORK_ABANDONED`). Revokes only the connection's own permit through the existing `revokePermit` (new admissions denied, approval revoked, fence control issued for MyEve to acknowledge). Mission, Plan, WorkOrder and accounting are untouched and reported `UNCHANGED`. Durable correlation: `enterprisePermitCancelRequests` keyed by `(connectionId, correlationId)` with a request digest; a retry under a new `commandId` replays, reuse for another request is denied. An existing Plan-supersession `disable_new` control is upgraded to `revoke`. Records `INSTALLED_PERMIT_CANCEL_REQUESTED` (with correlation and command ids) beside the existing `INSTALLED_PERMIT_REVOKE_REQUESTED`. | `convex/sofieExecutionPermits.ts`, `convex/sofieExecutionPermitState.ts`, `convex/schema.ts` |
| `sofieExecutionPermits:readStatus` (capability `enterprise.readPermitStatus`, payload `mc-permit-status-read/v1`). Read-only `mc-permit-status/v1`: permit status, Mission and WorkOrder state, `planCurrent` / `revisionCurrent`, ADMISSION receipt command ids (bounded 100), control with acknowledgment, `executionAuthority: NONE`. Unsigned and informational. | same |
| Both capabilities added to the connection-identity-only allow-list (`controlConnection`) so they work after permit expiry or Plan change; they read state or reduce authority only. | `convex/lib/executionPermitAuthority.ts` |
| Runtime contract 64 → 65 (two added public actions). README / OVERVIEW updated for the docs check. | `convex/lib/runtimeContract.ts`, `README.md`, `docs/OVERVIEW.md` |

Not changed: any gate, admission, approval or permit check; `inspect` only reuses the extracted status helper.

## Verification evidence (Mac worktree, `756fb53` + this branch)

| Command | Result |
| --- | --- |
| `pnpm exec vitest run convex/__tests__/sofiePermitCancelAndStatus.test.ts` before implementation | RED: 18 failed (`_handler` of `requestCancel`/`readStatus` undefined) |
| same, after | 18 passed |
| `pnpm exec vitest run` on the 15 Sofie/permit test files (`sofiePermitCancelAndStatus`, `executionPermitAuthority`, `installedControlDelivery`, `executionPermit`, `sofieFactoryResultState`, `sofieFactoryResults`, `sofieConfirmationBridge`, `sofieConfirmationWiring`, `sofieConnectionLifetime`, `sofieOwnerReviewList`, `sofieOwnerReviewConcurrency`, `sofieEnterpriseResultConcurrency`, `sofieOperatorSetup`, `installedFactoryResult`, `installedMaxDuration`) | 15 files, 152 passed, 0 failed |
| `pnpm exec tsc -p convex/tsconfig.json --noEmit` | exit 0 |
| `node scripts/check-runtime-contract.mjs --base origin/claude/mc-multi-receiver-20261117` | FAIL at v64 (2 added actions), PASS at v65 |
| `pnpm run security:authorization` | PASS, no new unauthorized public functions |
| `pnpm run docs:factory-check` | PASS |

### Second pass (tests only, no production code change)

`convex/__tests__/sofiePermitAdmissionAuthority.test.ts` drives `authorizeAdmission` with a real HMAC envelope:
- SUPERSEDED WorkOrder, CANCELED WorkOrder, applied revision change → `MISSIONCONTROL_PERMIT_DENIED`, no receipt
  written (3 tests). The supersession lead is downgraded from authority gap to notification parity.
- Same command id replays without a new receipt.
- Characterization: a fresh command id gets a second live receipt (open defect, documented in the test).
- Stubbed in these tests: connection/enrollment lookup and `requireCapabilityAdmission` (policy always admits), so
  whether the capability policy layer independently blocks the second admission is not exercised.

Re-run: 16 Sofie/permit test files, 158 passed, 0 failed; `tsc -p convex/tsconfig.json --noEmit` exit 0;
runtime contract guard PASS (v65, unchanged).

Tests use real HMAC envelope authentication and real `MC_SOFIE_INSTALLED_ORIGINS` / `MC_SOFIE_CONNECTION_SECRETS`
parsing against an in-memory database; no deployment, network or model was touched.

## MyEve change needed (later PR, not made here)

In `apps/eve/lib/missioncontrol/installed-client.ts` (`b41fcf33`):
1. Extend the `command` path union with `'requestCancel' | 'readStatus'` and allow both under `purpose === 'control'`.
2. `requestCancel(permitId, correlationId, reason)` → path `requestCancel`, capability `enterprise.requestPermitCancel`,
   payload `{schema:'mc-permit-cancel-request/v1', connectionId, permitId, correlationId, reason}`. Derive
   `correlationId` deterministically (e.g. `myeve-work:<workId>:g<generation>:cancel`) and persist it before sending, so
   an UNKNOWN outcome is retried with the same id. Call it when the owner cancels or abandons a Work whose origin is
   MC-bound, then continue the existing `readControl` / `acknowledgeControl` loop to report `FENCED` and cleanup.
3. `readStatus(permitId)` → path `readStatus`, capability `enterprise.readPermitStatus`. In
   `runOwnerFactoryReconciliation`, stop local scheduling of a Work when `status !== 'OWNER_APPROVED'`,
   `planCurrent === false` or `revisionCurrent === false`, and match retained admission receipts against
   `admissions.commandIds`. Treat the response as informational only.
4. Make the Postgres integration tests non-skippable in the consumer CI (required, not optional, service).

## Open items / leads (not fixed)

1. Notification parity only (authority already holds, see second pass): WorkOrder supersession / revision could
   issue a `disable_new` control like Plan supersession. Low priority now that `readStatus` exposes it.
2. CONFIRMED, not fixed: a fresh command id obtains a second concurrently live ADMISSION receipt for one permit.
   A per-permit live-receipt rule was tried and reverted: `scripts/qualification/installed-permit-convex.mjs:61-77`
   legitimately re-admits under a fresh id within the receipt lifetime after a policy epoch change. Fix design:
   MyEve persists and reuses its admission command id across retries (replay path), and MC denies a second live
   receipt unless the prior one was issued under a superseded policy epoch. Coordinated MC + MyEve change.
3. Event push for progress (today poll-only); pending-approval notification to MyEve.
4. Project discovery instead of `MYEVE_MISSIONCONTROL_PROJECT_ID`.
5. MyEve's own Work scheduler vs MC single-scheduler boundary: decide which side owns claim/lease for MC-bound Work.
6. Contract numbering: this branch is v65 on the hosted line; the primary session's integration branch is v73.
   Renumber to max+1 when integrating; do not ship v65 alongside #251's v64/#248's v72.

## End-to-end qualification plan: "submit a fresh software delivery request through Sofie"

Not run. To be executed by the primary session only after Phases 1–3 pass on the chosen canonical MC line.

### Preconditions

1. One canonical MC line containing the hosted Sofie server, #248's MyEve integration and #251's delivery hardening
   (the integration branch), deployed to a dedicated non-production deployment with one runtime contract. MyEve's
   consumer CI re-pinned to that exact MC SHA.
2. MyEve built from a line with the installed client plus the change above, connected as `APPROVED_NONPRODUCTION`
   to that deployment (`MC_SOFIE_INSTALLED_ORIGINS`, per-connection secret, owner enrollment). No tester installs.
3. MC project with `metadata.sofieMode = INSTALLED_NONPRODUCTION`, `productionAuthority = false`; an admitted MC worker
   (Phase 2) with the pinned Codex runtime; an isolated target repository; owner signed in.
4. A fresh `intentKey` never used on this connection; empty `enterprisePermitCancelRequests` for it.
5. Journal: every external action (owner clicks, operator commands) recorded in the intervention ledger.

### Steps and exact evidence

| # | Step (actor) | Evidence that must be retained |
| --- | --- | --- |
| 1 | Owner asks Sofie for the delivery; Sofie calls `enterprise.inspect` then `enterprise.propose` | MyEve Action Gateway record; MC `enterpriseMissionProposals` row (`intentKey`, `digest`); `serviceCommandReceipts` row |
| 2 | Owner authorizes the draft in MC (`sofieEnterprise:decide AUTHORIZE_DRAFT`) | proposal `authorizedAt`/`authorizedDigest`; owner Clerk subject = enrollment subject |
| 3 | Sofie `enterprise.submit`; then retry the same submit (simulated lost ack) | exactly one Mission (`idempotencyKey sofie-proposal:<id>`), `created:true` then `created:false`; Mission DRAFT, budget 0 |
| 4 | MC plans: planning run, Plan, owner Plan approval, WorkOrders released | `missionPlans` row approved by the owner (`decidedActorSource AUTHENTICATED`); `releasedWorkOrderIds`; Sofie `enterprise.read` shows the same Plan digest |
| 5 | MC assigns and executes: Attempts on the admitted worker, independent verification | `workflowRuns`/Attempts with worker identity; verification runs and receipts; WorkOrder states from MC only |
| 6 | Progress: Sofie polls `enterprise.read` and (if MyEve Work exists) `readStatus` | read responses whose Plan digest and WorkOrder states equal MC records at the same time; `executionAuthority: NONE` everywhere |
| 7 | Cancellation, both directions, on a second disposable WorkOrder/permit: (a) owner revoke in MC; (b) MyEve `requestCancel`, retried with a new commandId | (a) control `revoke`, MyEve ack `FENCED`; (b) one `enterprisePermitCancelRequests` row, `replay:true` on retry, control sequence unchanged, MC `INSTALLED_PERMIT_CANCEL_REQUESTED` event, WorkOrder/Mission states unchanged by the request |
| 8 | Completion: Mission acceptance by the owner; Sofie `enterprise.result` with the approved Plan digest | signed Result envelope; MC Mission acceptance; handoffs; accounting settlement |
| 9 | Artifact retrieval | candidate commit/branch in the isolated repo matching the verified candidate; evidence bundle digests |

### Records that prove MC kept authority

- Every Plan, WorkOrder, assignment, Attempt, verification and acceptance row is created by MC functions with MC
  actors (owner session, MC worker service identity); none carries `actorSource OWNER_AUTHORIZED_APPLICATION` except
  the Mission DRAFT creation itself.
- No MyEve request changes Mission/Plan/WorkOrder state: compare `missionEvents` / `workOrderEvents` actors with the
  MyEve request log; cancel responses report `mission/workOrder/accounting: UNCHANGED`.
- MyEve's own scheduler did not dispatch MC-planned work: no MyEve Work claim for a WorkOrder that MC executed, or,
  where MyEve executes under a permit, one owner-approved permit and one ADMISSION receipt per Work generation.
- Accounting: reservations and settlements only from MC; proposal budget stays 0.

### Failure handling

Any step that needs a human beyond the listed owner decisions, any MyEve-originated state change in MC, or any
mismatch between Sofie's read and MC records fails the run; record failure → root cause → correction as in the
continuation record. A deterministic or fixture run does not qualify this journey.

## Dependencies on the primary session

- Decide the canonical MC line and renumber the contract when this branch is integrated.
- Running steps 1–9 needs the deployment, owner session and worker the primary session owns.
