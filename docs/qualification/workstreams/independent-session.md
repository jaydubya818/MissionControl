# Independent engineering session — coordination record

Companion to [autonomous-factory-roadmap.md](../autonomous-factory-roadmap.md). The **primary session** maintains
the consolidated roadmap; this file is the independent session's workstream record and handoff surface.
No secret values belong here. Started 2026-11-29 09:00 CT.

## Ownership (owner decision 2026-11-29)

| Resource | Owner |
| --- | --- |
| GitHub App creation/installation, helper `127.0.0.1:8765`, `jaydubya818/mc-qualification-todo` | Primary |
| Convex `adept-goldfish-756` configuration and records (Project, Repository, Factory Definition/Version, Execution Profile) | Primary |
| Mac worker config/admission, `~/.mission-control/qualification-20261128/**` | Primary |
| Mission submission, live dispatch, primary application delivery | Primary |
| Integration branch `integration/hosted-250-248-251`, final integration and merging | Primary |
| Workstreams C, D, E, F, G, H (below), their branches/worktrees and draft PRs | Independent session |

The independent session does not write to primary-owned resources, start workers, submit Missions, make live model
calls, deploy, or merge. Changes arrive as draft PRs against `codex/mission-control-transcript-qualification` for
the primary session to integrate.

## Workstreams

All branches start from `75e5a9b` (PR #251 head). Worktrees live under `~/MissionControl/.worktrees/`.

| WS | Scope | Branch / worktree | Status |
| --- | --- | --- | --- |
| C | Frozen to-do acceptance contract, independent browser verifier, evidence binding and staleness rejection | `ws/c-acceptance-verifier` → PR #257 | ready for primary binding (verified) |
| D | Lease recovery, idempotency, duplicate-execution protection, cancel/restart, recovery runbook, clean-repeat procedure | `ws/d-reliability-recovery` → PR #254 | ready for integration (verified) |
| E | Cloud worker prep: platform-bound runtime resolution, durability review, credential broker, qualification requirements | `ws/e-cloud-worker` → PR #253 | ready for integration (verified) |
| F | MyEve/Sofie contract gap matrix, testable MC-side integration fixes, Sofie E2E qualification plan | `ws/f-myeve-integration` (base PR #250 `756fb53`) → PR #255 | ready for integration (verified) |
| G+H | Project/repo/budget isolation tests, multi-project plan; governed-learning lifecycle tests, frozen eval workloads | `ws/gh-portfolio-learning` → PR #256 | ready for integration (verified); C2 needs owner acceptance |
| — | This record | `ws/coordination` | open |

## Reconciliation findings at handoff (read-only checks, 2026-11-29 ~09:00 CT)

| Finding | Evidence | For |
| --- | --- | --- |
| Roadmap "owner Clerk sign-in pending" is stale | `operators`: one active row, `bootstrapOwner:true`, Clerk | Primary (roadmap) |
| First worker launch failed closed as designed | `logs/worker.log`: `Execution repository is unavailable or not ready` from `resolveRepositoryScope`; repository `status: CONFIGURED`, `webhookStatus: MISSING`; admission requires `READY` | Primary |
| Remaining critical-path blocker | GitHub App not created; no `githubAppInstallations` / `githubAppSetupSessions` rows. Needs owner clicks on the helper page | Owner |
| `mc-qualification-todo/main` has no branch protection | `GET /repos/.../branches/main/protection` → 404 | Primary (repository protection item) |
| Repository record `dataClassification: PUBLIC` while the GitHub repo is private | `workspaceRepositories` row vs `gh repo view` | Primary |

## Independent verification by the principal (re-run on the Mac, 2026-11-29)

| PR | Commits | Re-run | Result |
| --- | --- | --- | --- |
| #253 (E) | `31bea08` `798eaad` `60d090b` | `codexExecutorAdapter.test.ts`; full orchestration-server vitest | 30/30; 863 passed, 11 skipped, 0 failed |
| #254 (D) | `60acd16` `1bf628a` `bae4eea` `043fa81` | `factoryAttemptWorker.test.ts`; `recoveryHardCases.test.ts` + helper tests | 41/41; 26/26 |
| #255 (F) | `f1f5eef` `8c66111` | `sofiePermitCancelAndStatus.test.ts`; `tsc -p convex` | 18/18; exit 0 |
| #257 (C) | `9590dd8` `d9bdc14` | `pnpm run test:todo-acceptance` (vitest + browser self-test) | 28/28; 17/17 self-test expectations incl. tampered-contract refusal and STALE/INVALID evidence rejection |
| #254 (D) pass 2 | `ef65b00` `b444f34` | `factoryAttemptWorker.test.ts`; `recoveryHardCases.test.ts` | 46 passed + 1 expected-fail; 19 passed + 1 expected-fail |
| #255 (F) pass 2 | `fd04040` | `sofiePermitAdmissionAuthority.test.ts` | 6/6 |
| #256 (G+H) UI fix | `29495e1` | `OperatorControlsModal.test.tsx` (NODE_ENV=test) | 2/2 |
| #256 (G+H) | `310e686` `86184eb` | isolation, budget, learning lifecycle, factoryLearning, operatorControls tests; `tsc -p convex` | 69/69; exit 0 |

All commits use the operator Git identity with no AI trailers. Diffs reviewed for scope; none touch primary-owned files.

### Second wave (owner-approved decisions), re-verified on the Mac

| PR | Commits | Change | Re-run |
| --- | --- | --- | --- |
| #254 (D) | `86c7711` `fc26c33` `eb813ce` `ad21041` | D-5 own-lease reclaim after lost claim response (same worker/session/lease/generation, unexpired, nothing ran; replay returns same lease; reclaim no longer rewrites the executor trace) | recovery + `ownLeaseReclaim` 48/48; worker 47/47; `tsc -p convex` 0 |
| #256 (G+H) | `c58b075` | Opt-in `MISSION_CONTROL_SERVICE_BINDINGS` (project/repository binding per service id; malformed → refuse all; unset → legacy) | 163/163; `tsc -p convex` 0 |
| #253 (E) | `a4bfb6f` `9520944` `44ae58a` | Per-platform Codex identity; remote-only startup via `CODEX_WORKER_REMOTE_ONLY_IMAGE_DIGEST` (exe.dev only); clock-skew readiness (>20 s or unmeasurable → not ready) | orchestration-server 876 passed, 11 skipped; tsc 0 |

## Integration notes for the primary session

- **#253 clock-skew readiness is fail-closed:** after integration a worker that cannot reach `GET <CONVEX_URL>/version` will not
  become ready. Convex still routes Attempts only to the darwin identity, so a Linux/remote-only worker starts but receives no
  work until the identity contract accepts it (contract change, not done).
- **#256 binding** is inert until `MISSION_CONTROL_SERVICE_BINDINGS` is set; the deployment still supports one service id/secret,
  so per-project secrets need multi-identity support first.
- **Cloud host:** owner approved one always-on Linux host; provisioning by the independent session was blocked by an execution
  safety check and not attempted another way. 5 billing-linked GCP projects exist, none dedicated to Mission Control; the exact
  create-project + budget commands are in `cloud-worker-qualification-requirements.md` (budgets alert only, they do not cap).


- **#254 changes live worker behaviour.** After SIGTERM/SIGINT mid-Attempt the worker no longer reports `CANCELED`; the lease
  expires and MC classifies the Attempt `LOST` (replacement required). Expect the interrupted Attempt to hold its slot up to
  120 s after a restart. Evidence-write failure now reports `FAILED`. Relevant before the recovery demonstration.
- **#255 bumps runtime contract 64→65** (two public actions). Renumber when folding into the contract-73 integration line.
- **#256 C1** refuses unscoped `operatorControls.setMode` outside anonymous demo mode. `OperatorControlsModal.tsx` still sends
  no `projectId` when no project is selected, so that path now errors under Clerk; the UI should hide or tenant-scope the
  global control. **C2** (only `PROMOTION_RECOMMENDED` candidates become Mission plans) is a behaviour change needing owner
  acceptance.
- **#257 acceptance contract** `contracts/todo-acceptance/v1` (34 criteria, digest
  `sha256:f49d0d49…7bcc`). Factory Version has no acceptance-contract field, so bind contract + verifier digests on the
  WorkOrder. No verifier implementation exists for check id `mc-todo-acceptance-browser/v1`: choose a reviewed verifier adapter
  running `verify.mjs` from the MC checkout, or run it independently and record evidence. Accept only when
  `check-evidence.mjs` exits 0 for the exact commit + artifact. The `verifier-selftest-fixture.html` is a verifier self-test
  only; it must never enter mc-qualification-todo or any factory workspace.
- **#254 pass 2** heartbeat now tolerates transport errors but stops at `confirmedFrom + lease − 2×heartbeat` (≤100 s of 120 s);
  MC rejection/cancel still stops at once. Assumes worker↔Convex clock skew < 20 s — record skew at worker start.
- **#253** adds no Linux digest. Computed Linux Codex 0.146.0 digests are recorded in its doc, unpinned until a Linux
  containment probe passes and the worker advertises a per-platform runtime identity.
- **Environment:** Desktop Commander shells on the Mac export `NODE_ENV=production`; `pnpm install` then skips devDependencies.
  Install with `NODE_ENV=development pnpm install --prod=false`.

## Open leads (not fixed; owners to triage)

- D: lost claim response → `LOST` after ~120 s instead of retryable (confirmed, `it.fails` kept; fix changes `claimInternal` authority); receipt stuck `RECEIVED` after side effect; one failed heartbeat aborts
  the Attempt; `deny` writes receipts before authentication; old process may run ≤20 s after operator cancel.
- E: Linux control worker cannot start with Codex enabled (`assertHarnessAdaptersReady`) even when Attempts run remotely;
  GitHub installation tokens not recorded in any grant table. Correction: exe.dev passed final blocker qualification 2026-08-20.
- F: WorkOrder supersession is denied at admission (proved; downgraded to notification parity). Duplicate ADMISSION receipt under
  a fresh command id is CONFIRMED, not fixed (needs coordinated MC + MyEve change; legitimate re-admit after policy change exists); poll-only progress; MyEve project fixed by env; MyEve keeps its own scheduler.
- G+H: one deployment-wide worker secret lets a worker act in any project (per-project credentials needed before
  multi-project qualification); Factory Version activation lacks a frozen-baseline comparison gate; one human can propose
  and approve the same change.

## Owner decisions — APPROVED 2026-11-29 10:08 CT

The owner approved all four batched decisions below and stated that pending governance approvals on this program are approved
(including WorkOrder `ys7mpyw2tahjfc536dbdznnhhd8k4ydn` "Implement the complete to-do application", `AWAITING_APPROVAL`).
Recording the approval in Mission Control remains the primary session's action through the canonical approval path.

### Observations on the primary run (read-only, 10:10 CT)

- Plan `m97j4af9…` APPROVED with **two** WorkOrders (implement whole app; independent validation). The roadmap milestone asks for
  dependency-aware decomposition and real agent assignments; a single monolithic implementation WorkOrder is weak evidence of
  factory planning. Consider whether the Factory Version's planner settings cap decomposition.
- A second Mission `ms7rky2v…` (DRAFT) and a planning run `m57rbnhy…` stuck `QUEUED` since ~09:24 look like a duplicate
  submission; close or cancel to keep the record clean.
- Bind the #257 acceptance contract digest on the validation WorkOrder before it runs.

### Decisions (batched)

1. Always-on Linux host for the control worker (provider, project, hard monthly cap); costs unknown. Recommended: one VM,
   Attempts on exe.dev. (#253)
2. Accept C2 promotion gate behaviour. (#256)
3. Allow same-session reclaim after a lost claim response (changes claim authority). (#254)
4. Per-project worker credentials before multi-project qualification. (#256 L1)

## Integration requirements

- Each workstream PR lists overlapping files with PR #248 / #250 / the integration branch.
- Workstream C's contract binds into the Factory Version / verification records only through the primary session.
- Workstream D recovery scenarios run against live workloads only by the primary session, after primary delivery.

## Log

- 09:00 — worktrees created, five workstream agents started.
- 09:35 — D, E, F, G+H delivered and independently re-verified; C in progress.
- 10:30 — second wave (D-5 reclaim, service binding, Linux worker prerequisites) delivered and verified.
- 09:50 — C delivered and verified; second passes on D, F, G+H verified. All six independent PRs (#252–#257) are draft, unmerged.
