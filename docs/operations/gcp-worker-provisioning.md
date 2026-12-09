# GCP worker provisioning: verified pricing, spend cap, teardown

Stacks on `docs/operations/cloud-worker-deployment.md` (PR #279) and `docs/qualification/cloud-host-inventory.md` (PR #282, option B).
**Nothing here has been provisioned.** No project, API, VM, secret or billing change exists. `infra/cloud-worker/gcp/provision.sh`
defaults to a read-only plan and refuses `--execute` without a human gate (below). Provisioning waits for WO-002 delivery, PR #279 merged
and a qualified Linux image.

Authorization (Jay): project `mission-control-worker`, billing account `01FDBF-6A554C-2E8CB4`, `us-central1`, `e2-standard-2`
(2 vCPU, 8 GB), 100 GB `pd-balanced`, **$75 per month** infrastructure budget, only if verified pricing stays within it.

## Verified pricing (retrieved 2026-12-07 and 2026-12-08)

Source: Cloud Billing Catalog API (`https://cloudbilling.googleapis.com/v1/services/<id>/skus?currencyCode=USD`), read with the
authenticated gcloud identity. It is Google's machine-readable price list behind the public pricing pages. The public pages
(`cloud.google.com/compute/all-pricing`, `/vpc/network-pricing`, `/stackdriver/pricing`) were **not fetched** (fetch was not approved), so
the table cites SKU ids instead. Free-tier allowances come from the catalog's tier boundaries.

| Item | Rate (SKU) | Basis | 744 h month |
| --- | --- | --- | --- |
| E2 core, us-central1 | $0.02181159 per vCPU-h (`CF4E-A0C7-E3BF`) | 2 vCPU | |
| E2 RAM, us-central1 | $0.00292353 per GiB-h (`F449-33EC-A5EF`) | 8 GiB | |
| **VM e2-standard-2** | $0.06701142/h (computed) | 730 h = $48.92; 744 h | **$49.86** |
| Balanced PD, us-central1 | $0.10 per GiB-month (`6AE1-525F-8B80`) | 100 GiB | **$10.00** |
| External IPv4 on a running standard VM | $0.005/h (`C054-7F72-A02E`, global) | ephemeral IP, 744 h | **$3.72** |
| Reserved but unused static IP | $0.01/h (`66A2-68EA-56BE`) | **not used** (no reservation) | $0 |
| Internet egress, Americas to Americas | first 1 GiB free, then $0.12/GiB (`F274-1692-F213`) | allowance 20 GiB | **$2.28** |
| Cloud Logging ingestion | first 50 GiB per project free, then $0.50/GiB (`143F-A1B0-E0BE`) | no agent, WARNING+ only | $0 |
| Cloud Logging retention | $0.01/GiB-month beyond default (`F4AE-5A52-ACE3`) | `_Default` set to 7 days | $0 |
| Secret Manager | 6 active versions free, then $0.06 each (`7756-ADEF-84F4`); access ops first 10,000 free then $0.03 per 10,000 (`EBA7-264F-2D2C`) | 2 versions, about 6,000 reads (15-minute sync) | $0 |
| Artifact Registry storage | first 0.5 GiB free, then $0.10/GiB-month (`8502-299A-ABAF`) | function build image, allow 1 GiB | **$0.05** |
| Cloud Storage (function source) | $0.022/GiB-month dual-region upper bound (`141D-1A1B-38E1`) | under 0.1 GiB | **$0.01** |
| Cloud Build | e2-standard-2 build minutes first 2,500 free, then $0.006/min (`A464-9020-6404`) | a few builds | $0 |
| Pub/Sub | first 10 GiB free, then $40/TiB (`027D-B6C7-CCA2`) | kilobytes | $0 |
| Cloud Run functions (guard) | request-based CPU $0.000024/vCPU-s (Cloud Run SKU `4856-B847-F1EB`, proxy) | a few hundred short runs | **$0.05** allowance |
| **Planned worst case (no incident)** | | | **$65.97** |

Typical month (730 h, 5 GiB egress): about $63.1.

Not verified, stated plainly: (1) the catalog encodes the external IP tier as `0 -> $0, 744 -> $0.005`; I charged $0.005/h for every
hour, which is the conservative reading. (2) Cloud Run functions have no us-central1 SKU in the functions service listing; the Cloud Run
services CPU rate is used as a proxy and a flat $0.05 allowance covers it. (3) Free-tier request and vCPU-second grants for functions
were not read; the allowance assumes none. (4) Existing budgets on the billing account could not be listed before enabling
`billingbudgets` on a quota project, so pre-existing budgets are unknown. (5) Committed-use and sustained-use discounts are ignored.

## Is it within $75?

**Yes for the plan: $65.97, headroom $9.03.** Fixed cost (VM + disk + IP) is $63.58 for a 744-hour month; everything else is egress.
Break-even is about 95 GiB of internet egress per month. The worker is outbound-only HTTPS (Convex, GitHub, model API), so egress is
expected in single-digit GiB, but the model API payloads and `git push` volume are unmeasured.

### The cap is bounded, not absolute

A budget never caps spend (Google Cloud: "Disable billing usage with notifications"). Billing data lags by hours, so the guard acts on
data that is already stale. Bound on a bad month:

| Mechanism | Trigger | Effect |
| --- | --- | --- |
| Alerts (email to billing admins + Pub/Sub) | 50%, 90%, 100%, 150% of actual; 100% of forecast | notify only |
| Stop VM (`mc-budget-guard`) | cost >= $75 | VM stops; compute and IP accrual end, disk continues at about $0.33/day |
| Detach billing (same function) | cost >= $112.50 | project loses its billing account; all services stop; re-link is manual |
| Quota fence | always | `CPUS_ALL_REGIONS` = 2, so no second VM or larger machine can start |
| Structure | always | one VM, one disk, no static IP, no NAT, no load balancer, no GPU, dedicated project |

Incident bound: **cost at trigger ($75) + lag overshoot + disk carry.** Burn while running is $0.072/h ($1.73/day plus egress), so a
24 h data lag overshoots by about $1.73 and 48 h by about $3.46. After the stop, the disk adds up to $0.33/day for the rest of the month
(at most about $10). Worst plausible incident total is therefore about $75 + $3.5 + $10 = $88.5, and the 150% detach is the backstop if
something other than the VM is accruing. This is what "within budget" honestly means here: the planned month is under $75, an incident
is bounded near it, and nothing guarantees it.

The guard is level-triggered: every budget notification re-evaluates `costAmount / budgetAmount`, so a VM someone restarts after a
breach is stopped again. It never restarts anything; month rollover resets cost but the VM stays stopped until a human starts it.

## What `provision.sh` does

| Step | Detail |
| --- | --- |
| Preflight | gcloud identity, billing account open, `testIamPermissions` for `billing.resourceAssociations.create/delete` and `billing.budgets.create/list` (read-only) |
| Project | create `mission-control-worker`, link billing account |
| APIs | compute, pubsub, billingbudgets, cloudbilling, secretmanager, cloudfunctions, run, cloudbuild, artifactregistry (the guard's build image only), eventarc, cloudquotas, iam |
| Network | dedicated custom VPC; only ingress rule is IAP SSH (35.235.240.0/20) to tag `mc-worker`; default network and its permissive rules deleted |
| Identities | `mc-worker-vm`: `logging.logWriter` plus `secretAccessor` on its two secrets only. `mc-budget-guard`: custom role (instances get/list/stop), `billing.projectManager` on the project and on the billing account |
| Secrets | two empty Secret Manager containers (`mc-service-command-secret`, `mc-orchestration-api-token`). Values are added by hand; the script never touches values |
| Logging | `_Default` retention 7 days; exclusion drops anything below WARNING |
| Enforcement | Pub/Sub topic, gen2 function from `infra/cloud-worker/gcp/killer/`, pinned to this project, instance and billing account |
| Budget | $75/month, calendar month, scoped to this project, credits excluded (gross), thresholds above |
| Quota fence | Cloud Quotas REST preference; failure is reported and left for a human, not worked around |
| VM | e2-standard-2, Debian 12, 100 GB pd-balanced boot and data disk with `--no-boot-disk-auto-delete`, shielded VM, OS Login, deletion protection, automatic restart, live-migrate, not preemptible |
| Startup | `startup-script.sh` installs Docker, builds the pinned commit of the public repo, fetches secrets to root-owned files, runs the existing compose file under a systemd unit (`restart: unless-stopped` plus unit enabled at boot; `docker compose stop -t 90` on shutdown) |

Secrets reach the container as files under `/etc/mission-control/secrets` (mode 0640, group 1000 = the image's `node` user), refreshed
every 15 minutes by a systemd timer; the HMAC secret is re-read per command, so rotation needs no restart. No secret is in metadata,
compose, the image or this repo.

### Commands

```sh
# read-only plan (default); safe any time
infra/cloud-worker/gcp/provision.sh plan

# after the human gate; non-secret inputs only
MC_PROVISION_GATE=wo002-delivered-pr279-merged-linux-image-qualified \
MC_SERVICE_ID=<registered service id> MC_CONVEX_URL=https://<deployment>.convex.cloud MC_GIT_REF=<40-hex sha> \
  infra/cloud-worker/gcp/provision.sh apply --execute

# then add secret values by hand
printf '%s' "$VALUE" | gcloud secrets versions add mc-service-command-secret --project=mission-control-worker --data-file=-
```

Offline guard tests (no GCP): `python3 -I infra/cloud-worker/gcp/killer/test_main.py`. Post-provision drill (no change made): publish a
message with `"drill":true` to `mc-budget-alerts` (exact command is printed by `plan`); the function logs what it would have done.
The summary also prints a read-only impersonation test that the guard can really stop the VM and unlink billing. Run it before
trusting the 150% rule: that permission set is the least-verified part of this design.

## Teardown

```sh
infra/cloud-worker/gcp/provision.sh teardown                          # plan
infra/cloud-worker/gcp/provision.sh teardown --execute                # VM, function, topic, budget, secrets; disk kept
infra/cloud-worker/gcp/provision.sh teardown --execute --delete-disk  # after exporting the accounting journal
infra/cloud-worker/gcp/provision.sh teardown --execute --delete-project  # everything; 30-day undelete window
gcloud billing projects unlink mission-control-worker                 # stops all charges immediately
```

The disk holds `/var/lib/mc-worker` (the accounting journal). There is no snapshot schedule (about $0.05/GiB-month if added); losing the
disk loses the journal.

## Open items before `--execute`

1. Project id `mission-control-worker` may already be taken globally; `gcloud projects describe` cannot distinguish "taken" from "absent".
2. The image has no Playwright Chromium and no Linux Codex pin (`CODEX_RUNTIME_NOT_QUALIFIED_FOR_PLATFORM:linux-x64`); the VM can host
   the control loop only until those land (PR #279 and the inventory list them).
3. Per-id service secret on Convex, egress allowlist (requirements R4) and the worker-side behaviours are outside this change.
4. First `functions deploy` can fail on Eventarc/IAM propagation delay in a new project; re-running the script is safe.
5. Quota preference id and the guard's billing permissions are unverified until a human-approved first run.

## Sources

| Fact | Source |
| --- | --- |
| All prices | Cloud Billing Catalog API, services `6F81-5844-456A` (Compute Engine), `E505-1604-58F8` (Networking), `5490-F7B7-8DF6` (Logging), `EE82-7A5E-871C` (Secret Manager), `149C-F9EC-3994` (Artifact Registry), `A1E8-BE35-7EBC` (Pub/Sub), `152E-C115-5142` (Cloud Run), `29E7-DA93-CA13` (Run functions), `8B5D-EF7D-EB12` (Cloud Build), `95FF-2EF5-5EA1` (Cloud Storage) |
| Budgets do not cap; stop and detach pattern and its lag caveat | https://docs.cloud.google.com/billing/docs/how-to/disable-billing-with-notifications (cited by PR #282) |
| Billing account state and permissions | `gcloud billing accounts describe 01FDBF-6A554C-2E8CB4` (open, USD); `billingAccounts/01FDBF-6A554C-2E8CB4:testIamPermissions` returned `billing.resourceAssociations.create`, `.delete`, `billing.budgets.create`, `.list`; IAM policy lists `jaydubya818@gmail.com` as `roles/billing.admin`; no organization (`gcloud organizations list` empty) |
| Worker requirements, compose, entrypoint | PR #279 (`infra/cloud-worker/*`, `docs/operations/cloud-worker-deployment.md`), PR #282 |
