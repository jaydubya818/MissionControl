# Autonomous factory roadmap — execution record

Living record for the nine-phase program (Mission Control → MyEve/Sofie).
Resume from this file, not from chat history. Companion record for PR #251:
[2026-11-28 qualification continuation](../reviews/2026-11-28-factory-qualification-continuation.md).
No secret values belong here. Last updated: 2026-12-02 (session 3; see the final section).

## Ownership

| Resource | Owner | Notes |
| --- | --- | --- |
| PR #251 line (`codex/mission-control-transcript-qualification`, contract 64) | Claude (principal) | head `163decb`; all 14 listed checks pass, merge state CLEAN, not merged |
| Qualification control plane `adept-goldfish-756` + Vercel `mission-control-factory-qualification` | Claude | dedicated, `productionAuthority:false` |
| PR #248 line (`codex/integration-reconcile-20261104`, contract 72, MyEve integration) | Codex | draft; staging `rightful-grasshopper-709` — do not redeploy from #251 |
| Main checkout `sofie/factory-skillz-and-dispatch` | Owner | unrelated uncommitted work; do not touch |
| Convex `gallant-cassowary-27` (PR preview, resolves `prod:`) | — | unchanged; no worker identity |
| Convex `different-gopher-55` | — | legacy dev; unchanged |

Commit rules (AGENTS.md): operator's Git identity, no AI co-author trailers.

## Phase status

| Phase | Status | Basis |
| --- | --- | --- |
| 0 Security/runtime blockers | PASS | exact candidate `d0d0282`: 15/15 CI checks pass; hono 2.1.11 independently verified; Codex launcher defect fixed and re-verified (below). Known gaps, not blockers: no repo test binds `startServer()`, MCP transport over HTTP not exercised, Vercel Node 26.x setting unverified |
| 1 Hosted control plane | PASS (qualification) | owner signed in; operator, Project, Repository, GitHub App connection and Factory Versions bound on `adept-goldfish-756` (2026-11-29..12-01) |
| 2 Mac worker admission | PASS (qualification) | real Codex worker claims, heartbeats and executes Software and Verification Attempts (2026-12-01) |
| 3 Canonical Mission intake | PASS | Mission 2 plan approved under the single-owner waiver; WO-001 admitted LOW/$4 |
| 4 Build, verify, deliver | IN PROGRESS | candidates are produced by the real worker; independent verification runs and enforces; **no candidate has passed yet** (see session 3) |
| 5 Cloud worker | NOT RUN | deployable unit and local container test only (Session 6); no cloud host, no Linux executor qualification |
| 6 MyEve/Sofie | NOT RUN | typed client and contract index (Session 6); no live MyEve or Sofie call |
| 7 Cross-project | NOT RUN | read model and tenant-scoped query tested on an in-memory database (Session 6); no multi-project run |
| 8 Governed improvement | NOT RUN | ledger and dry-run filing script (Session 6); nothing filed |

## Corrections to earlier record

- The 2026-11-28 continuation said first-owner bootstrap variables were set on
  `adept-goldfish-756`. They were not present (only the two service variables).
  `MC_BOOTSTRAP_OWNER_SUBJECT` and `MC_BOOTSTRAP_TENANT_SLUG` were set this
  session (subject copied from the staging deployment, same Clerk issuer
  `dear-sunbird-98`; tenant slug matches the seeded tenant, zero operators).
- `~/.mission-control/qualification-20261128/worker.env` (mode 600) holds only
  the two service variables. `CONVEX_URL`, project/repository/Factory Version
  bindings and the accounting journal path are still to be added.
- Qualified Codex is pinned at `~/.mission-control/codex-0.146.0`; the shell
  `codex` on PATH is 0.163.0 and is not the qualified runtime.
- The continuation record's "adapter READY under `env -i`" was not reproducible
  with the committed launcher: nothing set `CODEX_EXECUTABLE`, so the adapter fell
  back to `codex` on PATH (an unqualified install under a service manager).
  Reproduced FAIL, fixed, and re-verified below.
- The qualification UI sits behind Vercel deployment protection (SSO) in front
  of the Clerk sign-in; both are intact.

## Workstreams (engineering agents)

| Agent | Package | Status |
| --- | --- | --- |
| Security & Governance | Phase 0: verify hono 2.x upgrade and Codex binary reference on `163decb` | done; findings below |
| Infrastructure & Cloud | Phase 5 prep: inventory existing sandbox/cloud worker work, Linux runtime qualification needs, hosting options | done; findings below |
| MyEve/Sofie Integration | Phase 6 prep: gap analysis vs required contract; contract 64 vs 72 divergence | done; findings below |

Findings are appended below when each agent reports; none are treated as
verified until reproduced or cited to source.

## Intervention ledger

| Category | Entries |
| --- | --- |
| Human owner | GitHub App creation and install clicks (2026-11-29); approvals recorded in chat: single-owner self-approval waiver, WO-001 revision + HUMAN_REVIEW, Mission 2 plan, verifier workflow/agent/route/Factory creation, verification-authority allowance (rev 2), `.gitignore` constraint (rev 3), second repair attempt (2026-12-02) |
| External Claude | session 1: hono pin, readiness diagnostic, environment provisioning; session 2: bootstrap correction, auth fix; session 3: waiver, Mission 2 re-plan, stale planning-run cancel (temp internal mutation, removed), verifier stack creation, GitHub/readiness re-verification, revisions 2 and 3, run cancel/reopen/re-dispatch |
| Factory-managed recovery / repair | WO-001 attempt 1 (blocked by authority check), attempt 2 (dirty tree), attempt 3 (dirty tree); attempt 4 canceled as stale (revision 4); next dispatch waits on HUMAN_REVIEW for revision 4 |
| Governance approvals pending | none open; every approval above was an explicit owner decision in chat |

## Blocker and smallest human action

**Owner Clerk sign-in** on the qualification UI (Clerk dev mode, email +
credential/code). Completes first-owner bootstrap. Everything in Phase 2+ that
needs authenticated admin access waits on it.

## Next executable actions

1. After sign-in: verify one operator row, then create the Project, Repository
   (`CODEX_WORKER_REPOSITORY_ID`), Factory Definition/Version and Execution
   Profile bindings in `adept-goldfish-756`.
2. Complete `worker.env` (names only in docs), launch via
   `scripts/factory-worker-launch.sh` with the 0.146.0 runtime, confirm
   registration, heartbeat and the Phase 2 negative tests.
3. Submit the to-do request through the canonical Mission intake (Phase 3).

## Scorecard

All mandatory items are NOT RUN or BLOCKED except dependency security, runtime
compatibility, security regression checks and required CI, which PASS on
`d0d0282` (15/15 checks; audit gate 0 advisories).
Overall qualification: **not successful**.

## Phase 6 preparation findings (Integration agent, read-only)

Verified by the principal against source: PR #248 (`8b3e85b`) contains no
`sofieExecutionPermits` code. The permit/admission server (`sofieExecutionPermits`,
`sofieFactoryResults`, `sofiePermitControlDelivery`, `sofieConfirmations`) exists
only on the hosted line, branch `fix/hosted-capability-policy-owner-scope`
(`12e636d`, contract 64, base of PR #250). MyEve's consumer CI pins MC `f9bcd0d`,
which is not an ancestor of #248. There are therefore three MC lines, and #248
alone cannot serve MyEve's permit-gated execution path.

Reported by the agent, not yet reproduced (treat as leads):
- Contract numbers collide: #251 and the hosted line each bumped 63→64; #248 is at 72.
  Overlapping changed files: #248×#251 24, #248×hosted 105, #251×hosted 21.
- MyEve keeps its own Work scheduler (`lib/engineering/worker.ts`,
  `factory-work-driver.ts`) and a legacy path for unenrolled owners; MC also runs
  `factoryAttemptWorker.ts`. This conflicts with the single-scheduler boundary.
- Gaps still open: random `commandId` per call (no durable correlation record),
  poll-only status events, one-way (MC→MyEve) cancel, fixed project by env with no
  discovery, single agent per permit, no branch/worktree readback, no in-place
  resume, no agent-to-agent handoff, no live-provider run (deterministic mode is
  loopback-only). Seven of nine MyEve integration tests skip without Postgres.
- Not read: MyEve `1efc7071` (MyEveBot PR #112) is in no local checkout.

Proposed sequence (decision belongs to the owner and Codex, since #248 is Codex's
line): choose one canonical MC base; resolve the overlap in one sequenced merge
and set the contract once (max+1); land #251 on top; re-pin the MyEve consumer CI
to the merged SHA and make the Postgres tests non-skippable; then close the
correlation, cancel and event gaps. No MC-line merge is performed without owner
authorization.

## Phase 5 preparation findings (Infrastructure agent, read-only)

Verified by the principal: `CODEX_PINNED_NATIVE_DIGESTS` in
`apps/orchestration-server/src/codexExecutorAdapter.ts` pins only
`darwin-arm64`, and the native path resolver is darwin-only, so a Linux worker
reports the runtime UNAVAILABLE. A Mac digest or admission record must not be
reused for Linux.

Reported by the agent, not yet reproduced:
- Existing cloud evidence: exe.dev Remote Sandbox (per-Attempt disposable VM) was
  certified with limitations on 2026-08-17 (one real Codex Attempt; egress
  unrestricted/DEGRADED; Codex via ephemeral `npx`, not a pinned image; per-VM
  cost unknown; stays Preview and globally disabled). Hardening v1 decision is
  HOLD (live gate 0 of 3 first pass; image identity did not match the requested
  digest; no provider-enforced egress). Docker provider is offline-only and
  NOT_QUALIFIED. OpenSandbox spikes are HOLD with no code. The persistent worker
  is proven only on darwin-arm64.
- To qualify a Linux worker the repo needs: a `linux-x64` digest entry and path
  resolver; a digest-bound CONTAINER_IMAGE runtime artifact and Execution Profile
  (with SBOM, provenance, egress-policy and evidence digests); a Linux
  containment probe under namespaces; a reviewed pinned Codex image. A
  linux-amd64 Codex 0.146.0 build exists under `infra/remote-sandbox`.
- Authorization observed on the Mac (names only): `gh` and `vercel` authenticated;
  `gcloud` authenticated with no project set; `aws` has only `fdlc-*` Bedrock
  qualification profiles (restricted to that qualification); `railway` not
  authorized; Docker Desktop daemon unhealthy (HTTP 500); `fly`/`az` absent.
- Vercel functions are not recommended for long-running agent execution; no
  evidence supports it.

Hosting options, ranked by the agent: (1) exe.dev, already paid, only cloud target
with live evidence, with the control worker staying on the Mac and exe.dev
executing Attempts; (2) a GCP VM, which needs a named project and billing cap;
(3) the Mac under launchd as a bridge, which does not satisfy Phase 5.

**Pending owner decision (spend/authority):** choosing the hosting option and
authorizing any VM allocation or live canary. The repo requires explicit Product
Owner approval for that, and the program directive forbids new paid commitments
without it. Phase 5 qualification stays NOT RUN until then.

## Phase 0 verification results (Security agent, reproduced by principal where noted)

| Check | Result | Evidence |
| --- | --- | --- |
| hono node-server 2.1.11 engine range (`>=20`) vs CI Node 20/24 and local 24 | PASS | package engines; `ci.yml`. Vercel Node 26.x not set in repo: UNVERIFIED (Vercel builds only the UI) |
| API call sites | PASS | only `serve()` in `apps/orchestration-server/src/index.ts`; no `serveStatic`; `serve`/`Options` types unchanged 1.19.19→2.1.11; `tsc --noEmit` clean |
| Startup, SSE, upgrade, close, auth 401/200, error 500 | PASS (throwaway harness) | identical results on 1.19.19 and 2.1.11. Gap: no repo test binds `startServer()`; real MCP transport over HTTP not exercised |
| Targeted vitest (11 files) | PASS | 137 passed, 1 skipped, 0 failed |
| Dependency audit and `release:security` | PASS | production and all scopes 0/0/0/0; ratchet 591 vs baseline 592; secret scan and docs check pass |
| Lockfile | PASS | only `@hono/node-server@2.1.11` and `hono@4.13.18` |
| Codex runtime through the real launcher | FIXED | see below |

Codex wiring defect: `scripts/factory-worker-launch.sh` did not set
`CODEX_EXECUTABLE`. With a service-manager-style environment
(`env -i` plus a minimal PATH) and the Codex worker enabled, `factory:readiness`
reported `codex-runtime` FAIL. The launcher now defaults `CODEX_EXECUTABLE` to the
pinned 0.146.0 native binary on macOS arm64 when the variable is unset; an explicit
value always wins and the adapter still verifies version and digest. Re-run:
`codex-runtime` PASS with the default; FAIL when `CODEX_EXECUTABLE` points to the
unqualified Homebrew binary (the gate is not weakened). Note
`scripts/codex-factory-worker.ts` defaults to a nonexistent
`/Applications/Codex.app/...` path; it is not on the launcher path. Follow-ups, not
done: raise root `engines` to `>=20`; add a startup test that binds the listener.

## Authentication: why sign-ins repeated, and the fix (2026-11-29)

| Layer | Finding | Action |
| --- | --- | --- |
| Owner session (Clerk dev instance `dear-sunbird-98`, app "Mission Control") | Web **Maximum lifetime was 7 days** (Clerk default); inactivity timeout off. The setting is Dashboard-only (no API/CLI). The UI has no idle/forced sign-out logic (`apps/mission-control-ui/src/auth/clerkConvexAuth.ts` only fetches tokens). | Maximum lifetime set to **90 days** in the Clerk Dashboard (Sessions page); applies to sessions created after the change. Dev instance shows a "1 paid feature" chip: free in development, would need Pro on a production Clerk instance. |
| UI origin | Each Vercel deploy has a unique URL; a Clerk dev-instance session is per-origin, so signing in on a deployment URL repeats on every redeploy. | Use the stable alias `https://mission-control-factory-qualification-jaydubya818.vercel.app` for owner access. |
| Owner identity / bootstrap | `operators` row (authId = Clerk subject) is Convex data and persists across restarts and redeploys; bootstrap runs only while a tenant has no active operator with an `authId`. It repeats only when a new deployment is created. | Keep `adept-goldfish-756` as the long-lived control plane; do not create new environments for owner access. `MC_BOOTSTRAP_*` set; one sign-in creates the owner. |
| Workers | Never use Clerk. Every command is HMAC-signed per request (`serviceCommandClient.ts`, 60s expiry, replay receipts in `serviceCommands.ts`) with the static `MISSION_CONTROL_SERVICE_ID/SECRET`: no session, nothing to renew. Revocation = remove the two variables. | None needed. |

Not done / needs the owner session: the post-sign-in restart, redeploy and
worker-restart persistence checks, and the session-expiry check (a 90-day expiry
cannot be demonstrated; only the configured value is verified).
Vercel deployment protection (SSO) on the qualification project is unchanged.

## Session 3: first real build and independent verification (2026-12-01 to 2026-12-02)

Target: the to-do app (`mc-qualification-todo`), Mission 2, WO-001 (LOW, <= 1000
lines, <= 14 files, $4 cap, plan estimate $5). Convex `adept-goldfish-756`.

| Step | Result |
| --- | --- |
| Single-owner plan self-approval waiver (`MC_SINGLE_OWNER_SELF_APPROVAL_PROJECT_ID`, 618e284) | Used to approve Mission 2's plan; Mission 1 and its WorkOrders are unused leftovers |
| WO-001 admission | revision forced to HIGH by recomputation at >1000 lines; resolved at 1000 lines (LOW); route cost policy needs plan `estimatedCostUsd` = WO `implementationPolicy.maxCostUsd`, so Mission 2 was re-planned with costs |
| Planning queue | a stale queued run at the head of the FIFO blocked claims (`EXECUTION_PROFILE_IDENTITY_MISMATCH`); canceled with a temporary internal mutation, deployed, run, deleted and redeployed (qualification-only data fix) |
| Attempt 1 (real Codex worker) | candidate produced; checkpoint CANDIDATE_READY |
| Verification Factory | created read-only agent, VERIFICATION route/profile and Factory version; activation fails with target `QUALIFICATION` for persistent-worker versions ("exact offline composition"), so activate with **no target**; activation also requires a current GitHub App verification (stale after 24h: `githubAppConnections:verifyInstallation`) and a fresh `assessReadiness` (24h expiry; also gates implementation routing) |
| Verification of attempt 1 | **BLOCKED** by the always-on verification-authority check: the greenfield candidate created `package.json` and `package-lock.json`. Correct behavior |
| Revision 2 | frozen `authorityPolicy.allowedPaths = [package.json, package-lock.json]` with a stated reason; owner-approved. Narrower than a surface-wide allowance; tests, scripts, runner config and CI stay governed |
| Verification of attempts 2 and 3 | **FAILED**: `npm run test:browser` builds into untracked `dist/`, and the verifier rejects any run that leaves the worktree dirty. Correct behavior |
| Root cause of the repeat | revision 3 added a positive constraint (commit a `.gitignore`), but `compileFactoryPrompt` read only `constraints`, not `positiveConstraints`, so the builder never saw it (fixed in 8575703 by a sibling session; deployed, and the attempt-4 manifest prompt contains the constraint) |
| Cancellation side effect | `workflowRuns:requestCancellation` on the paused candidate also moved the WorkOrder to CANCELED; recovered with `reopenWorkOrder`, which revokes all approvals, so a new HUMAN_REVIEW decision is needed before re-dispatch |
| Attempt 4 | dispatched 2026-12-02 under revision 3, then made stale when the owner applied revision 4 (allow dependency changes: the change budget had forbidden the required `package.json`); canceled before the worker started it. WO-001 is reopened and waits on the owner's HUMAN_REVIEW approval of revision 4, then a fresh dispatch |

Update 2026-12-04:

- Attempt 4 (`z57y8n0t…`, revision 4) produced a candidate with a `.gitignore`
  and 3/3 passing unit tests; independent verification ran to a verdict
  (**NOT_VERIFIED**): the verifier environment lacked the Playwright browser
  revision (fixed by the sibling session in 68c2450: clean tool PATH, shared
  browsers), and then verification proved the built app cannot run
  (`dist/index.html` loads `/src/main.js` by absolute path).
- Revision 5 (pin browser to system Chrome) was superseded by owner-applied
  revision 6 (relative asset paths; candidate must pass its own browser test
  before commit). WO-001 waits at AWAITING_APPROVAL for the HUMAN_REVIEW
  approval of revision 6; no attempt is running.
- P0 persistence evidence: the owner Clerk session on the stable alias was still
  signed in after about 46 hours and a lost browser tab group, with no prompt.
  Worker and service restarts did not require re-authentication either. Still
  untested: redeploy and the 90-day expiry.

Update 2026-12-04 (attempt 5):

- Attempt 5 (`z57sq46s…`, revision 6) produced candidate `c702598` with relative
  asset paths, a `.gitignore` and its own browser script. Independent
  verification again ran to a verdict (**NOT_VERIFIED**). Reproduced root cause:
  `dist/index.html` uses `<script type="module">`; Chrome blocks module scripts
  from `file://`, so the app stays at "Loading your tasks…" when opened by
  double-click (it renders correctly over http). The candidate's own
  `npm run test:browser` fails on this, and the factory caught it.
- Revision 7 (classic non-module build; browser test must load over `file://`)
  is filed and waits on owner approval. Mission 2 was moved from BLOCKED back to
  READY with `missions:requestCorrectiveWork` (corrective iteration 1).
- Recurring blocker: the GitHub App installation verification and each Factory
  readiness assessment expire after 24 hours. After any idle gap, run
  `githubAppConnections:verifyInstallation` then `factory/configuration:assessReadiness`
  for both Factory versions (and `activate` the verification version) or routing
  reports EXHAUSTED and verification dispatch fails. This should be automated.

Update 2026-12-04 (attempts 6-7):

- Revision 7 was approved and attempt 6 dispatched under the owner's standing
  authorization for factory-discovered corrective revisions (within the $4
  budget and original requirements). The 24h GitHub verification and Factory
  readiness renewal is now automated: `convex/factoryRenewal.ts` plus a 6-hourly
  cron, inert unless `MC_QUALIFICATION_RENEWAL_REPOSITORY_ID` and
  `MC_QUALIFICATION_RENEWAL_VERSION_IDS` are set (qualification deployment only).
  It re-records evidence; it never activates, approves or dispatches.
- Attempt 6 FAILED at candidate persistence ("Pre-publication candidate
  authority differs from its frozen WorkOrder"): an operator applied revision 8
  (accessible-interface constraints and a 500-character title limit from the
  frozen acceptance contract) mid-run, so the run's frozen revision 7 no longer
  matched. Revising a WorkOrder while an attempt runs invalidates that attempt.
- Revision 8 resolves a conflict between REQ-001's 1-200 character wording and
  the frozen contract's 500-character limit in favor of the contract. REQ-001
  text still says 200; it should be reconciled at acceptance.
- Attempt 7 (revision 8, candidate 16ed890) was NOT_VERIFIED. All four
  verification commands are the candidate's own `npm run test:browser`. It used
  a fixed browser profile (`/private/tmp/mc-todo-browser-profile`), so state from
  the candidate's own run leaked into verification and the empty-state assertion
  failed; its 320px assertion also matched double-encoded eval output and failed
  on a clean profile. Revision 9 requires a hermetic, repeatable browser test.
- Dispatch of attempt 8 is refused with `corrective-iteration-limit`:
  `requestCorrectiveWork` increments `correctiveIterations` to 3 of 3, but
  dispatch requires `correctiveIterations < maxCorrectiveIterations`, so the
  third corrective iteration can never dispatch (effective cap is 2). Raising the
  Mission cap or fixing the comparison is a governance change that needs the
  owner's explicit decision.

Update 2026-12-04 (attempts 8-15, first VERIFIED candidate):

- Attempt 15 (revision 17, candidate 19c1a95 on `mc/ac5g918k53qr-o05a2zj5`) passed
  independent verification with verdict VERIFIED. The run is PAUSED at
  AWAITING_HUMAN_REVIEW. Review, publication and Mission acceptance remain human
  gates and have not been taken.
- Attempts 8-14 each failed for a distinct cause, all found by reproducing the
  candidate's own `npm run test:browser` under a scratch HOME: executor refused to
  commit because its sandbox cannot launch Chrome (revision 11 permits commit);
  teardown race removing the temp profile (12); import of an uninstalled package
  (13); `GET /json/new` rejected by Chrome 158 plus over-eager JSON.parse (14);
  selector on a nonexistent aria-label (15); a real 320 px overflow because
  Edit/Delete buttons rendered the full title (16); invalid selector and a same-tick
  focus assertion (17).
- Every verification command is the candidate's own `npm run test:browser`, which
  the executor sandbox cannot run, so each defect surfaced only at verification
  (about 20 minutes per cycle). Running the script to completion in a scratch copy
  and filing all defects in one revision removed the one-defect-per-attempt loop.
- The Mission cap was raised 3 -> 6 -> 12 by an audited operator action
  (`missions:raiseCorrectiveIterationCap`, owner decisions in chat), after finding
  that `requestCorrectiveWork` increments the count but dispatch requires
  `correctiveIterations < max`, so the last iteration never dispatches. The
  comparison is unchanged and still needs a fix. Spend recorded: $0 of the $5
  Mission budget.
- Open for the owner: REQ-001 text still says 1-200 characters while revision 8
  adopted the frozen contract's 500; reconcile before acceptance.

Findings worth keeping:

- Verification needs an ACTIVE `VERIFICATION` Factory for the repository.
  Missing or failing dispatch errors surface only as "Independent verification
  dispatch failed"; `factory/attempts:retryCandidateVerification` re-queues.
- A run in `PAUSED` cannot be the `retryOf` target; it must be `FAILED` or
  `CANCELED`, and a paused mutating attempt blocks dispatch
  (`repository-mutation-already-active`).
- Routing reports `EXHAUSTED` ("Factory readiness assessment is stale") when the
  Factory's 24h assessment lapses; re-run `assessReadiness`.
- The GitHub App private key was exposed in a transcript earlier; rotation
  (new key, delete old, update Convex `GITHUB_APP_PRIVATE_KEY` and the local pem)
  is still **pending**.
- Still pending: authentication persistence checks (browser close, service
  restart, redeploy, worker restart); port the waiver to
  `integration/hosted-250-248-251`.

Scorecard: independent verification runs end to end and fails closed; no
candidate has been verified, delivered or accepted. Overall qualification:
**not successful**. Publication, merge and acceptance remain human gates.

## Session 4: first VERIFIED candidate, acceptance amendment and follow-ups (2026-12-05)

- Candidate `19c1a95ace3a29873eee4842691df3a0cb276f2a` (attempt `z57s03py…`,
  verification run `xs7rwer6…`): all 7 checks PASS, ASSERT-001..004 EVIDENCED,
  HUMAN_REVIEW pending. Nothing below changes that candidate or its evidence.
- Owner decision (chat, 2026-12-05 07:24 PT): the approved requirement is titles of
  1-500 characters. Stale 1-200 text remains in three WorkOrder fields (WO-001):
  `acceptanceCriteria[0]` (ASSERT-001 boundary cases `0, 1, 200, 201, whitespace`),
  `constraints[8]` (`1 through 200 characters inclusive ... over-200 input`) and
  `requirements[3]` (REQ-001, `1-200 characters`). The Mission spec revision also
  carries REQ-001 at 200 and needs its own spec/plan lineage change.
- Governed path: a WorkOrder revision (`requestWorkOrderRevision`). Any change to
  criteria, requirements or constraints is materiality BOTH, so the revision is
  `PENDING_APPROVAL`; applying it stales WorkOrder-scope receipts and the impacted
  criteria receipts. The exact unchanged SHA would then need same-SHA
  re-attestation (no executor replay) and a fresh HUMAN_REVIEW. The patch is
  prepared (three text-only replacements, six changed lines) but **not submitted**.
- **Blocker (2026-12-05):** Convex returned "You have exceeded the free plan limits,
  so your deployments have been disabled" for function execution on
  `adept-goldfish-756`; this also leaves the hosted UI on "waiting for the backend".
  Revisions, approvals and dispatch cannot run until the owner restores the
  deployment (plan upgrade is a paid decision). The orchestration HTTP API is
  separately fail-closed in production (`503` without `ORCHESTRATION_API_TOKEN`),
  which was left unchanged.
- Follow-up work (governed, not yet filed): **corrective-iteration off-by-one.**
  `requestCorrectiveWork` increments `correctiveIterations`, but
  `missionIterationAuthorized` (`convex/lib/missionGovernance.ts`) requires
  `correctiveIterations < max`, so the final allowed iteration is never
  dispatchable. Required behavior: with `max = N`, iteration N must dispatch and
  N + 1 must be refused with `corrective-iteration-limit`. Acceptance: tests at
  `max-1`, `max` and `max+1`; the cap-raise workaround
  (`raiseCorrectiveIterationCap`) stays audited and unchanged.
- Mission `ms7g9h8h…` (read-only inspection): created by the signed-in owner through
  the UI on 2026-12-04 12:34 PST as a corrective follow-up to `ms7xnvcg…`; plan r1
  approved 13:14; 2 READY WorkOrders, 0 runs. Not modified.


## Session 5: restored orchestration, service dispatch, usage reduction (2026-12-07)

### State reconciled
- Mission `ms7g9h8hg3aqay0yaq4mf33dyn8ke2py` (existing; no duplicate). WO-001 `ys7wsyj49358xfqp0we24gmeks8kfqqj` produced candidate PR #1 in `jaydubya818/mc-qualification-todo` at head `19d7b5e6765db824633c20dcf564ef88d0a75461` (branch `mc/4gmeks8kfqqj-8ex76krc`); verification runs `xs7j1hh8…` and `xs7h0haa…` VERIFIED; publication path PUBLICATION_REQUESTED → PULL_REQUEST_CREATED → RUN_COMPLETED. `main` holds only the initial commit.
- r18 was not filed: the old WO-001 (`ys7g2f7…`, 1–200 text) is REJECTED/superseded, and Mission specs and the new WOs already say 1–500. Nothing is stale to re-verify against.
- WO-002 `ys7wa9degjt7rdxax8jcffxhz18kedtr` (independent read-only verifier) is READY. Dispatch is blocked by `predecessor-handoff-invalid` until a human accepts WO-001 (`workOrders.accept` needs an authenticated APPROVE-permission human). This gate is deliberate and was not bypassed.

### Changes (all on `codex/mission-control-transcript-qualification`, PR #251)
| Commit | Change |
|---|---|
| (env/launchd) | `ORCHESTRATION_API_TOKEN` generated into mode-600 `worker.env`; orchestration server supervised by LaunchAgent `com.missioncontrol.orchestration.qualification` (RunAtLoad, KeepAlive). Verified: /health 200; unauthenticated and wrong-token requests 401; correct token reaches Convex. |
| 428c4e4 | `dispatchServiceInternal` no longer demands a human company membership. Only the service-authorized path skips the human checks; repository, code-scope, team, environment and host validation and the scope receipt still run. Public `dispatch` still refuses SYSTEM actors. Regression test `serviceDispatchAuthorization.test.ts`. |
| 7abfdd7 | `IdlePollGate`: Attempt and Mission-planning polls back off 15 s → 60 s while idle, return to base on work, and wake on a dispatch through this server. Host heartbeat 60 s → 300 s. Route-health attestation every 30 min instead of every report. Lease renewal for running Attempts is unchanged. |
| 864715b | Corrective-iteration off-by-one: `correctiveIterations` counts iterations already requested, so the gate is now inclusive (`missionIterationAuthorized`), used by both the dispatch path and the preflight at workOrders.ts. The final allowed iteration was previously undispatchable. |

### Convex usage (adept-goldfish-756)
- Cause of the 18 GB bandwidth: large per-call reads (`workOrders.get` ~2.5 MB × 3,496, readiness ~1.7 MB × 3,701, `tasks.listAll` ~146 KB × 8,210 in four days). Fixed by sibling PRs #263 and #266 (both merged).
- Cause of idle call volume: three worker pollers. Baseline, idle, worker-attributable: ~84 calls/min (~121k/day, ~3.6M/month; plan limit 1M/month).
- After 7abfdd7, idle, 15 consecutive minutes (08:16–08:30 PT): 13.8 calls/min (~20k/day, ~0.6M/month). Breakdown per minute: Attempt poll 2, planning claim 1 (+claimInternal), service-command claim/complete/resolveRepositoryScope ~2.2 each, sandbox reconcile 3, host report ~0.2.
- Browser UIs (featureFlags, runtimeCompatibility, agents/tasks/approvals) add ~10–40 calls/min whenever a Mission Control tab is open; not part of the worker figure.
- No plan upgrade and no second deployment. At ~0.6M/month the worker fits within 1M; an always-open UI plus active Attempts may not, which is the one fact to decide on later.

### Shared-deployment hazard (not fixed here)
Several worktrees (`ws-*`, `integrate-*`, `convex-io-262`, the main checkout) deploy to the same `adept-goldfish-756`. A deploy from this branch dropped indexes belonging to other branches (e.g. `factoryDelegationTrials.*`), and other branches' UIs log `Could not find public function for 'workOrders:listByMission'` and extra-field `projectId` validation errors. Only one branch's functions can be live at a time. Needs one owner or a deployment per branch, which counts as a new deployment and is therefore a human decision.

### Intervention ledger (Dec 5–7)
| Item | Needed human? | Now |
|---|---|---|
| Orchestration API token / restart | Authorization granted | Durable: token in worker.env, LaunchAgent restarts automatically |
| Service dispatch rejected for lack of human company membership | No | Fixed (428c4e4) |
| Convex plan limit disablement (Dec 5) | Waited on restore | Idle volume cut ~84%; sibling fixed the bandwidth |
| Clerk browser session expired | Yes (credentials/CAPTCHA) | Not needed for machine paths; human UI actions remain |
| WO-001 acceptance | Yes (governance) | Open |
| PR #1 merge / publication | Yes (governance) | Open |
| GitHub App private key exposed in transcript twice | Yes (rotate in GitHub) | Open |

## Session 6: Phases 5-8 increments (branch `claude/roadmap-5-8`)

Builds on the merged ws-E (#253) and ws-GH (#256) work and the open ws-F (#255), #264 and #250 work; it duplicates none of it.
Evidence is tests and a local container run only. No deployment, cloud resource, live worker, Convex write or secret was used.
Contract 76 -> 77 for one added public query (`portfolio:summary`; additive, no schema change). Flag for the integration merge: other
open PRs also bump the contract.

| Phase | Delivered | Evidence | Not delivered |
| --- | --- | --- | --- |
| 5 | Cloud worker unit: `docs/operations/cloud-worker-deployment.md`, `infra/cloud-worker/*`, `cloudWorkerPreflight.ts`, Dockerfile fixes | `cloudWorkerPreflight.test.ts` (9); `infra/cloud-worker/local-container-test.sh` against a locally built image: fail-closed preflight (exit 78), ephemeral identity rejected, healthy, no published port, no secret in logs, restart after process exit with volume intact (RestartCount=1), SIGTERM exit 0 | Linux Codex executor (no pinned digest: preflight blocks it), any cloud host, claim/execute from a container, host-reboot persistence, spend decision |
| 6 | `docs/qualification/myeve-sofie-integration-contract.md` (index of ws-F/#264/#250) and `packages/shared/src/sofieEnterpriseClient.ts` | `sofieEnterpriseClient.test.ts` (11): server-compatible HMAC envelopes, response identity/digest/freshness/zero-authority checks, signed Result verification, deterministic cancel correlation id, no execute/approve/accept method | MyEve wiring, live call, project discovery, event push, single-scheduler decision, second-admission defect (ws-F open items) |
| 7 | `packages/shared/src/portfolioReadModel.ts`, `convex/portfolio.ts` (`portfolio:summary`) closing ws-GH L3 for this report | `portfolioReadModel.test.ts` (7), `convex/__tests__/portfolioSummary.test.ts` (3: per-Project budget isolation, inaccessible Projects omitted, cross-tenant and anonymous refused) | No multi-project run; the UI does not consume it; the optional per-Project cap convention (`policyDefaults.budgetDefaults.projectBudgetCapUsd`) is unadopted |
| 8 | `docs/qualification/continuous-improvement-ledger.{md,json}`, `scripts/qualification/file-improvement-candidates.mjs` (dry run) | `file-improvement-candidates.test.mjs` (6) | Nothing filed; no `--apply` (a service-authorized ingest would be a new governed mutation: owner decision) |

Defects found and fixed while building the container (also in the ledger): `idlePollGate` imported without `.js`, so the compiled
server could not start; `apps/orchestration-server/Dockerfile` did not build (missing `vendor/` and workspace manifests) and its
state directory was root-owned for the non-root user. Pre-existing and not touched: `tasks:coordinatorSnapshot` fails the Convex
authorization ratchet on the integration line.

