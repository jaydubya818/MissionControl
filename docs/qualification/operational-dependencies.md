# Operational dependencies: what runs on the Mac today, and what survives what

Date: 2026-12-07. Method: read-only inspection of the Mac (LaunchAgent plist, launcher script, `launchctl`, `pmset`,
`fdesetup`, env-file variable **names**, `/ready`) plus the integration-branch source. No credential value was read or
printed; no live process, LaunchAgent or `.worktrees/integrated-qualification` file was touched.
Directive (Jay): Claude Desktop and Mac connectivity must stop being an operational dependency, using only existing
authorized infrastructure and budgets, with no new credential system or paid commitment.

## 1. The live worker, exactly

| Item | Value (source) |
| --- | --- |
| LaunchAgent | `~/Library/LaunchAgents/com.missioncontrol.orchestration.qualification.plist` (user domain, not a LaunchDaemon) |
| Keys | `RunAtLoad=true`, `KeepAlive=true`, `ThrottleInterval=30`, `NODE_ENV=production`, stdout and stderr to `~/.mission-control/qualification-20261128/logs/worker.log` |
| Command | `scripts/factory-worker-launch.sh pnpm --filter @mission-control/orchestration-server dev` |
| `dev` script | `tsx watch src/index.ts` (apps/orchestration-server/package.json) |
| Working directory | `/Users/jaywest/MissionControl/.worktrees/integrated-qualification` |
| Launcher | sources the mode-600 `~/.mission-control/qualification-20261128/worker.env`, sets a per-user `TMPDIR`, pins the Codex build under `~/.mission-control/codex-0.146.0` |
| Process tree | one Node process hosts: coordinator tick loop, factory Attempt worker, mission planning worker, validator-handoff dispatcher, host reporter, accounting delivery runtime, HTTP API on loopback `:4100` |
| Observed 2026-12-07 | `launchctl` lists it running; `/ready` = READY (backend, configuration, accounting, factoryExecution), control-plane clock skew -242 ms. A 14:36 PST network blip logged `Poll failed: fetch failed` and the worker recovered with no restart |

Three properties of this setup matter more than the process list:

1. **`tsx watch` restarts the worker whenever a file it imports changes in `.worktrees/integrated-qualification`**
   (a `git checkout`, `merge`, `rebase`, `pull`, or any editor save there). A restart sends SIGTERM semantics through
   `stop()`, which aborts the running Attempt (`factoryAttemptWorker.ts` `stop()` aborts every active controller). The
   Attempt is not resumed; the control plane reclaims it after the 120 s lease expires. The watcher turns every
   worktree edit into a possible mid-Attempt interruption. Fix (operator step, not done here because the LaunchAgent is
   off limits): run the same command without `watch` (`pnpm exec tsx src/index.ts`, or build and use `pnpm start`), and
   move the worktree update to a deliberate stop/start.
2. **It is a per-user LaunchAgent and FileVault is on with no `autoLoginUser`.** After a reboot the agent does not
   start until a person unlocks the disk and logs in. A powered-off or rebooted Mac therefore stops the factory until a
   human is at the keyboard.
3. **The Mac is being kept awake by other processes.** `pmset -g` reports `sleep 1` (minutes) with "sleep prevented by
   powerd, caffeinate x4, Claude". If those assertions go away (the Claude desktop app quits, the caffeinate jobs end)
   the Mac idles to sleep after one minute and the worker stops polling. `womp 1` (wake for network access) and
   `powernap 1` do not run a Node process in sleep. So today the Claude desktop app is one of the things holding the
   worker awake. That is the single most direct Claude Desktop dependency found.

## 2. Dependency table

Columns answer the three questions: does it survive a Mac reboot, does it need the Mac awake, does it need a desktop app.
"Human" means a person must act. All Mac paths are under `~/.mission-control/qualification-20261128/` unless shown.

| # | Component | Where it runs | Survives Mac reboot | Needs Mac awake | Needs a desktop app | Notes and evidence |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Worker process (LaunchAgent + `tsx watch`) | Mac | **No**: human login after FileVault unlock | Yes | Held awake today by Claude + `caffeinate` | Section 1. Restarts on crash (KeepAlive, 30 s throttle) and on worktree file change |
| 2 | Factory Attempt worker (claims `attempts.claim`, renews lease, runs Codex, publishes) | Mac, in process | No (as #1) | Yes | No | Lease 120 s renewed every 20 s; SIGTERM or crash leaves the lease to expire; no in-place resume |
| 3 | Codex executor | Mac child process | No (as #1) | Yes | No | Pinned `~/.mission-control/codex-0.146.0` darwin-arm64 only (`CODEX_PINNED_NATIVE_DIGESTS`). Model route `codex-chatgpt-auth` uses a ChatGPT login stored under `~/.codex` (location and refresh not inspected): a personal interactive login, not Claude Desktop |
| 4 | Mission planning worker | Mac, in process | No | Yes | No | Same claim/lease loop (`planning.claim`), needs the same Codex harness |
| 5 | Validator-handoff dispatcher | Mac, in process | No | Yes | No | Needs only HMAC signed commands plus network; it also calls `factoryAttemptWorker.wake()`. Could run elsewhere in principle; the verification it triggers still runs on #2 |
| 6 | Host reporter and heartbeat (`hosts.report`, 300 s) | Mac, in process | No | Yes | No | Host id `jays-macbook-pro-qualification`; heartbeat age is how the control plane decides the worker is gone |
| 7 | Accounting delivery runtime and journal | Mac, in process; journal in `accounting-journal/` | Journal files survive; delivery stops until #1 is back | Yes | No | Unacknowledged observations sit in the Mac journal. Exactly one live worker per journal scope; losing the disk loses unacknowledged usage |
| 8 | Coordinator tick loop (`/tick`, agents) | Mac, in process | No | Yes | No | 30 s adaptive to 300 s |
| 9 | Playwright / browser verification (`TodoAcceptanceBrowserVerifier`, 34 criteria) | Mac child of #2 | No | Yes | No | Headless Chromium from `~/Library/Caches/ms-playwright` (`PLAYWRIGHT_BROWSERS_PATH`). Needs no browser window or logged-in session. The cloud Dockerfile does not install Playwright browsers, so this has no Linux path yet |
| 10 | Docker / isolated harness (offline worker, `MC_OFFLINE_DOCKER_EXECUTABLE`) | Mac, Docker Desktop (client 29.7.2, daemon healthy at 17:5x) | Docker Desktop must also be launched at login | Yes | Docker Desktop app | Not in the live path: `worker.env` does not set `MC_OFFLINE_FACTORY_WORKER_ENABLED`. Docker provider is offline-only and NOT_QUALIFIED |
| 11 | exe.dev remote sandbox (per-Attempt VM) | exe.dev | n/a | n/a | No | Off: `CODEX_WORKER_REMOTE_SANDBOX_ENABLED`, `EXEDEV_IDENTITY_FILE`, `OPENROUTER_MANAGEMENT_API_KEY` are not in `worker.env`. Preview, globally disabled, per-VM cost unknown. Its control loop would still be #1 |
| 12 | Convex control plane (deployment `adept-goldfish-756`, a **dev** deployment) | Convex cloud | **Yes** | No | No | State authority, crons (hourly cadence, cut to stay on the free plan), service-command verification, GitHub webhook receiver (`/github/webhook`) |
| 13 | Mission Control UI | Vercel (`mission-control-factory-qualificati...`) | **Yes** | No | No | Browser closing affects nothing; every run transition is a service-identity or scheduler action |
| 14 | GitHub App publication (installation tokens, PRs) | Token minting on Mac in #2; GitHub-side app and webhook in the cloud | Minting: no (as #1) | Yes | No | Key file `github-app.pem` on the Mac; `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY_FILE` in `worker.env` |
| 15 | Operator actions (Convex deploy and `convex env set`, GitHub App helper, merges) | Mac CLI, driven from Claude Code/Desktop sessions | n/a | Yes | **Yes in practice**: performed by interactive sessions | Not a runtime dependency of the worker, but today no automation does deploys or secret rotation without a session |
| 16 | Engineering sessions (Claude Code, Codex chats) | Cloud and Mac | n/a | n/a | n/a | No runtime dependency. Their ending does not stop #1 to #9; the loss is human-initiated work (dispatch, merges, deploys) |

Summary by question:

- **Survives a Mac reboot with no human**: Convex (12), Vercel UI (13), GitHub-side app. Nothing in the worker path.
- **Needs the Mac awake**: 1 to 10 and 14. Keeping it awake currently depends partly on the Claude desktop app.
- **Needs a desktop app**: Claude (as an awake-holder), Docker Desktop (only for the unused offline harness).

## 3. Where credentials live (names only, no values)

| Credential | Location | Consumer | Expiry and rotation |
| --- | --- | --- | --- |
| `MISSION_CONTROL_SERVICE_ID`, `MISSION_CONTROL_SERVICE_COMMAND_SECRET` | Mac `worker.env` and `service-identity.env` (mode 600); same pair as env vars on the Convex deployment | Worker signs; Convex verifies (`convex/serviceCommands.ts` `authorize`) | **Secret never expires**; each envelope is valid 60 s. Rotation is manual and must change Convex env and the worker together |
| `MISSION_CONTROL_SERVICE_BINDINGS` | Convex deployment env | Convex | Optional project/repository narrowing per service id |
| `ORCHESTRATION_API_TOKEN` | Mac `worker.env` (added 2026-12-07, backup `worker.env.bak.pre-orch-token-20261207`); UI dev proxy reads it | Inbound bearer for the worker's HTTP API; mandatory (503) when `NODE_ENV=production` | No expiry; the worker never uses it outbound. Rotate by editing the file and restarting |
| `GITHUB_APP_ID`, private key `github-app.pem` | `worker.env` names the key file; the PEM is a mode-600 file | Mints a JWT (10 min) then an installation token (one repository, at most 1 h) per publication | Key does not expire. **Rotation is a known open item; not done here** |
| GitHub webhook secret | `github-webhook-secret.txt`, Convex env | Convex webhook verification | Manual |
| Codex model auth | `~/.codex` (ChatGPT login) | Codex route `codex-chatgpt-auth` | Provider-defined session; a human re-login is the failure mode. A cloud worker must use an API route instead (requirements section 4) |
| `CONVEX_URL` | `worker.env` | Worker | Not secret |
| Convex deploy/admin credentials | Convex CLI login on the Mac | Operator deploys only; not in the worker env | n/a |

## 4. What a restarted worker needs to re-authenticate (finding and change)

Finding: a restarted worker already re-authenticates with no human, because the launcher re-sources `worker.env` and every
command is freshly HMAC-signed. What it could not do was **pick up a rotated secret without a restart**, because the
secret was only read from `process.env` at start. The accounting runtime retries `SUSPENDED` slots every pass, so the
only missing piece was the signer.

Change (this PR, code only, no new credential system): `serviceCommandClient.resolveServiceCommandSecret()` re-reads
`MISSION_CONTROL_SERVICE_COMMAND_SECRET_FILE` on every signing, falls back to the start-time
`MISSION_CONTROL_SERVICE_COMMAND_SECRET` if the file is empty or unreadable, and never puts the path or value in an
error. The cloud entrypoint now keeps that one `_FILE` variable instead of unsetting it. The Mac can adopt the same
behavior by pointing the variable at a mode-600 file; the LaunchAgent was not touched.

Still needs an owner or operator step (flagged, not done):

- GitHub App key rotation (open item).
- The Convex side verifies **one** service id and secret per deployment (`expectedServiceId` from
  `MISSION_CONTROL_SERVICE_ID`). #275's text and preflight call for a dedicated id per cloud worker; Convex will reject
  any id other than the configured one. A second host today must reuse the Mac's id and secret. A per-id secret map in
  `authorize` is the real fix; it is a contract change that needs a deploy and was not made here.
- `adept-goldfish-756` is a **dev** deployment; production hosting of the control plane is a separate decision.

## 5. Readiness of a worker that runs off the Mac

What exists after merging #275 plus this change, checked locally (no publish, no cloud):

| Need | State | Evidence |
| --- | --- | --- |
| Image build | Present; builds locally | `docker build --check` reports no warnings; `docker build -f apps/orchestration-server/Dockerfile` exits 0 on the Mac |
| Config via environment | Present | `cloudWorkerPreflight` (names and codes only), `infra/cloud-worker/worker.env.example`, `_FILE` secrets in the entrypoint |
| Claim/lease loop with the existing signature auth | Present, same code as the Mac | The cloud image runs the same `index.ts`; `createSignedServiceCommand` is unchanged apart from the per-command secret-file read |
| Health endpoint | Present | `GET /health` and `GET /ready` (public routes), compose and image `HEALTHCHECK` |
| Restart persistence | Present in spec and local test | `restart: unless-stopped`, named volume for the accounting journal (`infra/cloud-worker/local-container-test.sh`) |
| Graceful shutdown that releases the lease | **Not present** | `SIGTERM` stops pollers and `FactoryAttemptWorker.stop()` aborts active Attempts, but no lease-release call exists; the control plane waits for the 120 s expiry. **Dependency on the `claude/restart-recovery` engineer** (branch exists locally at `dd67812` with no commits yet); `factoryAttemptWorker` shutdown logic was deliberately not edited here |
| Executes Attempts on Linux | **Blocked** | `CODEX_PINNED_NATIVE_DIGESTS` pins darwin-arm64 only; preflight fails closed with `CODEX_RUNTIME_NOT_QUALIFIED_FOR_PLATFORM`; Convex eligibility (`worker-runtime-artifact-mismatch`) refuses a non-darwin runtime artifact |
| Dedicated service identity for a second host | **Blocked** | Convex verifies a single service id and secret per deployment (section 4) |
| Browser verification on Linux | **Missing** | No Playwright browsers in the image |
| Model auth without a personal login | **Missing** | Persistent Codex uses a ChatGPT login under `~/.codex` |

### Hosting that the repo already authorizes

| Candidate | Verdict |
| --- | --- |
| GitHub Actions hosted runners (repo is public, so no minutes charge) | Can run tests and image builds, which already happens (`remote-sandbox-image.yml`). Cannot be the worker: jobs are capped at 6 hours, there is no persistent volume for the accounting journal, and a per-run runner would need the HMAC secret stored as a repository secret (a new place for an existing credential, which needs an owner decision). Not recommended |
| Vercel | UI only; not suitable for a long-running worker |
| Railway | Only `packages/telegram-bot/railway.json` exists; the roadmap records Railway as not authorized |
| exe.dev | Authorized for Attempt VMs, preview and disabled; its control loop would still be the Mac worker |
| gcloud (authenticated on the Mac) | No project dedicated to Mission Control; the five billing-linked projects belong to other products |
| Mac under launchd | The only existing target with no new spend; it is the dependency being removed |

Conclusion: **no existing authorized infrastructure can host an always-on Linux worker today**, and even with a host the
worker could not run Attempts until the Linux Codex qualification lands. Everything else is prepared (image, compose,
preflight, secrets model, local test).

### The single owner decision, and the credentials it implies

Choose and fund one always-on Linux host for the control worker: provider, account/project, and a monthly spend cap
(roadmap "Pending owner decision"; recommended option B in `cloud-worker-qualification-requirements.md` section 6,
a new dedicated GCP project linked to an existing billing account). That one decision authorizes, in order: build the
digest-bound image, add the Linux Codex pin and runtime identity with a Convex-side admission for it, and one canary.
The credentials it needs are the existing ones, provisioned onto that host as mounted files: the worker's HMAC service
secret, `ORCHESTRATION_API_TOKEN`, an API-route model credential in place of the ChatGPT login, and the GitHub App key
(after its pending rotation). No new credential system.

### Interim reductions of Mac dependence (operator steps; none applied)

1. Stop the restart-on-edit hazard: launch with `tsx src/index.ts` (no `watch`), or the built `pnpm start`, and update the
   worktree only with the worker stopped.
2. Remove the Claude desktop app from the awake path: have the LaunchAgent wrap the command in `caffeinate -s`, or set
   `sudo pmset -a sleep 0` while on power.
3. Reboot recovery: with FileVault on there is no automatic login. `sudo fdesetup authrestart` covers planned reboots only;
   after power loss a human must unlock the disk. This cannot be removed on this Mac without disabling FileVault, which
   is a security decision and is not recommended.
4. Mount the HMAC secret as a mode-600 file and set `MISSION_CONTROL_SERVICE_COMMAND_SECRET_FILE`, so a rotation does not
   require a restart.
