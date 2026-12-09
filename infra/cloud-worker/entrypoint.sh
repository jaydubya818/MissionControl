#!/bin/sh
# Cloud worker entrypoint. Outbound-only: the server binds loopback and publishes no port.
#  1. Resolve allow-listed secrets from mounted files (<NAME>_FILE) so no secret lives in compose/env files or the image.
#  2. Run the preflight (names and codes only) and refuse to start on any error (exit 78).
#  3. exec the orchestration server so PID 1 receives SIGTERM (graceful drain) from the container runtime.
set -eu
for name in MISSION_CONTROL_SERVICE_COMMAND_SECRET ORCHESTRATION_API_TOKEN CONVEX_SERVICE_AUTH_TOKEN GATEWAY_TOKEN; do
  eval "file=\${${name}_FILE:-}"
  if [ -n "$file" ]; then
    [ -r "$file" ] || { echo "{\"schema\":\"cloud-worker-preflight/v1\",\"ok\":false,\"errors\":[\"UNREADABLE_SECRET_FILE:${name}_FILE\"]}" >&2; exit 78; }
    value=$(cat "$file"); export "$name=$value"
    # The HMAC service secret keeps its _FILE so the signer re-reads it per command: a rotated mounted secret is
    # picked up with no restart or human step (serviceCommandClient.resolveServiceCommandSecret). Others are read once.
    [ "$name" = MISSION_CONTROL_SERVICE_COMMAND_SECRET ] || unset "${name}_FILE"
  fi
done
journal="${MISSION_CONTROL_ACCOUNTING_JOURNAL_DIR:-}"
if [ -n "$journal" ]; then mkdir -p "$journal" 2>/dev/null || true; fi
node apps/orchestration-server/dist/apps/orchestration-server/src/cloudWorkerPreflightCli.js
exec node apps/orchestration-server/dist/apps/orchestration-server/src/index.js
