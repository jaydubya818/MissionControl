#!/usr/bin/env bash
# Idempotent provisioning for the Mission Control always-on worker on GCP. Spec: docs/operations/gcp-worker-provisioning.md
#
#   provision.sh plan                       print what would be created/changed (read-only gcloud calls only). DEFAULT.
#   provision.sh apply --execute            create/repair. Also needs MC_PROVISION_GATE (see below).
#   provision.sh teardown                   print teardown plan.
#   provision.sh teardown --execute [--delete-disk] [--delete-project]
#
# Nothing is created unless --execute is given. Every step checks for the resource first, so re-running is safe.
# No secret values are read, written or printed: Secret Manager gets empty secret containers only; versions are added by a human.
# If any permission is denied the script stops; it never retries with other credentials or elevated roles.
set -euo pipefail

MODE="${1:-plan}"; shift || true
EXECUTE=0; DELETE_DISK=0; DELETE_PROJECT=0
for a in "$@"; do
  case "$a" in
    --execute) EXECUTE=1 ;;
    --delete-disk) DELETE_DISK=1 ;;
    --delete-project) DELETE_PROJECT=1 ;;
    *) echo "unknown argument: $a" >&2; exit 2 ;;
  esac
done
case "$MODE" in plan|apply|teardown) ;; *) echo "usage: $0 plan|apply|teardown [--execute]" >&2; exit 2 ;; esac
[ "$MODE" = plan ] && EXECUTE=0

# ---- configuration (override by environment; defaults are Jay's authorized values) ----
PROJECT_ID="${MC_GCP_PROJECT_ID:-mission-control-worker}"
BILLING_ACCOUNT="${MC_GCP_BILLING_ACCOUNT:-01FDBF-6A554C-2E8CB4}"
REGION="${MC_GCP_REGION:-us-central1}"
ZONE="${MC_GCP_ZONE:-us-central1-a}"
MACHINE_TYPE="${MC_GCP_MACHINE_TYPE:-e2-standard-2}"
DISK_GB="${MC_GCP_DISK_GB:-100}"
BUDGET_USD="${MC_GCP_BUDGET_USD:-75}"
INSTANCE="${MC_GCP_INSTANCE:-mc-worker-1}"
BUDGET_NAME="mission-control-worker-monthly"
TOPIC="mc-budget-alerts"
FUNCTION="mc-budget-guard"
NETWORK="mc-worker-net"
REPO_URL="${MC_REPO_URL:-https://github.com/jaydubya818/MissionControl.git}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VM_SA_NAME="mc-worker-vm"; KILLER_SA_NAME="mc-budget-guard"
VM_SA="$VM_SA_NAME@$PROJECT_ID.iam.gserviceaccount.com"; KILLER_SA="$KILLER_SA_NAME@$PROJECT_ID.iam.gserviceaccount.com"
APIS=(compute.googleapis.com pubsub.googleapis.com billingbudgets.googleapis.com cloudbilling.googleapis.com
      secretmanager.googleapis.com cloudfunctions.googleapis.com run.googleapis.com cloudbuild.googleapis.com
      artifactregistry.googleapis.com eventarc.googleapis.com cloudquotas.googleapis.com iam.googleapis.com)
SECRETS=(mc-service-command-secret mc-orchestration-api-token)   # containers only; no values here, ever

say()  { printf '%s\n' "$*"; }
step() { printf '\n== %s\n' "$*"; }
# run: print the command; execute only with --execute.
run()  {
  local shown="$*"; [ "$1" = gc ] && shown="gcloud --project=$PROJECT_ID --quiet ${*:2}"
  if [ "$EXECUTE" = 1 ]; then printf '+ %s\n' "$shown"; "$@"; else printf '[plan] %s\n' "$shown"; fi
}
q()    { "$@" >/dev/null 2>&1; }     # existence probe (read-only)
gc()   { gcloud --project="$PROJECT_ID" --quiet "$@"; }

require_gate() {
  [ "$EXECUTE" = 1 ] || return 0
  # Human gate: provisioning waits for WO-002 delivery, PR #279 merged, Linux image qualified (Jay's instruction).
  if [ "${MC_PROVISION_GATE:-}" != "wo002-delivered-pr279-merged-linux-image-qualified" ]; then
    say "REFUSING: set MC_PROVISION_GATE=wo002-delivered-pr279-merged-linux-image-qualified once those are true." >&2; exit 3
  fi
}

preflight() {
  step "preflight (read-only)"
  command -v gcloud >/dev/null || { say "gcloud not found" >&2; exit 1; }
  say "identity: $(gcloud config get-value account 2>/dev/null)"
  gcloud billing accounts describe "$BILLING_ACCOUNT" --format='value(displayName,open)' \
    || { say "billing account not readable by this identity" >&2; exit 1; }
  local open; open="$(gcloud billing accounts describe "$BILLING_ACCOUNT" --format='value(open)')"
  [ "$open" = "True" ] || { say "billing account is not open" >&2; exit 1; }
  # Permission check without creating anything.
  local token resp
  token="$(gcloud auth print-access-token)"
  resp="$(curl -fsS -X POST -H "Authorization: Bearer $token" -H 'Content-Type: application/json' \
    -d '{"permissions":["billing.resourceAssociations.create","billing.resourceAssociations.delete","billing.budgets.create","billing.budgets.list"]}' \
    "https://cloudbilling.googleapis.com/v1/billingAccounts/$BILLING_ACCOUNT:testIamPermissions")"
  for p in billing.resourceAssociations.create billing.resourceAssociations.delete billing.budgets.create billing.budgets.list; do
    case "$resp" in *"\"$p\""*) say "ok  $p" ;; *) say "MISSING $p on $BILLING_ACCOUNT" >&2; exit 1 ;; esac
  done
  if [ "$EXECUTE" = 1 ]; then
    for v in MC_SERVICE_ID MC_CONVEX_URL MC_GIT_REF; do
      [ -n "${!v:-}" ] || { say "set $v (non-secret) before --execute" >&2; exit 1; }
    done
    case "$MC_CONVEX_URL" in https://*) ;; *) say "MC_CONVEX_URL must be https" >&2; exit 1 ;; esac
    case "$MC_GIT_REF" in *[!0-9a-f]*) say "MC_GIT_REF must be a lowercase 40-hex commit sha" >&2; exit 1 ;; esac
    [ "${#MC_GIT_REF}" = 40 ] || { say "MC_GIT_REF must be 40 hex chars" >&2; exit 1; }
  fi
}

ensure_project() {
  step "project $PROJECT_ID + billing link"
  if q gcloud projects describe "$PROJECT_ID"; then say "project exists"
  else run gcloud projects create "$PROJECT_ID" --name="Mission Control Worker" --labels=purpose=mc-worker --quiet; fi
  local linked=""
  linked="$(gcloud billing projects describe "$PROJECT_ID" --format='value(billingAccountName)' 2>/dev/null || true)"
  if [ "$linked" = "billingAccounts/$BILLING_ACCOUNT" ]; then say "billing already linked"
  else run gcloud billing projects link "$PROJECT_ID" --billing-account="$BILLING_ACCOUNT"; fi
}

ensure_apis() {
  step "APIs (only those needed)"
  run gc services enable "${APIS[@]}"
}

ensure_network() {
  step "network: dedicated VPC, no ingress except IAP SSH, default network removed"
  q gc compute networks describe "$NETWORK" || run gc compute networks create "$NETWORK" --subnet-mode=custom
  q gc compute networks subnets describe "$NETWORK-$REGION" --region="$REGION" \
    || run gc compute networks subnets create "$NETWORK-$REGION" --network="$NETWORK" --region="$REGION" --range=10.10.0.0/24
  q gc compute firewall-rules describe mc-allow-iap-ssh \
    || run gc compute firewall-rules create mc-allow-iap-ssh --network="$NETWORK" --direction=INGRESS --allow=tcp:22 \
         --source-ranges=35.235.240.0/20 --target-tags=mc-worker
  if q gc compute networks describe default; then
    for r in $(gc compute firewall-rules list --filter="network:default" --format='value(name)' 2>/dev/null || true); do
      run gc compute firewall-rules delete "$r"
    done
    run gc compute networks delete default
  fi
}

ensure_identities() {
  step "service accounts, custom role, bindings (least privilege)"
  q gc iam service-accounts describe "$VM_SA" || run gc iam service-accounts create "$VM_SA_NAME" --display-name="MC worker VM"
  q gc iam service-accounts describe "$KILLER_SA" || run gc iam service-accounts create "$KILLER_SA_NAME" --display-name="MC budget guard"
  # VM: log writing only at project level; secrets are bound per secret below.
  run gc projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:$VM_SA" --role=roles/logging.logWriter --condition=None
  # Guard: may only get/list/stop instances in this project.
  q gc iam roles describe mcInstanceStopper \
    || run gc iam roles create mcInstanceStopper --title="MC instance stopper" \
         --permissions=compute.instances.get,compute.instances.list,compute.instances.stop,compute.zoneOperations.get
  run gc projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:$KILLER_SA" \
    --role="projects/$PROJECT_ID/roles/mcInstanceStopper" --condition=None
  # Detach needs a billing role. roles/billing.projectManager is the narrowest predefined role that can unlink a project;
  # it is bound on this project AND on the billing account (which scopes it to associations, not spend or budgets).
  # The function code is pinned to PROJECT_ID and refuses any other billing account.
  run gc projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:$KILLER_SA" --role=roles/billing.projectManager --condition=None
  run gcloud billing accounts add-iam-policy-binding "$BILLING_ACCOUNT" --member="serviceAccount:$KILLER_SA" --role=roles/billing.projectManager
}

ensure_secrets() {
  step "Secret Manager containers (no values)"
  local s
  for s in "${SECRETS[@]}"; do
    q gc secrets describe "$s" || run gc secrets create "$s" --replication-policy=user-managed --locations="$REGION"
    run gc secrets add-iam-policy-binding "$s" --member="serviceAccount:$VM_SA" --role=roles/secretmanager.secretAccessor
  done
  say "Add values out of band, never via this script or the repo:  printf '%s' \"\$VALUE\" | gcloud secrets versions add <name> --data-file=-"
}

ensure_logging() {
  step "logging: 7-day _Default retention, drop sub-WARNING logs (ingestion stays far under the free tier)"
  run gc logging buckets update _Default --location=global --retention-days=7
  if ! gc logging sinks describe _Default --format='value(exclusions[].name)' 2>/dev/null | grep -q mc-drop-below-warning; then
    run gc logging sinks update _Default --add-exclusion='name=mc-drop-below-warning,filter=severity<WARNING'
  fi
}

ensure_enforcement() {
  step "Pub/Sub topic + budget guard function (the hard stop)"
  q gc pubsub topics describe "$TOPIC" || run gc pubsub topics create "$TOPIC"
  local env="TARGET_PROJECT_ID=$PROJECT_ID,TARGET_ZONE=$ZONE,TARGET_INSTANCE=$INSTANCE,TARGET_BILLING_ACCOUNT=$BILLING_ACCOUNT"
  env="$env,EXPECTED_BUDGET_NAME=$BUDGET_NAME,STOP_PERCENT=100,DETACH_PERCENT=150"
  run gc functions deploy "$FUNCTION" --gen2 --region="$REGION" --runtime=python312 --source="$HERE/killer" \
    --entry-point=budget_guard --trigger-topic="$TOPIC" --service-account="$KILLER_SA" --max-instances=1 \
    --memory=256Mi --timeout=60s --no-allow-unauthenticated --set-env-vars="$env"
}

ensure_budget() {
  step "budget $BUDGET_NAME: \$$BUDGET_USD/month, project-scoped, gross of credits"
  local number existing=""
  number="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)' 2>/dev/null || true)"
  [ -n "$number" ] || number="<project-number>"
  existing="$(gcloud billing budgets list --billing-account="$BILLING_ACCOUNT" --billing-project="$PROJECT_ID" \
    --filter="displayName=$BUDGET_NAME" --format='value(name)' 2>/dev/null || true)"
  if [ -n "$existing" ]; then say "budget exists: $existing (amount not modified; verify with: gcloud billing budgets describe)"
  else
    run gcloud billing budgets create --billing-account="$BILLING_ACCOUNT" --billing-project="$PROJECT_ID" \
      --display-name="$BUDGET_NAME" --budget-amount="${BUDGET_USD}USD" --calendar-period=month \
      --filter-projects="projects/$number" --credit-types-treatment=exclude-all-credits \
      --threshold-rule=percent=0.5 --threshold-rule=percent=0.9 --threshold-rule=percent=1.0 --threshold-rule=percent=1.5 \
      --threshold-rule=percent=1.0,basis=forecasted-spend \
      --notifications-rule-pubsub-topic="projects/$PROJECT_ID/topics/$TOPIC"
  fi
}

ensure_quota_fence() {
  step "compute quota fence: CPUS_ALL_REGIONS = 2 (best effort; failure is reported, not worked around)"
  local url="https://cloudquotas.googleapis.com/v1/projects/$PROJECT_ID/locations/global/quotaPreferences"
  local body='{"service":"compute.googleapis.com","quotaId":"CPUS-ALL-REGIONS-per-project","quotaConfig":{"preferredValue":2},"dimensions":{}}'
  if [ "$EXECUTE" = 1 ]; then
    curl -sS -X POST -H "Authorization: Bearer $(gcloud auth print-access-token)" -H "x-goog-user-project: $PROJECT_ID" \
      -H 'Content-Type: application/json' -d "$body" "$url?quotaPreferenceId=mc-cpu-fence" \
      || say "WARNING: quota fence not applied; set it in the console (IAM & Admin > Quotas) and record that in the PR" >&2
    say ""
  else
    say "[plan] POST $url?quotaPreferenceId=mc-cpu-fence  $body"
  fi
}

ensure_vm() {
  step "VM $INSTANCE ($MACHINE_TYPE, ${DISK_GB} GB pd-balanced, disk kept on instance delete)"
  if q gc compute instances describe "$INSTANCE" --zone="$ZONE"; then say "instance exists"; return; fi
  run gc compute instances create "$INSTANCE" --zone="$ZONE" --machine-type="$MACHINE_TYPE" \
    --network-interface="subnet=$NETWORK-$REGION,network-tier=PREMIUM" --tags=mc-worker \
    --image-family=debian-12 --image-project=debian-cloud \
    --boot-disk-size="${DISK_GB}GB" --boot-disk-type=pd-balanced --boot-disk-device-name="$INSTANCE-disk" --no-boot-disk-auto-delete \
    --service-account="$VM_SA" --scopes=cloud-platform \
    --maintenance-policy=MIGRATE --provisioning-model=STANDARD --restart-on-failure \
    --shielded-secure-boot --shielded-vtpm --shielded-integrity-monitoring --deletion-protection \
    --labels=purpose=mc-worker \
    --metadata="enable-oslogin=TRUE,block-project-ssh-keys=true,mc-worker-id=${MC_WORKER_ID:-cloud-worker-1},mc-service-id=${MC_SERVICE_ID:-<unset>},mc-convex-url=${MC_CONVEX_URL:-<unset>},mc-git-ref=${MC_GIT_REF:-<unset>},mc-repo-url=$REPO_URL" \
    --metadata-from-file="startup-script=$HERE/startup-script.sh"
}

summary() {
  step "verify after --execute (read-only)"
  cat <<EOF
  gcloud billing projects describe $PROJECT_ID
  gcloud billing budgets list --billing-account=$BILLING_ACCOUNT --billing-project=$PROJECT_ID
  gcloud compute instances describe $INSTANCE --zone=$ZONE --project=$PROJECT_ID --format='value(status,scheduling.automaticRestart)'
  gcloud functions describe $FUNCTION --gen2 --region=$REGION --project=$PROJECT_ID --format='value(state)'
  guard can really detach (read-only permission test as the guard SA; needs your serviceAccountTokenCreator on it):
    T=\$(gcloud auth print-access-token --impersonate-service-account=$KILLER_SA)
    curl -sS -X POST -H "Authorization: Bearer \$T" -H 'Content-Type: application/json' -d '{"permissions":["billing.resourceAssociations.delete"]}' https://cloudbilling.googleapis.com/v1/billingAccounts/$BILLING_ACCOUNT:testIamPermissions
    curl -sS -X POST -H "Authorization: Bearer \$T" -H 'Content-Type: application/json' -d '{"permissions":["resourcemanager.projects.deleteBillingAssignment","compute.instances.stop"]}' https://cloudresourcemanager.googleapis.com/v1/projects/$PROJECT_ID:testIamPermissions
  drill (no change made):  gcloud pubsub topics publish $TOPIC --project=$PROJECT_ID --message='{"costAmount":200,"budgetAmount":$BUDGET_USD,"budgetDisplayName":"$BUDGET_NAME","drill":true}'
EOF
}

do_teardown() {
  step "teardown ($( [ "$EXECUTE" = 1 ] && echo EXECUTE || echo plan ))"
  if [ "$DELETE_PROJECT" = 1 ]; then
    say "deleting the project removes every resource below (30-day recovery window: gcloud projects undelete)"
    run gcloud projects delete "$PROJECT_ID"
    return
  fi
  q gc compute instances describe "$INSTANCE" --zone="$ZONE" && {
    run gc compute instances update "$INSTANCE" --zone="$ZONE" --no-deletion-protection
    run gc compute instances delete "$INSTANCE" --zone="$ZONE" --keep-disks=all
  }
  if [ "$DELETE_DISK" = 1 ]; then run gc compute disks delete "$INSTANCE-disk" --zone="$ZONE"
  else say "disk $INSTANCE-disk kept (holds the accounting journal); add --delete-disk after exporting it"; fi
  run gc functions delete "$FUNCTION" --gen2 --region="$REGION"
  run gc pubsub topics delete "$TOPIC"
  local b; b="$(gcloud billing budgets list --billing-account="$BILLING_ACCOUNT" --billing-project="$PROJECT_ID" --filter="displayName=$BUDGET_NAME" --format='value(name)' 2>/dev/null || true)"
  [ -z "$b" ] || run gcloud billing budgets delete "$b" --billing-project="$PROJECT_ID"
  local s; for s in "${SECRETS[@]}"; do run gc secrets delete "$s"; done
  say "billing stays linked until you unlink: gcloud billing projects unlink $PROJECT_ID  (stops all charges)"
}

require_gate
preflight
case "$MODE" in
  plan|apply)
    ensure_project; ensure_apis; ensure_network; ensure_identities; ensure_secrets; ensure_logging
    ensure_enforcement; ensure_budget; ensure_quota_fence; ensure_vm; summary ;;
  teardown) do_teardown ;;
esac
[ "$EXECUTE" = 1 ] || say $'\n(dry run: nothing was created or changed)'
