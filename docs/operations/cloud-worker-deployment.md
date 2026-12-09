# Always-on cloud worker (roadmap Phase 5) — deployment spec

Extends `docs/qualification/cloud-worker-qualification-requirements.md` and `docs/qualification/workstreams/ws-E.md`
(PR #253, merged). Those documents inventory what is missing; this one defines the deployable unit and what is tested.
**Nothing here provisions anything.** No VM, registry, secret or paid resource was created. Phase 5 stays NOT RUN.

## What runs
The same orchestration server the Mac runs (`apps/orchestration-server`), built by `apps/orchestration-server/Dockerfile`
and started through `infra/cloud-worker/entrypoint.sh`. It is **outbound-only**: it polls the control plane (Convex) over HTTPS
with HMAC-signed service commands, binds loopback (`ORCHESTRATION_HOST` is rejected if not loopback), and publishes no port.

## Qualified limitation (read first)
`CODEX_PINNED_NATIVE_DIGESTS` pins `darwin-arm64` only (ws-E). A Linux container therefore **cannot run Codex Attempts**:
preflight fails closed with `CODEX_RUNTIME_NOT_QUALIFIED_FOR_PLATFORM:linux-x64` if `CODEX_FACTORY_WORKER_ENABLED=true`.
What this unit proves is the hosting, identity, secret, restart and persistence model, not a Linux executor. Qualifying one needs
the ws-E list (linux digest, digest-bound container runtime artifact and Execution Profile, containment probe) and the owner's
hosting and spend decision (roadmap "Pending owner decision").

## Identity and credentials
| Item | Rule | Enforced by |
| --- | --- | --- |
| Worker identity | `CODEX_WORKER_HOST_ID` (= compose `MC_WORKER_ID`), stable across restarts. Default `orchestration:<hostname>` is container-random, so it is rejected | `cloudWorkerPreflight` (`EPHEMERAL_IDENTITY`); compose pins `hostname` |
| Service identity | A dedicated `MISSION_CONTROL_SERVICE_ID`, not the Mac's | preflight requires it |
| Scope | Bind that service id to one project/repository with `MISSION_CONTROL_SERVICE_BINDINGS` on the control plane (ws-GH L1, `convex/lib/serviceIdentityBinding.ts`). One worker per project also avoids the shared-capacity effect (ws-GH L4). The deployment still verifies one id/secret pair per deployment (ws-GH L1 open part) | control plane; not tested here |
| Secrets | `MISSION_CONTROL_SERVICE_COMMAND_SECRET`, `ORCHESTRATION_API_TOKEN` as mounted files via `<NAME>_FILE`. Never in compose, env files or the image; entrypoint reads then unsets `_FILE` | entrypoint; container test greps logs for the values |
| Transport | `CONVEX_URL` must be `https` (loopback `http` allowed for local tests), no credentials in the URL | preflight |
| Secret rotation | `MISSION_CONTROL_SERVICE_COMMAND_SECRET_FILE` is re-read on every signed command (`serviceCommandClient.resolveServiceCommandSecret`); the entrypoint keeps this one `_FILE` variable. Replacing the mounted file takes effect with no restart. The other secrets are read once at start | `serviceCommandClient.test.ts` |
| Known gap | Convex verifies one service id and secret per deployment (`convex/serviceCommands.ts` `authorize`), so a *dedicated* `MISSION_CONTROL_SERVICE_ID` is rejected until a per-id secret map is added (contract change, needs a deploy). See `docs/qualification/operational-dependencies.md` | not fixed here |
| Revocation | Remove the service secret on the control plane (HMAC, 60 s envelopes); no session to expire | roadmap "Authentication" |
| Paid/optional capabilities | Remote sandbox etc. remain off unless an operator sets them; preflight warns | preflight `PAID_CAPABILITY_ENABLED` |

## Heartbeat, lease and restart semantics (from source; values are code constants)
- Attempt lease 120 s, renewed every 20 s while an Attempt runs (`factoryAttemptWorker.ts`). A worker that stops renewing loses the
  lease; the control plane reclaims after expiry. Idle polls back off 15 s to 60 s (`IdlePollGate`); host heartbeat 300 s.
- Each process start generates a new `sessionId` and re-registers under the same stable worker id; an in-flight Attempt of the old
  session is not resumed by the new one (control plane reclaims it). No in-place resume exists (ws-F lead).
- SIGTERM stops the pollers, host reporter and accounting runtime, then exits 0. `stop_grace_period: 90s` leaves time to drain.
  `FactoryAttemptWorker.stop()` aborts active Attempts but does not release their lease; the control plane reclaims after the
  120 s expiry. Explicit lease release on shutdown belongs to the `claude/restart-recovery` work (dependency, not edited here).
- Worker and control-plane clocks must agree: startup measures skew and fails readiness otherwise (`controlPlaneClock.ts`).
- Persistence: `/var/lib/mc-worker` is a named volume and holds the accounting journal (`MISSION_CONTROL_ACCOUNTING_JOURNAL_DIR`);
  a durable worker refuses to start without it. `restart: unless-stopped` plus a daemon enabled at boot survives host reboot
  (daemon autostart is host configuration and is **not** tested here).

## Files
`apps/orchestration-server/Dockerfile` (fixed: it did not build) · `infra/cloud-worker/entrypoint.sh` ·
`infra/cloud-worker/docker-compose.cloud-worker.yml` · `infra/cloud-worker/worker.env.example` (names only) ·
`apps/orchestration-server/src/cloudWorkerPreflight.ts` (+ CLI) · `infra/cloud-worker/local-container-test.sh`.

## Run it locally (no cloud, fake secrets)
```sh
docker build -f apps/orchestration-server/Dockerfile -t mc-orchestration:cloud-worker .
sh infra/cloud-worker/local-container-test.sh mc-orchestration:cloud-worker
```
The test uses an unreachable control-plane URL, so the worker is healthy but not ready; it proves fail-closed preflight, secret
files, no published port, no secret in logs, restart after process exit with the volume intact, and a clean SIGTERM exit.
It does not prove claim/execute behaviour, which needs a control plane and is a qualification step.
