#!/bin/bash
# GCE startup script for the Mission Control cloud worker VM (Debian 12). Runs as root on EVERY boot; idempotent.
# Non-secret configuration arrives as instance metadata attributes. Secret VALUES are never in metadata, the repo or the
# image: they are read from Secret Manager with the VM service account and written to root-owned files.
set -euo pipefail

MD="http://metadata.google.internal/computeMetadata/v1"
md() { curl -fsS -H 'Metadata-Flavor: Google' "$MD/$1"; }
attr() { md "instance/attributes/$1"; }

PROJECT="$(md project/project-id)"
WORKER_ID="$(attr mc-worker-id)"
SERVICE_ID="$(attr mc-service-id)"
CONVEX_URL="$(attr mc-convex-url)"
GIT_REF="$(attr mc-git-ref)"
REPO_URL="$(attr mc-repo-url)"
SECRETS_DIR=/etc/mission-control/secrets
SRC=/opt/mission-control
IMAGE=mc-orchestration:cloud-worker

case "$GIT_REF" in *[!0-9a-f]* | "") echo "mc-git-ref must be a lowercase hex commit sha" >&2; exit 1 ;; esac

# 1. Docker Engine + compose plugin from Docker's apt repository (Debian 12 ships compose v1 only).
if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -y
  apt-get install -y ca-certificates curl git jq gnupg
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian bookworm stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -y
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
fi
# Bound local container logs (no log shipping: avoids Cloud Logging ingestion charges).
cat > /etc/docker/daemon.json <<'JSON'
{ "log-driver": "json-file", "log-opts": { "max-size": "50m", "max-file": "3" } }
JSON
systemctl enable --now docker

# 2. Source at a pinned commit (public repository; no credentials). Build only when the commit changed.
if [ ! -d "$SRC/.git" ]; then git init -q "$SRC" && git -C "$SRC" remote add origin "$REPO_URL"; fi
git -C "$SRC" fetch -q --depth 1 origin "$GIT_REF"
git -C "$SRC" checkout -q --force "$GIT_REF"
built="$(docker image inspect "$IMAGE" --format '{{ index .Config.Labels "mc.git-ref" }}' 2>/dev/null || true)"
if [ "$built" != "$GIT_REF" ]; then
  docker build -f "$SRC/apps/orchestration-server/Dockerfile" --label "mc.git-ref=$GIT_REF" -t "$IMAGE" "$SRC"
fi

# 3. Non-secret worker config.
install -d -m 0750 /etc/mission-control
cat > /etc/mission-control/worker.env <<EOF
MC_WORKER_ID=$WORKER_ID
MC_SERVICE_ID=$SERVICE_ID
MC_CONVEX_URL=$CONVEX_URL
MC_SECRETS_DIR=$SECRETS_DIR
MC_WORKER_IMAGE=$IMAGE
EOF
chmod 0640 /etc/mission-control/worker.env

# 4. Secret sync: Secret Manager -> root-owned files readable by the container user (node, uid/gid 1000) only.
cat > /usr/local/sbin/mc-sync-secrets <<'SYNC'
#!/bin/bash
set -euo pipefail
MD="http://metadata.google.internal/computeMetadata/v1"
PROJECT="$(curl -fsS -H 'Metadata-Flavor: Google' "$MD/project/project-id")"
TOKEN="$(curl -fsS -H 'Metadata-Flavor: Google' "$MD/instance/service-accounts/default/token" | jq -r .access_token)"
DIR=/etc/mission-control/secrets
install -d -m 0750 -o root -g 1000 "$DIR"
fetch() { # secret-id -> file-name
  local tmp; tmp="$(mktemp "$DIR/.tmp.XXXXXX")"
  if ! curl -fsS -H "Authorization: Bearer $TOKEN" \
      "https://secretmanager.googleapis.com/v1/projects/$PROJECT/secrets/$1/versions/latest:access" \
      | jq -er .payload.data | base64 -d > "$tmp"; then
    rm -f "$tmp"; echo "secret $1 has no accessible version; add one (see docs/operations/gcp-worker-provisioning.md)" >&2; return 1
  fi
  chown root:1000 "$tmp"; chmod 0640 "$tmp"; mv -f "$tmp" "$DIR/$2"   # atomic: HMAC secret is re-read per command
}
fetch mc-service-command-secret mc_service_command_secret
fetch mc-orchestration-api-token mc_orchestration_api_token
SYNC
chmod 0750 /usr/local/sbin/mc-sync-secrets

# 5. systemd: start compose after boot, drain gracefully on stop (compose stop_grace_period is 90s), refresh secrets.
cat > /etc/systemd/system/mc-worker.service <<EOF
[Unit]
Description=Mission Control cloud worker (docker compose)
After=docker.service network-online.target
Requires=docker.service
Wants=network-online.target
[Service]
Type=oneshot
RemainAfterExit=yes
TimeoutStartSec=300
TimeoutStopSec=120
Restart=on-failure
RestartSec=60
ExecStartPre=/usr/local/sbin/mc-sync-secrets
ExecStart=/usr/bin/docker compose --env-file /etc/mission-control/worker.env -f $SRC/infra/cloud-worker/docker-compose.cloud-worker.yml up -d
ExecStop=/usr/bin/docker compose --env-file /etc/mission-control/worker.env -f $SRC/infra/cloud-worker/docker-compose.cloud-worker.yml stop -t 90
[Install]
WantedBy=multi-user.target
EOF
cat > /etc/systemd/system/mc-secret-sync.service <<'EOF'
[Unit]
Description=Refresh Mission Control worker secrets from Secret Manager
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/mc-sync-secrets
EOF
cat > /etc/systemd/system/mc-secret-sync.timer <<'EOF'
[Unit]
Description=Refresh worker secrets every 15 minutes
[Timer]
OnBootSec=15min
OnUnitActiveSec=15min
[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable mc-worker.service mc-secret-sync.timer
systemctl restart mc-worker.service || echo "mc-worker.service did not start (likely no secret version yet); systemd will retry" >&2
systemctl start mc-secret-sync.timer
echo "mc-worker startup complete for project $PROJECT ref $GIT_REF"
