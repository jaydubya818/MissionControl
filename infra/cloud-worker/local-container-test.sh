#!/bin/sh
# Local, no-network-to-cloud verification of the cloud worker image. Uses throwaway fake secrets and an unreachable
# control-plane URL; creates no cloud resource. Usage: infra/cloud-worker/local-container-test.sh <image>
# Exit 0 only if every check passes.
set -eu
IMAGE="${1:-mc-orchestration:cloud-worker}"
NAME="mc-cw-test-$$"; VOL="mc-cw-test-vol-$$"; DIR=$(mktemp -d)
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; docker volume rm -f "$VOL" >/dev/null 2>&1 || true; rm -rf "$DIR"; }
trap cleanup EXIT
fail() { echo "FAIL: $1"; exit 1; }
pass() { echo "PASS: $1"; }

# 1. Fail closed without configuration.
set +e; out=$(docker run --rm --entrypoint /usr/local/bin/mc-cloud-worker-entrypoint "$IMAGE" 2>&1); code=$?; set -e
[ "$code" = 78 ] || fail "expected exit 78 without configuration, got $code"
echo "$out" | grep -q 'MISSING:CONVEX_URL' || fail "preflight did not name the missing variable"
pass "refuses to start without configuration (exit 78, names only)"

# 2. Ephemeral identity is rejected.
set +e; docker run --rm -e CONVEX_URL=http://127.0.0.1:1 -e MISSION_CONTROL_SERVICE_ID=cw-test -e CODEX_WORKER_HOST_ID=3f2a9c1b7d4e \
  -e MISSION_CONTROL_ACCOUNTING_JOURNAL_DIR=/var/lib/mc-worker/journal --entrypoint /usr/local/bin/mc-cloud-worker-entrypoint "$IMAGE" 2>&1 | grep -q EPHEMERAL_IDENTITY
r=$?; set -e; [ "$r" = 0 ] || fail "ephemeral identity was not rejected"
pass "rejects a container-random worker identity"

# 3. Starts with secrets from files (fake values), becomes healthy, binds loopback only, publishes no port.
umask 077
SECRET_A=$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n'); SECRET_B=$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')
printf %s "$SECRET_A" > "$DIR/mc_service_command_secret"; printf %s "$SECRET_B" > "$DIR/mc_orchestration_api_token"; chmod 644 "$DIR"/*; chmod 755 "$DIR"
docker volume create "$VOL" >/dev/null
docker run -d --name "$NAME" --restart unless-stopped --hostname cw-local-test --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true \
  -v "$VOL":/var/lib/mc-worker -v "$DIR":/run/secrets:ro \
  -e CONVEX_URL=http://127.0.0.1:1 -e CODEX_WORKER_HOST_ID=cw-local-test -e MISSION_CONTROL_SERVICE_ID=cw-local-test \
  -e MISSION_CONTROL_ACCOUNTING_JOURNAL_DIR=/var/lib/mc-worker/journal \
  -e MISSION_CONTROL_SERVICE_COMMAND_SECRET_FILE=/run/secrets/mc_service_command_secret -e ORCHESTRATION_API_TOKEN_FILE=/run/secrets/mc_orchestration_api_token \
  --entrypoint /usr/local/bin/mc-cloud-worker-entrypoint "$IMAGE" >/dev/null
i=0; status=starting
while [ $i -lt 24 ]; do status=$(docker inspect -f '{{.State.Health.Status}}' "$NAME" 2>/dev/null || echo none); [ "$status" = healthy ] && break; i=$((i+1)); sleep 5; done
[ "$status" = healthy ] || { docker logs "$NAME" 2>&1 | tail -20; fail "container not healthy (status=$status)"; }
pass "container healthy via /health; preflight ok"
[ -z "$(docker port "$NAME")" ] || fail "container publishes a port"
pass "no published ports (outbound-only)"
if docker logs "$NAME" 2>&1 | grep -F -q -e "$SECRET_A" -e "$SECRET_B"; then fail "secret value appeared in logs"; fi
pass "no secret value in logs"
docker exec "$NAME" node -e "fetch('http://127.0.0.1:4100/ready').then(async r=>{console.log('ready_http='+r.status)})" 2>&1 | grep -q 'ready_http=' && pass "/ready answers (control plane unreachable: expected not ready)"

# 4. Persistence and restart: state on the volume survives an unexpected process exit and the automatic restart.
#    (`docker kill` of any signal is treated by Docker as a manual stop and is not restarted, so the server is made to exit from inside.)
docker exec "$NAME" sh -c 'echo persisted > /var/lib/mc-worker/journal/.probe' || fail "journal dir not writable"
docker exec "$NAME" sh -c 'kill -INT 1'
i=0; running=false
while [ $i -lt 20 ]; do running=$(docker inspect -f '{{.State.Running}}' "$NAME"); restarts=$(docker inspect -f '{{.RestartCount}}' "$NAME"); [ "$running" = true ] && [ "$restarts" -ge 1 ] && break; i=$((i+1)); sleep 2; done
[ "$running" = true ] && [ "$restarts" -ge 1 ] || fail "container did not restart after the process exited"
i=0; got=""
while [ $i -lt 15 ]; do got=$(docker exec "$NAME" cat /var/lib/mc-worker/journal/.probe 2>/dev/null || true); [ "$got" = persisted ] && break; i=$((i+1)); sleep 2; done
[ "$got" = persisted ] || fail "journal volume lost after restart"
pass "restarts automatically after the process exits; journal volume persisted (RestartCount=$restarts)"

# 5. Graceful drain: SIGTERM stops the server cleanly within the grace period.
sleep 8
start=$(date +%s); docker stop -t 30 "$NAME" >/dev/null; end=$(date +%s)
code=$(docker inspect -f '{{.State.ExitCode}}' "$NAME")
[ "$code" = 0 ] && [ $((end-start)) -lt 30 ] || fail "SIGTERM did not exit 0 within grace (exit=$code, $((end-start))s)"
pass "SIGTERM -> clean exit 0 in $((end-start))s"
echo "ALL CHECKS PASSED"
