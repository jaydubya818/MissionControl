# Clean-repeat plan: isolated second run of the to-do specification

Prepared for the primary session. **No Mission, deployment, repository or run was created to write this.** The
guard is `scripts/qualification/clean-repeat.mjs`; it only reads git and JSON files. It complements section 4 of
[recovery-runbook.md](recovery-runbook.md) (same-baseline reset) with an enforced check and an isolated-start
mode.

Rule enforced by the script: **do not inject the completed application into the repeat workspace.** The repeat
must produce its own plan, WorkOrders, assignments and implementation from the same specification, from a
workspace that provably holds none of run 1's result and does not share its base.

## 1. Sequence

| # | Step | Command or action | Gate |
| --- | --- | --- | --- |
| 1 | Run 1 accepted (independently verified) | n/a | Primary session |
| 2 | Freeze run 1 | `clean-repeat.mjs capture-run1 --repo owner/name --repo-root <run-1 checkout> --baseline <seed sha> --out run1.json`, then fill `missionId`, `planIds`, `workOrderIds`, `assignmentIds`, `attemptIds` and `interventions` (the drill ledger summary) from read-only Convex data | `appFiles` is the manifest of every file that differs from the seed tree |
| 3 | Create the repeat workspace out of band | A new repository and a new checkout directory containing only seed files (`README.md`, `LICENSE`, `.gitignore`, `.gitkeep`, `.gitattributes`; override with `--seed-allow`). Not a clone, fork or copy of run 1 | n/a |
| 4 | **Guard** | `clean-repeat.mjs check --run1 run1.json --repeat-root <checkout> --repeat-repo owner/name2` | Must print `CLEAN` (exit 0) before any repeat Mission exists. Re-run immediately before dispatch |
| 5 | Start the repeat through the same canonical intake, with the same specification text | Existing Mission/Project procedure (same as run 1); new Mission, new worker session | The primary session |
| 6 | Capture run 2 read-only | `npx convex data missions\|missionPlans\|workOrders\|missionAssignments\|workflowRuns` into `run2-capture.json` (`missionId`, `startedAt`, `repeatBaseSha`, `plans`, `workOrders`, `assignments`, `attempts`) | n/a |
| 7 | **Independence** | `clean-repeat.mjs independence --run1 run1.json --run2 run2-capture.json` | Must print `INDEPENDENT` |
| 8 | Interventions vs run 1 | `clean-repeat.mjs compare --run1 run1.json --run2 run2.json` | Reports `IMPROVED`, `SAME` or `REGRESSED`; target is zero unplanned interventions |

Use `--mode same-baseline` instead of the default `new-repo` only for the runbook-4.1 variant (same repository,
same baseline commit and tree); every other check still applies.

## 2. What `check` refuses (all pinned by `clean-repeat.test.mjs` against real git repositories)

| Check | Refuses when |
| --- | --- |
| `different-repository`, `different-base` (new-repo mode) | Same repository name, a remote that references run 1's repository, or a base commit equal to run 1's base or final commit |
| `not-run1-result` | Base commit or tree equals run 1's completed result |
| `no-prior-app-objects` | Run 1's final commit exists in the repeat's object store, or is an ancestor of HEAD (catches clones and fetches) |
| `empty-of-application` | Any tracked file outside the seed allow-list |
| `no-run1-content` | Any file whose path or blob hash matches run 1's application manifest (catches a renamed copy) |
| `clean-working-tree` | Any tracked, untracked or ignored change in `git status --porcelain --ignored` (catches an uncommitted or ignored `dist/` copy) |
| `single-worktree`, `shallow-history` | More than one worktree, or more than 3 commits (override `--max-commits`) |
| `not-run1-storage` | The repeat shares run 1's git directory or lives inside run 1's checkout |
| `run1-record`, `observed` | The run-1 record is incomplete or the checkout cannot be read: an unknown state is never `CLEAN` |

`independence` refuses a repeat that reuses the Mission, has a plan not at revision 1 or older than the start,
has WorkOrders, assignments or Attempts created before the repeat start or sharing any ID with run 1, retries a
run-1 Attempt, or whose Attempts are based on run 1's result.

## 3. Intervention comparison

Both runs record interventions with the drill ledger
([reliability-drill-runbook.md](reliability-drill-runbook.md) section 4), so the two counts use the same
definition. `compare` prints a table (`humanInterventions`, `requiredApprovals`, `supervisorRestarts`, and one
row per kind) with deltas, ready to paste into the qualification record. Planned approval gates are reported
separately and are not counted as interventions in either run.

## 4. Residual risk

- The guard proves the workspace and the recorded Convex IDs are independent. It cannot prove that the model
  produces an independent implementation; the evidence for that is the difference between the two applications'
  trees and the absence of any run-1 blob in the repeat's history (`no-run1-content`).
- Learning carry-over (`learningSignals`, `memoryConsolidations`, `factoryMemoryDocuments`) is not blocked by this
  script. Record what exists between the runs per recovery-runbook 4.2; none may contain application source.
- Step 3 is deliberately manual: creating the repository is outside this script's authority.
