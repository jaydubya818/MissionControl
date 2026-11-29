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
| C | Frozen to-do acceptance contract, independent browser verifier, evidence binding and staleness rejection | `ws/c-acceptance-verifier` | in progress |
| D | Lease recovery, idempotency, duplicate-execution protection, cancel/restart, recovery runbook, clean-repeat procedure | `ws/d-reliability-recovery` | in progress |
| E | Cloud worker prep: platform-bound runtime resolution, durability review, credential broker, qualification requirements | `ws/e-cloud-worker` | in progress |
| F | MyEve/Sofie contract gap matrix, testable MC-side integration fixes, Sofie E2E qualification plan | `ws/f-myeve-integration` (may re-base on PR #250) | in progress |
| G+H | Project/repo/budget isolation tests, multi-project plan; governed-learning lifecycle tests, frozen eval workloads | `ws/gh-portfolio-learning` | in progress |
| — | This record | `ws/coordination` | open |

## Reconciliation findings at handoff (read-only checks, 2026-11-29 ~09:00 CT)

| Finding | Evidence | For |
| --- | --- | --- |
| Roadmap "owner Clerk sign-in pending" is stale | `operators`: one active row, `bootstrapOwner:true`, Clerk | Primary (roadmap) |
| First worker launch failed closed as designed | `logs/worker.log`: `Execution repository is unavailable or not ready` from `resolveRepositoryScope`; repository `status: CONFIGURED`, `webhookStatus: MISSING`; admission requires `READY` | Primary |
| Remaining critical-path blocker | GitHub App not created; no `githubAppInstallations` / `githubAppSetupSessions` rows. Needs owner clicks on the helper page | Owner |
| `mc-qualification-todo/main` has no branch protection | `GET /repos/.../branches/main/protection` → 404 | Primary (repository protection item) |
| Repository record `dataClassification: PUBLIC` while the GitHub repo is private | `workspaceRepositories` row vs `gh repo view` | Primary |

## Integration requirements

- Each workstream PR lists overlapping files with PR #248 / #250 / the integration branch.
- Workstream C's contract binds into the Factory Version / verification records only through the primary session.
- Workstream D recovery scenarios run against live workloads only by the primary session, after primary delivery.

## Log

- 09:00 — worktrees created, five workstream agents started.
