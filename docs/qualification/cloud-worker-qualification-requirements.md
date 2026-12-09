# Cloud worker qualification requirements (Phase 5 preparation)

Workstream E, 2026-11-29. Base `75e5a9b` (contract 64). **Preparation only.**
No VM, sandbox, container, credential or paid resource was allocated; no live
canary ran. Phase 5 remains **NOT RUN**. Nothing here qualifies anything.

Update 2026-12-07: the deployable unit (container, preflight, identity and secret model, local container test) is in
`docs/operations/cloud-worker-deployment.md`; the Linux executor qualification below remains open.

Labels: **[source]** read in code at the base commit; **[test]** reproduced by a
test or command in this workstream; **[evidence]** an in-repo evidence record;
**[lead]** not verified.

## 1. Inventory of cloud and remote execution

| Component | Code | Classification | Evidence |
| --- | --- | --- | --- |
| Codex persistent worker, darwin-arm64 | `apps/orchestration-server/src/codexExecutorAdapter.ts` (`CODEX_PINNED_NATIVE_DIGESTS`), `scripts/factory-worker-launch.sh` | **Qualified locally** (Mac only) | Roadmap Phase 0 PASS; `CODEX_V1_RUNTIME_ARTIFACT` in `packages/workflow-engine/src/harnessManifests.ts` |
| Codex persistent worker, linux-x64 / linux-arm64 | same | **Not qualified: health UNAVAILABLE** | [test] `codexExecutorAdapter.test.ts` "Codex native runtime platform binding" |
| exe.dev Remote Sandbox (one disposable VM per Attempt) | `exeDevSandboxProvider.ts`, `remoteSandboxRuntime.ts`, `sandboxSupervisor.ts`, `standaloneRemoteSupervisorSource.ts`, `standaloneRestrictedSandboxBootstrapSource.ts`, `sandboxCredentials.ts`, `sandboxReconciler.ts`, `convexRemoteSandboxJournal.ts`, `infra/remote-sandbox/` | **Preview: qualified with limitations, qualification-only** | [evidence] `docs/testing/evidence/remote-sandbox-final-blocker-qualification-v1/` (`qualification-summary.json`: PASS 2026-08-20, canary + 3/3 first pass, image `ghcr.io/jaydubya818/mission-control-remote-sandbox@sha256:41a66f1d…8782b8`, `providerEnforced:false`, `qualificationOnly:true`, `globalPromotion:false`). Earlier HOLD records retained: `remote-sandbox-hardening-v1/`, `remote-sandbox-blocker-remediation-v1/` |
| Remote-sandbox admission | `convex/lib/sandboxProfileAdmission.ts` | Requires `qualificationOnly: true` and `PROVIDER_ENFORCEMENT_UNAVAILABLE` | [source] |
| Docker provider `factory/docker-offline/v1` | `dockerSandboxProvider.ts`, `convex/lib/dockerSandboxAdmission.ts`, `infra/docker-factory/` | **Offline-only and Mac-bound** (`dockerPath` = Docker Desktop app bundle; socket under `~/.docker`; "cannot issue inference requests") | [source]; [evidence] `full-repository-docker-2026-10-08/`, `large-repository-docker-2026-10-09/` |
| Isolated invocation (`LOCAL_CONTAINER`) | `isolatedInvocationAdapter.ts` | **Offline controls only**; `health()` is always UNAVAILABLE | [source] line 235 |
| Fake provider | `fakeSandboxProvider.ts` | Test-only | [source] |
| OpenSandbox | none | No code | [source] (no match in `apps/`, `convex/`) |
| Sandbox profiles | `factorySandboxProfiles` (`convex/schema.ts`) | provider `EXE_DEV`/`FAKE`/`DOCKER`/`LOCAL_CONTAINER`; `admissionState` `QUALIFICATION_ONLY`/`PRODUCTION_PILOT_ELIGIBLE`/`OFFLINE_ELIGIBLE` | [source] |
| Execution profiles | `factoryExecutionProfiles` | `executionBackend` `persistent-worker`/`remote-sandbox`/`isolated-container`; `harnessRuntimeArtifact` has **no platform field** (platform is bound only through `executableSha256`) | [source] |
| Allocations and grants | `sandboxAllocations`, `sandboxCredentialGrants` | Per-Attempt resource lifecycle (incl. `ORPHANED`, teardown receipt, `providerCostUsd`); per-Attempt OpenRouter key with `maxCostUsd` and revocation states | [source] |
| Accounting journal | `accountingDeliveryJournal.ts`, `accountingDeliveryRuntime.ts` | **Local filesystem only** (`MISSION_CONTROL_ACCOUNTING_JOURNAL_DIR`); a durable worker refuses to start without it (`ACCOUNTING_JOURNAL_REQUIRED`, `index.ts`) | [source] |
| Artifact storage | Convex `runArtifacts`, `qcArtifacts` (Convex file storage); remote result bundles via `sandboxResultBundle.ts` + `convexRemoteSandboxJournal.ts` | Control-plane durable; worker-side bundle handling | [source]; depth [lead] |

### Corrections to the roadmap's Phase 5 summary

- The summary said exe.dev was "certified with limitations (2026-08-17)" and
  "Hardening v1 HOLD … image identity did not match". A later in-repo record,
  `remote-sandbox-final-blocker-qualification-v1` (2026-08-20), shows the
  image-identity and 3/3 live gates **passing**. It stays qualification-only,
  provider egress is still unavailable, and nothing was promoted globally.
- "Codex via ephemeral `npx`" is superseded: the qualified image installs Codex
  at build time and has no npm/npx (`infra/remote-sandbox/Dockerfile`).
- Docker "NOT_QUALIFIED" is not a status in code; the accurate classification is
  offline-only and Mac-bound.
- The exe.dev path still runs its **control loop on the worker host (the Mac)**:
  `index.ts` enables the `remote-sandbox` backend only when the host has
  `CODEX_WORKER_REMOTE_SANDBOX_ENABLED`, `EXEDEV_IDENTITY_FILE` and
  `OPENROUTER_MANAGEMENT_API_KEY`. Remote Attempts do not make the factory
  Mac-independent.

## 2. Platform-bound Codex runtime (change in this workstream)

`codexExecutorAdapter.ts`:

- `CODEX_PINNED_NATIVE_DIGESTS` is keyed by Codex CLI version, then exact
  `${platform}-${arch}`. It holds one entry: `0.146.0` → `darwin-arm64`. A test
  pins that exact table, so adding a platform is a deliberate, reviewed change.
- `codexNativeExecutable(wrapper, target)` resolves the binary the
  `@openai/codex` npm wrapper actually launches on darwin-arm64, linux-x64 and
  linux-arm64, in Node's lookup order (nearest `node_modules` first, so nested
  before hoisted). No installed platform package → `null` → no digest →
  UNAVAILABLE. Unsupported platform → the wrapper itself is hashed and can never
  match a pin.
- `health()` uses the injected digest resolver and host target. A host whose
  platform has no entry is UNAVAILABLE even if its binary hashes to the Mac
  digest. Tests cover linux-x64, linux-arm64 and darwin-x64.
- `prepare()` is unchanged: it still requires the frozen
  `CODEX_V1_RUNTIME_ARTIFACT` digest (darwin-arm64). A Linux binary cannot
  satisfy it, and its runtime-artifact digest differs from the Mac one, so a
  Mac-qualified Execution Profile or Factory Version binding cannot admit it
  (test: "binds admission to the platform executable").

Defect fixed [test]: the qualified Mac install
(`~/.mission-control/codex-0.146.0`) uses npm's hoisted layout
(`node_modules/@openai/codex-darwin-arm64`). The old resolver looked only for a
nested copy (`node_modules/@openai/codex/node_modules/...`), which does not
exist there, so pointing `CODEX_EXECUTABLE` at that install's wrapper (or its
`node_modules/.bin/codex`) reported UNAVAILABLE for the correct binary. The
launcher avoided this by pointing at the native binary directly. Now
the wrapper resolves to the hoisted binary, which hashes to the pinned
`ae1d3ffe…3da02`. Fail-closed before and after; no gate was relaxed.
Reproduced on the Mac with `TMPDIR=$(getconf DARWIN_USER_TEMP_DIR)` against
`~/.mission-control/codex-0.146.0/node_modules/.bin/codex`: base-commit adapter
`health()` → UNAVAILABLE ("does not match the evaluated platform digest"); this
branch → READY (version, digest and the unchanged containment probe all pass).

## 3. Linux Codex 0.146.0 native digests: computed, NOT admitted

| Platform | npm artifact | Integrity (sha512) matches | Native binary sha256 |
| --- | --- | --- | --- |
| linux-x64 | `@openai/codex@0.146.0-linux-x64` → `vendor/x86_64-unknown-linux-musl/bin/codex` | `infra/remote-sandbox/package-lock.json` line 89 | `2e863156ed35ecc5253b1e2f907a9143077b9f7cb51942070c61996471ff6e04` |
| linux-arm64 | `@openai/codex@0.146.0-linux-arm64` → `vendor/aarch64-unknown-linux-musl/bin/codex` | same file, line 72 | `cb5e8cb8a333a408ce6adbe0d4fad1845c69772c2216af7c1f88c98a11460dc6` |

Method (run in an isolated scratch directory, nothing executed from the
artifact): download the two tarballs from `registry.npmjs.org`; compare
`sha512-` + base64(`openssl dgst -sha512 -binary`) with the lockfile
`integrity`; extract only `package/vendor/*/bin/codex`; `sha256sum`. The
linux-x64 value independently equals `codexBinarySha256` recorded by the image
qualification (`remote-sandbox-final-blocker-qualification-v1/qualification-summary.json`).
No arm64 execution evidence exists.

Why neither is added to `CODEX_PINNED_NATIVE_DIGESTS`:

1. No Linux containment-probe pass (`verifyWorkspacePermissionProfile`) for a
   persistent-worker host exists.
2. The worker now advertises a per-platform identity (follow-up below), but
   Convex still knows only the darwin worker-host identity. Before any Linux
   admission: a Convex-side identity for that platform, a new Execution
   Profile, and a new Factory Version binding.
3. Adding a host platform to admission is an owner decision (section 6).

### Follow-up (commits `a4bfb6f`, `9520944`): identity, remote-only startup, clock skew

- **Per-platform identity.** `capabilities().runtimeArtifact` is now
  `codexHostRuntimeArtifact(host)`: darwin-arm64 → the frozen
  `CODEX_V1_RUNTIME_ARTIFACT`; linux-x64/arm64 → the same identity with that
  platform's verified digest (section 3); any other platform throws. A Linux
  worker never advertises the darwin identity. Listing a platform digest admits
  nothing: `prepare()` requires the host's own entry in
  `CODEX_PINNED_NATIVE_DIGESTS` (darwin-arm64 only), so Mac evidence on Linux
  and the Linux binary itself are both refused for local execution.
- **Remote-only Codex.** `CODEX_WORKER_REMOTE_ONLY_IMAGE_DIGEST=sha256:…`
  builds Codex with `executionBackends: ["remote-sandbox"]` and a
  `CONTAINER_IMAGE` identity naming that image. `prepare()` refuses all local
  execution. The registry accepts exactly this narrowing (remote-sandbox only,
  container-image identity, manifest admits remote-sandbox) and still rejects
  every other mismatch. The setting is a configuration error unless the Codex
  worker and the exe.dev remote backend are both enabled.
- **Startup admission** (`harnessStartupReadiness.ts`, used by
  `assertHarnessAdaptersReady`): a remote-only registration needs the worker's
  remote-sandbox backend instead of local health. **Every adapter that can run
  locally still needs `health()` READY.** A registration that declares
  remote-sandbox but carries an executable identity counts as local.
- **Clock skew** (`controlPlaneClock.ts`): at startup the worker GETs
  `<CONVEX_URL>/version` and compares the midpoint of its own clock with the
  HTTP `Date` header (±500 ms resolution, plus half the round trip).
  Readiness fails with `CONTROL_PLANE_CLOCK_SKEW_EXCEEDED` when
  |skew| + uncertainty > 20 s, and with `CONTROL_PLANE_CLOCK_UNVERIFIED` when
  there is no or an invalid Date header, a probe error, or uncertainty above 5 s.
  The measurement appears in `/ready` as `controlPlaneClock`. This is a
  read-only HTTP GET, not a Convex function call.

**Remaining dispatch gap [source]:** Convex eligibility
(`convex/lib/factoryWorkerRuntime.ts`, `worker-runtime-artifact-mismatch`)
requires the worker's executor runtime artifact to equal the known
worker-host executable (`resolveHarnessAdapterRuntimeArtifact`, darwin identity),
even for remote-sandbox runs. A Linux worker, whether local identity or
remote-only, can now start, but Convex will not route Attempts to it. That is
correct and fails closed. Closing it requires a Convex-side admission for a
per-platform or remote-only worker identity, which is a contract change. Not
done here.

## 4. State that lives only on the Mac today

| State | Today | Source | Requirement for a cloud worker |
| --- | --- | --- | --- |
| Worker service identity (`MISSION_CONTROL_SERVICE_ID`, `…_COMMAND_SECRET`) | mode-600 env file under `~/.mission-control/qualification-20261128/`, loaded by `scripts/factory-worker-launch.sh` | launcher | Injected at start from a secret manager. Use a **separate identity per worker host** so revoking one host does not stop the other. Never baked into an image |
| Accounting journal (`MISSION_CONTROL_ACCOUNTING_JOURNAL_DIR`) | local directory; fsync'd intents/observations/acks; ancestors must be owned by root or the worker uid and not group/world-writable; scope = backend URL + project + repository | `accountingDeliveryJournal.ts`, `accountingDeliveryRuntime.ts` | Persistent block volume that survives restart and reattaches to the replacement worker with the same uid. Exactly one live worker per journal scope. Losing it loses unacknowledged usage observations (liability gap) |
| Checkout root (`CODEX_WORKER_CHECKOUT_ROOT`) | local worktrees; local candidate recovery (`transferFactoryRecoveryWorkspace`) is same-host | `factoryAttemptWorker.ts` | Persistent volume **or** an accepted rule that after host loss, recovery uses only pushed or published candidates (reconciliation path `reconcilePublishedPullRequest` exists) |
| Codex runtime | `~/.mission-control/codex-0.146.0` (npm install) | launcher | Baked into a digest-bound image; per-platform pin (section 3) |
| Temp directory | macOS per-user `TMPDIR` (the probe fails under `/tmp`) | launcher, readiness diagnostic | Linux: a private temp directory outside Codex's `:minimal` read set. Whether the probe passes under Linux `/tmp` is a [lead] |
| GitHub App private key (`GITHUB_APP_PRIVATE_KEY` / `_FILE`) | long-lived on the worker host; mints installation tokens per publication, scoped to one `repository_ids` entry | `githubAppRuntime.ts`, `factoryAttemptWorker.ts` `publicationInstallationToken` | Move to a broker (below). Issued installation tokens are not recorded in a grant table today [lead] |
| exe.dev SSH identity (`EXEDEV_IDENTITY_FILE`), `OPENROUTER_MANAGEMENT_API_KEY` | long-lived on the worker host | `index.ts`, `exeDevSandboxProvider.ts`, `sandboxCredentials.ts` | Broker; per-Attempt OpenRouter keys are already recorded in `sandboxCredentialGrants` with `maxCostUsd` and revocation |
| Codex model auth for persistent Codex | `codex-chatgpt-auth` route is admitted; credential location on the Mac not inspected [lead] | `codexExecutorAdapter.ts` route list | A cloud worker needs an API route with an attempt- or worker-scoped key; a personal interactive login must not be copied to a server |
| Logs | worker process stdout/stderr on the Mac; run events in Convex | launcher | Off-host log sink with retention; Convex stays authoritative for state |
| Owner UI session | browser (Clerk) | roadmap | Not needed by workers (HMAC per command) |

### Credential broker

Today the worker host holds three long-lived roots (GitHub App key, OpenRouter
management key, exe.dev identity) and mints short-lived credentials from them.
Recommended target, for owner review and not implemented:

- The control worker keeps only its HMAC service identity.
- A broker holds the roots and mints per-Attempt credentials bound to the Attempt
  lease: a GitHub installation token for one repository with the shortest
  practical expiry, an OpenRouter key with `maxCostUsd` and revocation on the
  terminal state, and exe.dev allocation. Each issuance is recorded (extend the
  `sandboxCredentialGrants` pattern to GitHub tokens).
- Placement options: a Convex action with the roots in the deployment
  environment (no new host, but the roots then live with the control plane), or
  a separate small broker service (another host to qualify). This is a design
  decision, not made here.

## 5. Qualification requirements for an always-on cloud worker

Each item needs fresh evidence on the actual host. Mac evidence never counts.

| # | Requirement | Pass evidence |
| --- | --- | --- |
| R1 | **Runtime artifact**: worker container image pinned by digest (linux/amd64 or arm64, one platform), Node and Codex versions pinned, SPDX SBOM, SLSA provenance attestation, 0 Critical / 0 High unsuppressed (pattern: `infra/remote-sandbox` + `.github/workflows/remote-sandbox-image.yml`) | Registry digest = locally qualified image ID; SBOM, scan and attestation digests recorded; provider-reported image identity compared at startup |
| R2 | **Per-platform Codex identity**: entry in `CODEX_PINNED_NATIVE_DIGESTS` for that exact platform, computed from a provenance-verified artifact (section 3 method); per-platform runtime artifact identity; new Execution Profile and Factory Version binding | Code review + tests; `health()` READY on the host; a Mac binding does not match the Linux worker |
| R3 | **Linux containment probe**: `verifyWorkspacePermissionProfile` passes as the worker uid inside the image (Codex ships `codex-resources/bwrap`; container user-namespace/seccomp support is a [lead]) | `factory:readiness --json` `codex-runtime` PASS on the host; negatives: outside file unreadable, workspace write denied, network denied |
| R4 | **Egress policy**: provider-enforced deny by default; allowlist only the Convex deployment, GitHub API/git, and the admitted model endpoint. Guest nftables counts only as defense in depth | From worker uid and Attempt uid: arbitrary public, RFC1918, link-local/metadata, and unauthorized DNS blocked; allowlisted endpoints reachable |
| R5 | **Accounting persistence**: journal on a persistent volume (section 4) | Kill -9 between capture and acknowledgement; after restart the pending observation is delivered once (duplicate flag on replay), no `INCOMPLETE` slot remains |
| R6 | **Recovery on worker restart**: lease expiry, fencing and reclaim; reconciled publication; sandbox allocations reconciled | Lease generation increments, the old lease is fenced, one recovery event, no duplicate PR, no `ORPHANED` allocation, zero residual provider inventory |
| R7 | **Credentials**: no long-lived secret in the image; per-host service identity; per-Attempt brokered tokens | Image secret scan clean; issuance and revocation records per Attempt; revoked credential rejected within the qualified bound |
| R8 | **Observability**: off-host logs, heartbeats from the cloud `hostId` | Log sink retention verified; heartbeat age under `FACTORY_WORKER_HEARTBEAT_MAX_AGE_MS` |

### Exact evidence per independence scenario

Run the same canonical Mission through intake to verified, published candidate.
Record a UTC window per scenario; each needs all listed items.

| Scenario | Evidence required |
| --- | --- |
| **Mac offline** | Mac powered off or disconnected for the whole window (owner attestation plus Mac power/network log covering it); every worker heartbeat and run event in the window carries the cloud `hostId`; none from the Mac `hostId`; run reaches its terminal state inside the window |
| **Claude/Codex disconnected** | No interactive Claude Code or Codex session connected to the repo, worker or control plane in the window (intervention ledger: none); every commit on the candidate branch authored by the factory identity; the only model calls are the worker's admitted route, matched to accounting journal entries |
| **Browser closed** | No owner/operator UI session in the window; Convex shows no operator-authored mutation for the run in the window (all transitions by the service identity or scheduler) |
| **MyEve disconnected** | No MyEve service-command receipts (`serviceCommandReceipts` for MyEve's `serviceId`) in the window; run completes; afterwards, MyEve reconciles from durable state without duplicate work |
| **Worker restart** | Worker killed (SIGKILL) mid-Attempt and the container/VM restarted; R5 and R6 evidence; the Attempt resumes or is retried by the factory with a recorded recovery classification; no human action between kill and terminal state |

## 6. Hosting options

Prices are not estimated here. "Unknown" means no quote or bill exists in the
repo or was obtained in this workstream.

| Option | Fit | Evidence | Cost status |
| --- | --- | --- | --- |
| A. exe.dev VM per Attempt (existing) | Attempt execution only; its control loop is still on the worker host | section 1 | **Unknown**: every live record has `providerCostUsd: null`; account plan not recorded in repo |
| B. One always-on Linux VM (e.g. GCP Compute Engine) for the control worker; Attempts on A | Full VM gives user namespaces for the Codex probe and a persistent disk for the journal and checkouts | gcloud is authenticated on the Mac; 7 projects visible, 5 billing-linked, none dedicated (below) | **Unknown**: no dedicated project, quote or budget |
| C. Managed container platform (Cloud Run, Fly, Railway) | Weak fit: long-running worker, persistent volume, and nested sandboxing all required | Fly CLI absent, Railway not authorized (roadmap, [lead]) | **Unknown** |
| D. Long-lived exe.dev VM as the control worker | Reuses an existing account | No evidence for long-lived exe.dev VMs, uptime, or persistent disk | **Unknown** |
| E. Mac under launchd | Bridge only; does not satisfy Phase 5 | Phase 2 path | **Known: no new provider spend** |
| Vercel functions | Not suitable for long-running execution | none | n/a |

**Single owner decision needed:** choose and fund one always-on Linux host for
the control worker: provider, account/project, and a monthly spend cap.
Recommended: B with Attempts on A. The decision also authorizes (in that order,
each still gated) building the worker image (R1), adding that platform's Codex
pin and runtime identity (R2), and one live canary. Until then Phase 5 stays NOT
RUN.

### GCP projects visible to the Mac's gcloud (read-only discovery, 2026-11-29)

Ran `gcloud projects list` and `gcloud billing projects describe <id>`. I
recorded only names and whether billing is enabled; billing account IDs are not
recorded. Nothing was created or changed.

| Project ID | Name | Billing enabled |
| --- | --- | --- |
| `flatratepa-staging` | flatratepa-staging | yes |
| `relay-local-qualification` | Relay Local Qualification | yes |
| `hermes-workspace-493120` | Hermes Workspace | yes |
| `gen-lang-client-0426693890` | Gemini Project | yes |
| `gen-lang-client-0702557355` | Gemini API | yes |
| `flatratepa-production` | FlatRatePA Production | no |
| `fairhome-backups` | Fairhome Backups | no |

None of these is dedicated to Mission Control. Each billing-linked project
belongs to another product, and reusing one would mix IAM, quotas, budgets and
incident blast radius. **Recommendation: a new dedicated project** linked to an
existing billing account.

### Exact provisioning step (owner-authorized; NOT executed)

Values in `<…>` are the owner's decision. GCP budgets **alert**; they do not
stop spend by themselves. A true hard stop needs a budget Pub/Sub notification
wired to disable billing, a separate reviewed step.

```sh
gcloud projects create mission-control-worker --name="Mission Control Worker"
gcloud billing projects link mission-control-worker --billing-account=<BILLING_ACCOUNT_ID>
gcloud billing budgets create --billing-account=<BILLING_ACCOUNT_ID> \
  --display-name="mission-control-worker monthly cap" --budget-amount=<MONTHLY_CAP>USD \
  --filter-projects=projects/mission-control-worker \
  --threshold-rule=percent=0.5 --threshold-rule=percent=0.9 --threshold-rule=percent=1.0
gcloud services enable compute.googleapis.com --project=mission-control-worker
# Then, only after R1 (image) exists: one VM with a persistent data disk for the
# accounting journal and checkouts, no public ingress, egress per R4.
```

Cost status for every line above: **unknown** (no quote obtained).
