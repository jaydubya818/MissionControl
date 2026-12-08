# Human approval and intervention inventory (2026-12-07)

Scope: every human approval or intervention in the factory lifecycle, and every one actually spent on the
to-do application qualification. Sources: `convex/workOrders.ts`, `convex/missions.ts`,
`convex/lib/missionGovernance.ts`, `convex/lib/workOrderRevision.ts`, `convex/lib/missionWorkOrderContract.ts`,
the Session 5 ledger in `autonomous-factory-roadmap.md`, and read-only queries of `adept-goldfish-756`
(`workOrderRevisions`, `workOrders`, `missions`, `missionPlans`, `approvalDecisions`, `missionEvents`).
Nothing was approved, deployed or written to the deployment while producing this.

Classes: **MG** mandatory governance (keep), **RO** routine operational, **PD** planner defect,
**CD** configuration defect, **MA** missing automation, **AU** authentication/credential requirement.

Correction to the brief: Mission `ms7g9h8h...` (`...yn8ke2py`) has only revisions r1-r5 (WO-001) and r1-r3 (WO-002).
The r2-r17 chain, the unfiled r18 and the raised corrective-iteration cap belong to its predecessor Mission
`ms7xnvcg...` (`...w18k40ag`, WO `ys7g2f7...918k53qr`, now SUPERSEDED). Both are inventoried.

## 1. Approval and intervention types in the code

| Gate | Where | Who may act | Class | Disposition |
|---|---|---|---|---|
| Mission plan approval (releases WorkOrders) | `missions.approvePlan` | `APPROVE_DELIVERY`; author may self-approve only under the single-owner waiver | MG | Keep. Now preceded by a pre-presentation gate (section 4). |
| Plan rejection | `missions.rejectPlan` | `APPROVE_DELIVERY` | MG | Keep |
| WorkOrder revision approval | `workOrders.approveWorkOrderRevision` | `APPROVE_DELIVERY`; only the latest pending revision | MG | Keep; volume is the problem, not the gate |
| Revision filing | `requestWorkOrderRevision` (human, `UPDATE_DELIVERY`) and `requestWorkOrderRevisionServiceInternal` (service; `verificationContract`, `changeBudget`, `metadata` only; can never self-apply) | human or signed service | RO | Keep; filing now validates the next specification (section 4) |
| Revision auto-apply when materiality is `NO_ACTION` | `requestWorkOrderRevisionHandler` | human filer only; services are refused | already automated | Keep unchanged |
| Approval decisions `HUMAN_REVIEW`, `CHANGE_REVIEW`, `RISK_REVIEW` (request, decide, expire) | `requestApprovalDecision`, `decideApprovalDecision`, `expireApprovalDecision` | `UPDATE_DELIVERY` request; `APPROVE_DELIVERY` decide | MG | Keep. Scope policy (`approvalPolicies`) adds `HUMAN_REVIEW` to every mutating dispatch. |
| Revision invalidates prior approvals | `applyRevisionToWorkOrder` revokes impacted approvals | automatic | MG | Keep; it is why each corrective cycle costs a fresh approval |
| WorkOrder acceptance (`DONE`) | `workOrders.accept` | `APPROVE_DELIVERY`, authenticated human | MG | Keep. Unlocks dependent validators (`predecessor-handoff-invalid`). |
| Reopen / supersede WorkOrder | `reopenWorkOrder`, `supersedeWorkOrder` | `APPROVE_DELIVERY` | MG | Keep |
| Model override | `setAuthorizedModelOverride` | `APPROVE_DELIVERY` | MG | Keep |
| Mission start / dispatch | `missions.start`, `workOrders.dispatch` | `DISPATCH_WORK`; `dispatchServiceInternal` skips only the human membership check (428c4e4) | RO | Keep |
| Corrective work request | `missions.requestCorrectiveWork` | `UPDATE_DELIVERY`; Mission must be BLOCKED with failed/stale/unknown assertions | RO | Recommendation R2 |
| Corrective-iteration cap raise | `missions.raiseCorrectiveIterationCap` (internal, audited, raise-only) | operator on owner chat decision | MG (bound) / MA (ceiling) | Recommendation R2 |
| Validation result, verification receipt | `recordValidationResult`, `recordVerificationReceipt` | reviewer `VERIFY_DELIVERY` | MG (independence) | Keep |
| Assertion waiver | `evaluateMissionAcceptance` requires `waiverApprovalId` | human | MG | Keep |
| Mission acceptance | `missions.accept` | `APPROVE_DELIVERY` | MG | Keep |
| Publication / PR creation, merge | `PUBLICATION_REQUESTED` path; `HUMAN_REVIEW` reason "Authorize pull-request publication of this exact commit only" | human | MG | Keep |
| Paid plan, production, credentials, custody | Convex plan upgrade, GitHub App key rotation, Clerk session, `ORCHESTRATION_API_TOKEN` | owner | MG / AU | Keep |

## 2. What the qualification actually spent

### 2a. Mission `...yn8ke2py` (current; plan r1 approved by owner, 3 WorkOrders pending)

| Item | Class | Needed a human? | Cause / disposition |
|---|---|---|---|
| Plan r1 submit + approve (owner, authenticated, single-owner waiver) | MG | yes | Keep |
| WO-001 r2 BOTH: allow `package.json` / lockfile (operator, approved by operator) | PD | yes (BOTH) | Greenfield base has no manifest; identical to predecessor r2/r4. A known defect class re-planned from scratch (see R4). |
| WO-001 r3 NO_ACTION: record USD 2 cost estimate | PD | filed by a human, auto-applied | `BUDGET_ESTIMATE_UNKNOWN` surfaced at dispatch. **Now rejected at plan time.** |
| WO-001 r4 BOTH: do not run `npm run test:browser` in the implementation sandbox | CD | yes | Sandbox forbids loopback ports while the stop condition demanded the browser test. Plan-time check cannot see sandbox facts; recommendation R4. |
| WO-001 r5 BOTH (owner): corrective iteration 1, one selector line in `scripts/browser-test.mjs` | RO (genuine corrective) | yes | Real defect in candidate test script. Candidate for pre-authorized envelope (R2). |
| `CHANGE_REVIEW` + `HUMAN_REVIEW` approval after r5 | MG | yes | Required by scope policy |
| 8 revoked approval records on WO-001 (r4 x4, r5 x4) | RO | wasted | Each revision revokes the prior approvals; every BOTH revision therefore costs a revision approval **and** a new `HUMAN_REVIEW` |
| `requestCorrectiveWork` iteration 1 (owner) | RO | yes | R2 |
| `MISSION_STARTED` x2 | RO | yes | Dispatch is a human action |
| `HUMAN_REVIEW` publication of `c128a60` (APPROVED), then of `19d7b5e` ("tree identical to previously verified c128a60") | MG, second one RO | yes | The second authorization exists only because the SHA changed with an identical tree. Keep human; R5 is a design question, not an automation. |
| WO-002 r2 service-filed contract freeze (SUPERSEDED) | PD | no human reached it | Validator planned without a frozen contract; r2 also lacked the change budget an enforced contract requires. Filing a revision that could not apply was possible. **Now rejected at filing.** |
| WO-002 r3 service-filed contract + read-only change budget, `PENDING_APPROVAL` | PD | yes (pending) | b4ccca7 prevents this for new plans; this one WorkOrder still needs one human decision. |
| WO-001 acceptance | MG | yes (open) | Deliberate; WO-002 dispatch is blocked until then |
| PR #1 merge / publication | MG | yes (open) | Deliberate |
| Convex plan-limit disablement (Dec 5) | CD / MG (paid) | yes | Idle polling cut ~84%; plan upgrade stays a paid owner decision |
| Clerk session expired | AU | yes | Not needed for machine paths |
| GitHub App private key exposed in transcript twice; rotation | AU / MG (credentials) | yes (open) | Keep |
| Orchestration API token, LaunchAgent | AU | granted once | Durable |
| Service dispatch refused for lack of human membership | MA | was a blocker | Fixed in 428c4e4 |
| Corrective-iteration off-by-one | MA (defect) | blocker | Fixed in 864715b |

### 2b. Predecessor Mission `...w18k40ag` (WO `...918k53qr`, revisions r2-r17, r18 not filed)

16 revisions after creation: 15 applied BOTH, 1 superseded (r5). 19 revoked + 1 rejected + 1 approved `HUMAN_REVIEW`,
9 corrective-iteration requests (1-2 by `owner-session`, 3-9 by `operator`), 2 cap raises (3 to 6 to 12, owner chat decisions).
Two revisions (r2, r7) were applied with **no `approvedBy` recorded** (see R6).

| Revisions | Count | Class | Root cause |
|---|---|---|---|
| r2, r3, r4, r6, r7, r8 | 6 | PD | Frozen contract incomplete for a greenfield app: manifest and lockfile allowance, `.gitignore` for generated output, dependency allowance, relative asset paths, `file://` operation, acceptance contract (accessible interface, 500-character title) never bound to the WorkOrder |
| r5 (superseded), r11 | 2 | CD | Verification host lacked the Playwright browser; executor sandbox cannot launch Chrome so the executor refused to commit |
| r9, r12, r13, r14, r15, r17 | 6 | MA | The candidate's own `npm run test:browser` cannot run in the executor sandbox, so each script defect (profile race, uninstalled package, `/json/new` PUT, bad selectors, deferred focus) surfaced one per ~20 minute verification cycle. Fixed in practice by running the script to completion in a scratch copy and filing every defect in one revision. |
| r10, r16 | 2 | RO (genuine corrective) | Real product defects found by the frozen acceptance contract: Add task must stay enabled with an alert; long titles wrap; 320 px overflow |
| Revoked `HUMAN_REVIEW` approvals (each BOTH revision revokes the prior one) | 19 | MG, volume MA | A single "standing authorization (2026-12-04): corrective revision within the $4 budget and original requirements" was the only approval that survived; the rest were revoked by the next revision |
| Corrective iterations 1-9 and cap 3 to 6 to 12 | 11 | RO / MG (bound) | Loop bound is a legitimate owner control; having no pre-approved ceiling made each raise an ad hoc chat decision (R2) |
| Rejection of candidate `19c1a95` (33/34 independent, factory VERIFIED only ran its own browser script) | 1 | MG | The gate worked; defect #260 was the verifier, not the gate |

Sibling Mission `...198k4qqv` (WO `...hd8k4ydn`): r2 REAPPROVAL and r3 BOTH, both PD (planner emitted HIGH risk without cost fields;
a 2500-line change budget forced the system's own HIGH classification). **Now rejected at plan time** (`risk-classification-understated`).

### 2c. Totals

- Gates that must stay human: plan approval, WorkOrder acceptance, publication and merge, Mission acceptance, paid / production / credentials / custody, independent verification receipts, reopen / supersede / waiver.
- Of the 24 revisions filed after creation across the three Missions (r2-r5 WO-001, r2-r3 WO-002, r2-r17 predecessor,
  r2-r3 sibling), 12 are PD, 3 CD, 6 MA, 3 genuine corrective. About seven in eight were avoidable by a better plan or a better
  verification environment. None were avoidable by weakening a human gate.

## 3. Automation decision

Implemented only where it **rejects earlier** and cannot approve anything. No service identity gained authority; `NO_ACTION`
auto-apply still refuses service filers; acceptance, publication, plan approval and paid / production / credential decisions are untouched.

| Candidate | Decision | Why |
|---|---|---|
| Pre-presentation plan admission gate | **Implemented** | Rejects (never approves) plans the release path would fail or silently reclassify |
| Revision specification check at filing | **Implemented** | An unappliable revision (WO-002 r2) reached the queue and failed on approval; now refused at filing |
| Worker and validator cost estimate required in the planner candidate check and prompt | **Implemented** | `BUDGET_ESTIMATE_UNKNOWN` cost a revision per Mission |
| Auto-apply a service-filed validator contract freeze derived from the approved plan | Recommend only (R1) | The compiler now freezes it at release (b4ccca7) so the class disappears for new plans; an auto-apply path for one legacy WorkOrder would be a new privileged bypass of a BOTH-materiality gate |
| Corrective iterations within a pre-approved ceiling | Recommend only (R2) | Needs a human-approved ceiling recorded at plan approval (schema + UI); not clearly safe to infer from the existing default |
| Pre-authorized corrective-revision envelope | Recommend only (R3) | Changes frozen constraints; must be a recorded, expiring, human grant bound to one Mission, not agent discretion |

## 4. Implemented: pre-presentation gate

`convex/lib/missionPlanAdmission.ts` (pure) and `convex/lib/missionPlanRouteAdmission.ts` (database-backed), wired into
`missions.submitPlan` (full gate including routes) and `missions.approvePlan` (pure part again, before any write). Failures
raise the existing `MISSION_PLAN_INVALID` error with per-blueprint `errors[]`, so the UI shows them where it already shows plan errors.

Per blueprint the gate: runs `validateMissionPlan`; compiles the exact contract `approvePlan` would release
(`compileMissionWorkOrderContract` with `allBlueprints`); runs `validateWorkOrderSpecification` on the result; classifies risk with
`classifyWorkOrderRisk` and rejects a declared level below it; requires a bounded estimate (not above the WorkOrder cap, total not above the Mission budget);
and asks the real `buildExecutionRoutingPreview` (new `admissionOnly` mode: virtual WorkOrder, no run or approval reads, no evidence scoring)
whether an active Factory Version of the right purpose (VERIFICATION for validators) admits it.

Plan-attributable route codes block: `WORKFLOW_MISMATCH`, `RISK_BOUNDARY_EXCEEDED`, `BUDGET_ESTIMATE_UNKNOWN`, `BUDGET_EXCEEDED`,
`MODEL_NOT_APPROVED`, `CONTEXT_WINDOW_INSUFFICIENT`, `PRODUCTION_CERTIFICATION_MISSING` (for MEDIUM and above; LOW is reported as
requiring the explicit qualification admission at dispatch). Worker heartbeat, readiness freshness and harness or sandbox facts are
operational state and remain a dispatch-time check. Routes are skipped when the Mission has no bound repository.

Defect class to regression test (`convex/__tests__/missionPlanAdmission.test.ts`, `serviceRevisionRequest.test.ts`,
`apps/orchestration-server/src/__tests__/missionPlanningContract.test.ts`):

| Defect class | Code |
|---|---|
| Missing verification contract / verifier source | `validator-verification-source-required`, `verification-contract-missing` |
| Missing change budget | `implementation-max-*-invalid`, `contract-compile-failed` (no code scope), `change-budget-missing` |
| Missing cost estimate (worker or validator) | `cost-estimate-required`, `validator-cost-estimate-required`, `worker-cost-missing` |
| Estimate above cap or Mission budget | `cost-estimate-exceeds-work-order-cap`, `plan-cost-exceeds-mission-budget`, `cost-exceeds-cap` |
| Wrong classification (risk, validator mutating) | `risk-classification-understated`, `validator-must-be-read-only` |
| Invalid predecessor (unknown, self, order, cycle, non-mutating, missing) | `blueprint-dependency-*`, `validator-dependency-required` |
| Incompatible route | `route-inadmissible` (each of the six codes), `route-no-matching-factory` |
| Unappliable revision filed for approval | `WorkOrder revision specification is invalid and cannot be filed for approval` |

## 5. Recommendations (not implemented)

- **R1** One-time: a human approves WO-002 r3 (the only open item from this class). Do not add a service-apply path.
- **R2** Record a human-approved `correctiveIterationCeiling` (and optional budget share) at plan approval; allow `requestCorrectiveWork` and a cap raise **up to that ceiling** to be audited and non-interactive for the Mission owner's service identity, never beyond it. Needs schema and UI.
- **R3** A Mission-scoped, expiring, human-granted "corrective revision envelope" (allowed fields: `positiveConstraints` additions and metadata, no budget, scope, risk or verification-weakening change) under which `approveWorkOrderRevision` can be consumed by the owner's session with one click for a batch. Today's "standing authorization" lives in chat and in one `HUMAN_REVIEW` reason string.
- **R4** Carry known greenfield allowances (manifest, lockfile, `.gitignore`, `file://`) into the planner prompt and add a dry-run step: run the candidate's own verification script in a scratch copy before filing, instead of one defect per cycle. Add executor-sandbox capability facts (browser launch, loopback ports) to the planning input so the verification command is not specified where the sandbox cannot run it.
- **R5** Decide explicitly whether a publication authorization binds to the commit SHA or to the verified tree digest. Binding to the tree would remove the second `HUMAN_REVIEW` for `19d7b5e`; it is a governance decision, so it stays with the owner.
- **R6** Audit gap: revisions r2 and r7 of `...918k53qr` and r3 of `...ks8kfqqj` are APPLIED with no `approvedBy`. Record the approving operator on every operator-path apply.
- **R7** Scope policy `approvalPolicies: [HUMAN_REVIEW]` still adds a pre-dispatch `HUMAN_REVIEW` although plan approval already authorizes the exact contract (see the comment in `missionWorkOrderContract.ts`). Whether to drop it for qualification repositories is the owner's configuration decision.

## 6. Open questions for the owner

1. Which of R2, R3 and R5 do you want, given each one moves a decision you currently take by hand?
2. Is the single `HUMAN_REVIEW` per publication the control you actually care about, or the pre-dispatch one in R7?
3. Who approved `r2` and `r7`, and do you accept applying operator-path revisions without a recorded approver?
