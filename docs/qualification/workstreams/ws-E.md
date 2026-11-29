# Workstream E — Always-on cloud execution (Phase 5 preparation)

Branch `ws/e-cloud-worker`, base `75e5a9b` (contract 64). Preparation only:
nothing was allocated, provisioned, deployed or run live. Phase 5 remains
**NOT RUN**. Full detail: [cloud worker qualification requirements](../cloud-worker-qualification-requirements.md).

## Changes

| Commit | Change |
| --- | --- |
| `31bea08` | `codexExecutorAdapter.ts`: platform+version digest table, platform-aware native resolver (darwin-arm64, linux-x64, linux-arm64; Node lookup order), `health()` uses the injected resolver and host target. 7 new tests |
| `798eaad` | `docs/qualification/cloud-worker-qualification-requirements.md` |
| `60d090b` | this record (first version) |
| `a4bfb6f` | Follow-up: per-platform Codex runtime identity; remote-only Codex (`CODEX_WORKER_REMOTE_ONLY_IMAGE_DIGEST`) with startup admission (`harnessStartupReadiness.ts`); one permitted registry narrowing (remote-sandbox only + container-image identity); clock-skew readiness (`controlPlaneClock.ts`, fail above 20 s incl. uncertainty, `/ready.controlPlaneClock`) |
| `9520944` | Tests: the simulated Mac worker in `factoryAttemptWorker.test.ts` declares darwin-arm64, so Linux CI keeps exercising the admitted path |
| this commit | doc and record update: GCP read-only discovery and the exact provisioning step |

No runtime contract, schema or Convex function changed. No gate was relaxed:
local health stays mandatory for every locally capable adapter, and local
execution still requires the host's own admitted pin.

## Follow-up verification

- RED first: new tests failed before implementation (codex 3, startup-readiness
  and clock suites missing modules, composition 1; the startup suite also hit the
  registry's strict backend rule).
- Mac (darwin-arm64): full orchestration-server suite, 876 passed, 11 skipped,
  0 failed. `tsc --noEmit` exit 0.
- Linux (x64 container, same commit): 834 passed, 42 failed, 11 skipped. The 42
  failures are the same as on this branch's earlier head in that environment
  (Fab is macOS-only; local-repository and git tests are environment-specific).
  **0 new failures.** Before the darwin-host test fix, 21 Codex worker tests
  failed on Linux, which showed the darwin identity is no longer advertised there.
- GCP: `gcloud projects list` and `gcloud billing projects describe` only.
  Nothing was created; billing account IDs were not recorded.

## Remaining dispatch gap (lead, from source)

Convex eligibility requires the worker's executor runtime artifact to equal the
known darwin worker-host executable identity, even for remote-sandbox runs.
A Linux worker can now start but will not receive Attempts until a Convex-side
per-platform or remote-only identity is admitted (a contract change).

## CONFIRMED

1. **Fixed (availability, fail-closed):** the old native resolver only looked for
   a nested platform package. The qualified Mac install
   `~/.mission-control/codex-0.146.0` is hoisted, so pointing `CODEX_EXECUTABLE`
   at its npm wrapper or `.bin/codex` gave UNAVAILABLE for the correct binary.
   Reproduced: base-commit `health()` UNAVAILABLE, this branch READY (unchanged
   containment probe passes), with `TMPDIR` set to the macOS per-user dir.
2. **A Linux host stays UNAVAILABLE:** no Linux digest is pinned. Tests show a
   linux-x64, linux-arm64 or darwin-x64 host is UNAVAILABLE even when its binary
   hashes to the Mac digest. The table is pinned by test.
3. **Admission is platform-bound** through the runtime-artifact digest: a Linux
   Codex artifact has a different digest and `prepare()` rejects it before the
   runner starts (test; already enforced, no fix needed).
4. **Linux Codex 0.146.0 digests computed, not admitted:** x64
   `2e863156…ff6e04` (equals the image qualification record), arm64
   `cb5e8cb8…460dc6`; both tarballs matched the in-repo lockfile sha512.
   Not added (reasons in the requirements doc, section 3).
5. **Roadmap correction:** exe.dev passed its final blocker qualification on
   2026-08-20 (canary + 3/3, digest-pinned image), superseding the HOLD summary.
   It remains qualification-only with no provider egress enforcement, and its
   control loop still runs on the worker host.

## LEADS (not verified)

- (Addressed in `a4bfb6f`) Previously, a Linux control worker could not start
  with Codex enabled even for exe.dev-only Attempts, and `capabilities()`
  advertised the darwin identity on every host. Remote-only mode and
  per-platform identity now cover both. The Convex dispatch gap above remains.
- Whether the containment probe passes under Linux `/tmp` or in containers
  without user namespaces.
- GitHub installation tokens are minted per publication but not recorded in a
  grant table.
- Location of the persistent Codex model credential on the Mac (not inspected).
- Digest covers the native binary only, not the npm wrapper or `node` that
  launches it (pre-existing).

## Evidence

- `npx vitest run src/__tests__/codexExecutorAdapter.test.ts` (orchestration-server):
  before implementation 6 failed / 24 passed; after 30/30 passed.
- Full orchestration-server `npx vitest run`: 68 files passed, 3 skipped;
  863 passed, 11 skipped, 0 failed.
- `npx tsc --noEmit -p apps/orchestration-server`: exit 0.
- `pnpm run docs:factory-check`: PASS. `pnpm run security:secrets`: PASS.
  `git diff --check`: clean.

## Blockers and the owner decision

Choose and fund one always-on Linux host for the control worker (provider,
project, hard monthly cap). Recommended: one VM, with Attempts on exe.dev. All
hosting costs are **unknown** (none recorded; exe.dev live records show
`providerCostUsd: null`).

## Next actions (after the decision)

1. Per-platform Codex runtime artifact identity, then add the Linux pin with tests.
2. Worker image (R1) with SBOM, provenance and vulnerability gate.
3. Linux containment probe and egress evidence on the chosen host (R3, R4).
4. Journal/restart/recovery evidence (R5, R6), then the five independence scenarios.

## Dependencies on the primary session

None for this branch. Integration: touches only `codexExecutorAdapter.ts` and
its test. The constructor gained an optional 4th parameter; existing callers and
`scripts/factory-worker-launch.sh` are unaffected. The Mac launcher's direct
native-binary default still works.
