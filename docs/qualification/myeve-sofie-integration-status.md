# MyEve/Sofie <-> Mission Control integration: verified status and gap list

Audit of `integration/qualification-20261207` at `015fe1d`. Read-only: no Mission, WorkOrder, deployment or MyEve change was made.
All MC line numbers are on `015fe1d`. MyEve line numbers are on `origin/claude/sofie-integration-20261205` (`9fd0a6fe`, repo
`jaydubya818/MyEveBot`), read with `git show`; nothing in `~/Myeve` or `~/.myeve-private-beta` was modified.

Evidence classes: **VERIFIED** = read in source at the cited line; **CI** = exercised by the `sofie-integration` suite of
`.github/workflows/enterprise-golden-journey.yml:33`; **UNIT** = vitest/node test only (runs in the `contracts` suite through the
whole `convex/__tests__` directory, `scripts/enterprise-golden-journey/run.mjs:100`, with stubbed or in-memory data);
**INFERRED** = follows from code but was not executed.

## Bottom line

The enterprise intake half (propose, owner-authorize, submit, read the Plan, signed Result) exists and its intake and denial
paths run against a real Convex database in CI. The execution half does not: the CI suite stops at Mission `PLANNING` with zero
WorkOrders and zero Attempts (`scripts/enterprise-readiness/qualify.mts:143-151`: `runs=[]`, `workOrders=[]`,
`executionAttempts=0`), the suite reports `liveSofieIntegration = 'NOT_RUN'` (`scripts/enterprise-golden-journey/run.mjs:129`),
and the dev deployment `adept-goldfish-756` has the Sofie functions deployed but **zero rows** in `enterpriseAppConnections`,
`enterpriseMissionProposals`, `enterpriseExecutionPermits`, `enterprisePermitAdmissionReceipts` and `enterprisePermitCancelRequests`
(read-only `npx convex data` and `function-spec`, 2026-12-08). No Sofie request has ever reached that deployment.

## Capability matrix

| # | Capability | Verdict | Exercised by CI `sofie-integration`? |
| --- | --- | --- | --- |
| 1 | Submit authorized objectives | IMPLEMENTED+TESTED | Yes (intake, authorization, concurrency, denial) |
| 2 | Receive canonical Mission identifiers | IMPLEMENTED+TESTED | Yes (Mission id, proposal id, Plan digest) |
| 3 | Monitor WorkOrders and Attempts | WorkOrders: IMPLEMENTED-UNTESTED. Attempts: **MISSING** | Only the empty case (0 WorkOrders, Plan DRAFT) |
| 4 | Communicate required decisions | IMPLEMENTED-UNTESTED (free-text only for Mission-level decisions) | No (UNIT: confirmation bridge) |
| 5 | Retrieve artifacts and independent verification evidence | IMPLEMENTED-UNTESTED, narrow scope; artifact bytes **MISSING** | No (denial paths only; positive path UNIT) |
| 6 | Reconcile after disconnection | Submission: IMPLEMENTED+TESTED. Permit/control: IMPLEMENTED-UNTESTED | Submission yes; permit path no |
| 7 | Report verified delivery outcomes | IMPLEMENTED-UNTESTED, narrow scope | No (UNIT only) |
| - | MC retains execution authority | VERIFIED for the enterprise path; open conflict on the permit path | Yes for the enterprise path |

### 1. Submit authorized objectives: IMPLEMENTED+TESTED
- Propose with a stable `intentKey`, `budgetMicrousd` forced to 0: `convex/sofieEnterprise.ts:104-111`; validator `packages/shared/src/sofieEnterprise.ts:51-58`.
- Owner authorizes (authenticated Clerk session, exact digest): `convex/sofieEnterprise.ts:43-64`; MC UI `apps/mission-control-ui/src/eos/views/SofieOwnerReview.tsx:35-40`. The application cannot call it.
- Submit creates one DRAFT Mission, `idempotencyKey sofie-proposal:<id>`: `convex/sofieEnterprise.ts:118-129`.
- Per-connection HMAC envelope: `convex/lib/sofieEnterpriseAuthority.ts:45-56`.
- CI: signature/expiry/project/owner-spoofing/non-zero-budget denials (`qualify.mts:46-55`), 5-way concurrent propose dedup (`:57-59`), unapproved submit denied (`:70`), 6-way concurrent submit yields one Mission (`:78-82`).
- MyEve caller: `apps/eve/lib/missioncontrol/consumer.ts:65-71`, tool `apps/eve/agent/tools/mission_control.ts:12`.
- Limits: a proposal carries title, objective, workstreams, milestones, stop condition only; no repository, budget or priority. The Mission is created unscoped with no execution authority (`sofieEnterprise.ts:121-123`). MyEve's project is fixed by `MYEVE_MISSIONCONTROL_PROJECT_ID` (`consumer.ts:30`).

### 2. Receive canonical Mission identifiers: IMPLEMENTED+TESTED
- `submit` returns `missionId` and `created` (`sofieEnterprise.ts:128-129`); `inspect` by `intentKey` or `proposalId` returns `missionId` (`:92-103`); `read` returns Plan id, revision, digest and WorkOrder ids (`:157,165-167`).
- CI: lost-ack retry returns the same `missionId` with `created:false` (`qualify.mts:89`); changed Mission identity denied (`:90`); stale Plan digest denied with `ENTERPRISE_PLAN_STALE` (`:98`).
- MyEve verifies the response digest and identity binding: `consumer.ts:46-49`.

### 3. Monitor WorkOrders and Attempts
- WorkOrders: `projectMission` returns id, title, state, revision, plan id, blocking issue and quality-gate eligibility for up to 100 rows: `sofieEnterprise.ts:145-160`. IMPLEMENTED-UNTESTED: CI only asserts `workOrders.length === 0` at DRAFT (`qualify.mts:88`). `scripts/enterprise-golden-journey/sofie-contract.test.mjs:20-35` drives a hand-written fixture class (`sofie-contract.mjs:14-19`), not the real projection.
- Attempts: **MISSING** from `enterprise.read`. `projectMission` never queries `workflowRuns` (`sofieEnterprise.ts:145-175`). Attempt ids appear only after completion, inside `enterprise.result` (`convex/lib/sofieEnterpriseResult.ts:119-120`). The permit-path `readStatus` returns WorkOrder state and admission command ids, not Attempts (`convex/sofieExecutionPermitState.ts:266-281`).
- Responses to `read` and `inspect` are unsigned (only `enterprise.result` is signed, `sofieEnterprise.ts:71-77`); MyEve checks digest and a 60 s freshness window (`consumer.ts:48-49`).
- Poll only; there is no change feed or cursor.

### 4. Communicate required decisions: IMPLEMENTED-UNTESTED
- Mission-level: `needsYou` free text (`sofieEnterprise.ts:169-171`, draft text at `:111`) and `blockers` (`:168`). No decision id, type, expiry or response channel; Plan approval and acceptance happen in the MC UI.
- Permit-level: `preparePermit` returns `OWNER_APPROVAL_REQUIRED` with a request id (`convex/sofieExecutionPermitState.ts:154-173`); owner lists and approves in MC (`:174-196`).
- Owner decisions made in MyEve are applied through the signed confirmation bridge (`convex/sofieConfirmations.ts:18-29`; it calls `decide` with `AUTHORIZE_DRAFT` at `convex/lib/sofieConfirmationBridge.ts:74`).
- Tests: UNIT only (`sofieConfirmationBridge.test.ts` 16 tests, `sofieConfirmationWiring.test.ts` 2, `SofieOwnerReview.test.tsx` mocked). No push of pending decisions to Sofie.

### 5. Retrieve artifacts and independent verification evidence: IMPLEMENTED-UNTESTED, narrow
- `enterprise.result` returns, per WorkOrder, candidate commit, source and verifier Attempt ids, verification receipt id, evidence ids, evidence-set digest, artifact ids, settlement and proof digests: `convex/lib/sofieEnterpriseResult.ts:24-161` (item at `:119-130`). It enforces verifier != producer (`:69,111-112`) and Plan/contract currency (`:54-55`).
- Returned artifacts are **ids and digests, not content**; there is no endpoint that lets Sofie fetch artifact bytes or a diff. `enterprise.read` always reports `resultProof NOT_AVAILABLE` (`sofieEnterprise.ts:172`).
- Scope is `ISOLATED_DETERMINISTIC` (`sofieEnterpriseResult.ts:153`); only providers `isolated-container` and `local-docker` with `DETERMINISTIC_ENGINEERING_ZERO_CHARGE` settlement can produce a result (`:76,113-116`).
- Tests: `sofieEnterpriseResultProjection.test.ts` (2), `sofieEnterpriseResultConcurrency.test.ts` (4), UNIT. CI covers only denials: forged result, unbound connection, draft Mission cannot create a Result scope (`qualify.mts:48,84-85`). `run.mjs:128` states completed-Result execution is "separately qualified".

### 6. Reconcile after disconnection
- Submission path, IMPLEMENTED+TESTED: `inspect` by `intentKey` (`sofieEnterprise.ts:92-103`), idempotent propose (`:108-110`) and submit (`:120-129`), command-id replay with payload-digest check (`:86-88`, `:137-139`). CI: restart then retry (`qualify.mts:89`), command-id/payload collision denied (`:92-93`).
- Reads return the full current projection, so reconciliation is a re-read.
- Permit path, IMPLEMENTED-UNTESTED end to end: `readControl` / `acknowledgeControl` (`sofieExecutionPermitState.ts:197-235`), `readStatus` with `planCurrent`/`revisionCurrent` (`:266-281`), `requestCancel` (`:236-265`). Component tests only (`sofiePermitCancelAndStatus.test.ts`, 7).
- MC-to-MyEve push is off unless `MC_SOFIE_CONTROL_DELIVERY_ENABLED=true` (`convex/sofiePermitControlDelivery.ts:9`).
- MyEve side: `sendEnterpriseCommand` never retries ("uncertain writes remain in the Action Gateway recovery path", `consumer.ts:78`); a fresh random `commandId` per call (`consumer.ts:33`); the installed client allows only `readControl`/`acknowledgeControl` under `purpose==='control'` (`installed-client.ts:31-32`) and has no `requestCancel` or `readStatus` (`git grep` returns nothing); `owner-reconciliation.ts:23-37` polls `readControl` only.
- Known defect, characterized not fixed: a fresh command id obtains a second live ADMISSION receipt for one permit (`convex/__tests__/sofiePermitAdmissionAuthority.test.ts`; ws-F item 2).

### 7. Report verified delivery outcomes: IMPLEMENTED-UNTESTED, narrow
- MC to Sofie: `enterprise.result` is HMAC-signed with the connection secret and bound to request `commandId`, `requestDigest` and the exact Plan digest: `sofieEnterprise.ts:66-78`; status `AVAILABLE`/`NOT_AVAILABLE`, `enterpriseQualityGate`, `ownerAcceptance`: `sofieEnterpriseResult.ts:153-160`. MyEve verifies and phrases it from evidence only: `consumer.ts:50-61,95-99`.
- MyEve to MC (permit path): MC pulls the signed Result from MyEve with an owner session (`convex/sofieFactoryResults.ts:11-35`). Sofie cannot push an outcome.
- Tests: UNIT; no CI exercise of an `AVAILABLE` Result; zero rows live.

### Mission Control retains execution authority
- Every enterprise response carries `executionAuthority: 'NONE'` (`sofieEnterprise.ts:62,103,111,128-129,173`); the application's only writes are receipts, proposals and one zero-budget DRAFT (`sofieEnterprise.ts:137-139`; `scripts/enterprise-golden-journey/boundary.test.mjs` allowlist). CI asserts no reservations, WorkOrders or runs exist afterwards (`qualify.mts:144-151`).
- Conflict on the permit path: MyEve keeps its own Work claim, lease and `FactoryWorkDriver` (ws-F open item 5). Which side schedules MC-bound Work is undecided.

## What an "integrated live workload after standalone cloud qualification" needs

The step-by-step plan and evidence table already exist in `docs/qualification/workstreams/ws-F.md` ("End-to-end qualification
plan"); this section lists what is still missing for it to be runnable.

1. **A Sofie-visible outcome path for a real worker.** INFERRED from code: on a project with `enterpriseAccountingMode =
   ISOLATED_DETERMINISTIC`, paid authority is fenced (`convex/lib/enterpriseAttemptAccounting.ts:126-129`,
   `ENTERPRISE_PAID_AUTHORITY_NOT_QUALIFIED`); on any other project no enterprise reservation exists
   (`enterpriseAttemptAccounting.ts:121`), so `enterprise.result` reports `SETTLEMENT_REQUIRED`
   (`sofieEnterpriseResult.ts:73-75`) and never `AVAILABLE`. Either extend the projection to the cloud-worker settlement basis, or
   define a second, explicitly non-enterprise result schema. Needs a design decision; not run.
2. **Attempt visibility** in `enterprise.read` (gap 3 below), so Sofie can show progress between "Plan approved" and "Result".
3. **MyEve wiring** (ws-F "MyEve change needed", not made): `requestCancel`/`readStatus` in `installed-client.ts`, deterministic
   cancel correlation ids, persisted admission command id. MC-side typed client is open in PR #275
   (`packages/shared/src/sofieEnterpriseClient.ts`); it is not in this base.
4. **Deployment**: Sofie env on the target deployment (`MC_SOFIE_INSTALLED_ORIGINS`, per-connection secret, `MC_SOFIE_APPLICATION_KEY_ID`),
   a project with `metadata.sofieMode = INSTALLED_NONPRODUCTION` and `productionAuthority = false`
   (`convex/lib/sofieEnterpriseAuthority.ts:11-15`), an enrolled owner, one `enterpriseAppConnections` row. None exists on
   `adept-goldfish-756` today. Convex Database I/O on that deployment is already at 18.15 of 18.25 GB (issue #262), so a live run
   cannot start before that is resolved.
5. **Worker admission**: the standalone cloud worker qualification (PR #279, #275) must pass first; the Mission's WorkOrders run
   on it through the normal MC path, with no MyEve scheduling.
6. **Pinned MyEve candidate**: the composed runner locks a historical MyEve baseline and records the current MyEve head as `NOT_RUN`
   (`docs/enterprise-golden-journey/COMPOSED_QUALIFICATION.md`). A run needs the MyEve head SHA and the MC SHA recorded as one pair.
7. **Journal**: record every owner click and operator command in the intervention ledger; any step needing a human beyond the
   owner decisions fails the run (ws-F failure handling).
8. **Positive-path CI**: the `sofie-integration` suite must grow a case that drives one Mission through Plan approval, a WorkOrder,
   an Attempt and an independent verification to an `AVAILABLE` `enterprise.result`; today only denials of that path run in CI.

## Gap list (ranked)

| # | Gap | Capability | Class | Evidence |
| --- | --- | --- | --- | --- |
| G1 | No Sofie-visible verified outcome for a real worker: `enterprise.result` supports only isolated deterministic settlement and two providers; paid authority on enterprise-accounting projects is fenced | 5, 7 | INFERRED, blocks the live workload | `sofieEnterpriseResult.ts:73-76,113-116`; `enterpriseAttemptAccounting.ts:121,126-129` |
| G2 | Positive path never run: CI stops at Mission `PLANNING`, 0 WorkOrders, 0 Attempts; `liveSofieIntegration NOT_RUN`; zero Sofie rows on the dev deployment | 3, 5, 7 | VERIFIED | `qualify.mts:143-151`; `run.mjs:129`; Convex read-only queries |
| G3 | `enterprise.read` exposes no Attempts (no `workflowRuns` read) | 3 | VERIFIED | `sofieEnterprise.ts:145-175` |
| G4 | Artifacts are returned as ids and digests; no retrieval of content or diff | 5 | VERIFIED | `sofieEnterpriseResult.ts:130`; `sofieEnterprise.ts:172` |
| G5 | Decisions are free text (`needsYou`); no structured decision object, id, expiry or push | 4 | VERIFIED | `sofieEnterprise.ts:169-171` |
| G6 | MyEve has no `requestCancel`/`readStatus` client; reconciliation polls `readControl` only; no automatic retry; random command id per call | 6 | VERIFIED | MyEve `installed-client.ts:31-32`, `owner-reconciliation.ts:31`, `consumer.ts:33,78` |
| G7 | Second live ADMISSION receipt under a fresh command id (open defect; fix needs MC and MyEve together) | 6 | VERIFIED by characterization test | `sofiePermitAdmissionAuthority.test.ts`; ws-F open item 2 |
| G8 | Who schedules MC-bound Work (MyEve driver vs MC) is undecided; conflicts with "MC retains engineering authority" on the permit path | all | VERIFIED code, decision open | ws-F open item 5; MyEve `engineering/worker.ts:51-53` per ws-F |
| G9 | `read`/`inspect`/permit status responses are unsigned; MC push of permit controls is off by default | 3, 6 | VERIFIED (by design) | `sofieEnterprise.ts:71-77`; `sofiePermitControlDelivery.ts:9` |
| G10 | No project discovery (project fixed by env var); proposal carries no repository or budget, so repository scoping is a separate owner decision | 1 | VERIFIED | `consumer.ts:30`; `sofieEnterprise.ts:121-123`; `sofieConfirmationBridge.ts:115` |
| G11 | WorkOrder supersession or revision change does not notify MyEve (authority already holds; admission denies) | 6 | VERIFIED, low | ws-F row "Cancellation MC to MyEve" |
| G12 | MyEve consumer integration tests gate on a Postgres connection and skip without one | all | Per ws-F, not re-verified here | ws-F last matrix row |

## Related PRs and issues (state on 2026-12-08)

| Item | State | Relevance |
| --- | --- | --- |
| MC #269 `integration/qualification-20261207` | open | this audit's base; all 8 golden-journey suites green |
| MC #275 roadmap phases 5-8 (Sofie typed client, contract index) | open, targets #269 | MC-side client for gaps G6; not yet in base |
| MC #279 cloud worker unit on current integration head | open | precondition 5 above |
| MC #255 ws-F permit cancel and status readback | draft | content already present in this base (`sofieExecutionPermitState.ts:236,266`) |
| MC #264 owner-opened Sofie connection; #265 role narrowing | draft | connection lifetime and owner scope |
| MC #250, #259, #248 | draft | earlier hosted and MyEve lines folded into this base |
| MC #262 | open issue | Convex free-plan I/O limit on the qualification deployment |
| MyEveBot #128 | open issue | coordination for hosted Sofie owner-ops |
| MyEveBot `claude/sofie-integration-20261205` | branch | MyEve integration head audited here |
