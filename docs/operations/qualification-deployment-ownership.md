# Qualification deployment ownership

`adept-goldfish-756` (Convex dev deployment `mission-control-factory-qualification`) is a single shared hosted environment. Only one function/schema revision can be live, so deployments from divergent branches remove each other's indexes and functions and break every other session's UI and worker (observed 2026-12-05 to 2026-12-07).

## Rules
1. **One owner, recorded.** Exactly one session owns the live deployment and the active Mission, recorded in `$MC_QUALIFICATION_HOME/deploy-owner.json` (see "Ownership and handoff"). Nobody else runs `npx convex dev`, `convex dev --once` or `convex deploy` against it, and `scripts/qualification-convex-deploy.sh` refuses any session that is not the recorded owner.
2. **One canonical revision.** `integration/qualification-YYYYMMDD` is the integrated line: the hosted integration (`integration/hosted-250-248-251`, PR #259) plus the qualification line (`codex/mission-control-transcript-qualification`, PR #251) and any verified fix. Current: `integration/qualification-20261207`.
3. **One path.** Deploy only with `scripts/qualification-convex-deploy.sh` (integration branch, clean tree, HEAD pushed, typecheck, single-deployer lock, deploy log at `~/.mission-control/qualification-20261128/deploy-history.log`).
4. **Everyone else develops locally.** Use a local Convex deployment (`npx convex dev --local`) or unit tests plus branch builds. No new paid hosted deployment per branch.
5. **Merge, then deploy.** A branch reaches the shared deployment by being merged into the integration line, passing `tsc -p convex`, the Convex tests and the orchestration-server tests, then being deployed by the owner.
6. The orchestration server (LaunchAgent `com.missioncontrol.orchestration.qualification`) runs from the integration worktree `.worktrees/integrated-qualification`.

## Ownership and handoff

`scripts/qualification-ownership.mjs` (run with `MC_DEPLOY_SESSION=<stable session id>`) keeps the owner file and an append-only `ownership-history.log`:

- `status` shows the owner, minutes since last activity, whether it is stale (default 30 min, `MC_OWNER_STALE_MINUTES`) and whether the deploy lock is held.
- The owner's activity is recorded by `heartbeat` (the deploy script calls it after every deploy; call it when working long without deploying).
- `claim --takeover --reason "..."` takes ownership only when the owner is stale and no deploy lock is held, and records who it replaced. Record the takeover on the integration PR.
- `handoff --to <id> --note "..."` is the safe transfer: owner only, never while a deploy lock is held. The note is the continuation the next owner executes; it is shown by `status`.
- Before the first claim the owner is implicit (`qualification-session`), with its last activity taken from the mtime of `deploy-history.log`.
- The deploy script also refuses a revision that does not contain the last deployed revision, so a previous owner on a divergent branch cannot remove the live functions and indexes.

## Ownership decision record (2026-12-07)

The qualification session was silent from 10:22 PT (last deploy `b4ccca7`) to 11:44 PT, with two deploy requests on #269 unanswered. Jay authorized an explicit transfer to the MissionControl execution session if the owner was inactive (11:42 PT). The takeover attempt at 11:44 PT was refused by the stale-owner check because the qualification session deployed `dafba7a` at that moment; no transfer was recorded and it remains the owner. The authorization stands for the next time the owner is stale (`claim --takeover`).

## Reconciliation record (2026-12-07)
- Before: functions from `codex/mission-control-transcript-qualification` live; indexes such as `factoryDelegationTrials.*` and `enterprisePermit*` removed; other sessions' UIs failed with missing functions and extra-field validation errors.
- Integrated candidate: `integration/hosted-250-248-251` + `origin/codex/mission-control-transcript-qualification`; four conflicts (missions.ts, factory/configuration.ts, serviceDispatchAuthorization test, roadmap doc), all resolved; the hosted line already carried the service-dispatch fix.
- Defect found by deploying it: the hosted line wraps every Convex `action` in a human-identity guard (`AUTHENTICATED_PRINCIPAL_REQUIRED`). Signed service-command actions authenticate by HMAC envelope and carry no Convex identity, so the worker's planning claim, host report and sandbox reconcile failed. Fixed with `serviceCommandAction` (4639687); human-facing actions keep the guard. A regression test pins this.
- Verified: record counts identical before and after the deploy (missions 4, workOrders 7, workOrderRevisions 29, workflowRuns 42, verificationRuns 18, missionHandoffs 1, missionEvents 99, factoryDefinitionVersions 6, modelCatalog 4); `tsc -p convex` clean; 2730 Convex tests and 931 orchestration-server tests pass; worker service commands succeed after the deploy.
