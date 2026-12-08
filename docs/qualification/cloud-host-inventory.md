# Cloud host inventory: can existing infrastructure host the always-on worker?

Date: 2026-12-07. Base: `origin/integration/qualification-20261207` (`015fe1d`). Requirements read from PR #279's branch
(`origin/claude/cloud-worker-integration`: `infra/cloud-worker/*`, `docs/operations/cloud-worker-deployment.md`,
`docs/qualification/operational-dependencies.md`) and `docs/qualification/cloud-worker-qualification-requirements.md`.
Directive (Jay): before any new hosting commitment, inspect all existing authorized cloud infrastructure.

Method: read-only CLI inspection on the Mac (`gh`, `vercel`, `gcloud`, `aws`, `railway`, `docker`, `tailscale`). Nothing was
created, enabled, rotated or printed. `.worktrees/integrated-qualification` and the live LaunchAgent were not touched.
gcloud's "enable API and retry?" prompts were not answered (non-interactive), so no API was enabled.

## Verdict

**Needs a new host.** No existing authorized resource can host an always-on Linux worker that meets the requirements.
Nothing already running is a Linux VM, container host, or Cloud Run service. Compute Engine, Cloud Run and GKE are not even
enabled in any of the 7 visible GCP projects. The only always-on compute that exists is the Mac, which is the dependency being removed.

## Worker requirements (checklist used for scoring)

| ID | Requirement | Source |
| --- | --- | --- |
| W1 | Always-on Linux process that survives reboot without a human | `docker-compose.cloud-worker.yml` (`restart: unless-stopped`, "Docker daemon enabled at boot"); `operational-dependencies.md` section 2 |
| W2 | Persistent volume for accounting journal (`/var/lib/mc-worker`) and checkout root | `cloud-worker-deployment.md` "Persistence"; requirements doc section 4 (R5) |
| W3 | Outbound HTTPS to Convex, GitHub, model endpoint; no inbound port | `cloud-worker-deployment.md` "What runs"; requirements R4 |
| W4 | Node 20+ | `apps/orchestration-server/Dockerfile` pins `node:24.18.1-bookworm-slim` |
| W5 | Playwright Chromium for `TodoAcceptanceBrowserVerifier` | `operational-dependencies.md` row 9: "The cloud Dockerfile does not install Playwright browsers" |
| W6 | Codex CLI linux-x64 or arm64, non-personal auth | requirements section 3 (digests computed, not admitted) and section 4; persistent route admits `openai` or `codex-chatgpt-auth` (`codexExecutorAdapter.ts` line 732), so the `openai` API-key route is the non-personal path |
| W7 | Secrets injected as mounted files (`<NAME>_FILE`) | `cloud-worker-deployment.md` "Identity and credentials" |
| W8 | Docker daemon (compose) on the host; Codex containment probe needs user namespaces (`bwrap`), which a full VM gives and a managed container platform may not | compose file; requirements R3 and section 6 option B |
| W9 | Isolated-container sandbox if the factory definition requires it | Attempts on exe.dev VMs (existing, preview) or docker offline provider (Mac-bound); control loop stays on the worker host (requirements section 1) |

## Inventory and scoring

Legend: Y fits, P partial, N does not fit, ? could not be determined (reason given).

| # | Resource | Owner / product | What exists (evidence) | Billing / budget | W1 | W2 | W3 | W5-W6 | W8-W9 | Missing |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | GitHub Actions hosted runners | Mission Control (repo `jaydubya818/MissionControl`, public) | `gh api .../actions/runners` = 0 runners (none self-hosted); Actions enabled, all actions allowed; user plan field null | Public repo: no minutes charge (per `operational-dependencies.md` section 5) | N | N | Y | P | P | 6 h job cap, no persistent volume, HMAC secret would live in repo secrets (needs owner decision). Cannot be an always-on worker |
| 2 | GitHub Codespaces | account | `gh api user/codespaces` returned 403, needs `codespace` scope (`gh auth refresh -s codespace`) | ? | ? | ? | Y | ? | ? | Not inspected (CLI scope). Codespaces idle-stop by design, so W1 fails regardless |
| 3 | Vercel (team `jaydubya818`, 20 projects incl. `mission-control-factory-qualification`; team `myeve-beta` has 0 projects) | Mission Control UI plus other products | `vercel project ls` | Plan not shown by CLI | N | N | Y | N | N | Serverless only; no long-running process, volume or Docker. UI host only |
| 4 | Convex deployment `adept-goldfish-756` (dev) | Mission Control control plane | `operational-dependencies.md` row 12; `~/.convex/config.json` exists (token not read) | Free plan, crons cut to stay on it (same doc) | Y (control plane) | Convex storage | n/a | N | N | Convex actions are short serverless functions: no Chromium, no Codex binary, no Docker. It is the state authority, not a worker host |
| 5 | GCP project `relay-local-qualification` | Relay | `gcloud projects list`; billing enabled on `01FDBF-6A554C-2E8CB4`; compute, run, container APIs not enabled; no VMs/services/clusters (errors captured) | Billing linked | N | N | n/a | N | N | No compute exists. Other product: needs Jay's say-so |
| 6 | GCP `flatratepa-staging` | FlatRatePA | Same checks; billing enabled; compute/run/GKE APIs not enabled | Billing linked | N | N | n/a | N | N | No compute. Other product |
| 7 | GCP `flatratepa-production` | FlatRatePA | billing disabled; compute/run/GKE APIs not enabled | **Billing disabled** | N | N | n/a | N | N | Not usable without re-linking billing. Other product, production |
| 8 | GCP `fairhome-backups` | FairHome | billing disabled; compute/run/GKE APIs not enabled | **Billing disabled** | N | N | n/a | N | N | Not usable without re-linking billing. Other product |
| 9 | GCP `hermes-workspace-493120` | Hermes | billing enabled; no compute APIs | Billing linked | N | N | n/a | N | N | No compute. Other product |
| 10 | GCP `gen-lang-client-0426693890`, `gen-lang-client-0702557355` | Gemini API keys (auto-created) | billing enabled; no compute APIs | Billing linked | N | N | n/a | N | N | No compute. Not a hosting project |
| 11 | GCP billing account `01FDBF-6A554C-2E8CB4` ("My Billing Account", open) | Jay (single account, 5 of 7 projects linked) | `gcloud billing accounts list`, `gcloud billing projects describe` | **Budgets unreadable**: `gcloud billing budgets list` fails because `billingbudgets.googleapis.com` is disabled on the CLI's quota project. Enabling it is a change, so not done | n/a | n/a | n/a | n/a | n/a | Existing budgets/quotas unknown. This is the account a new project would link to (matches recommended option B, requirements section 6) |
| 12 | AWS profiles `fdlc-qualification`, `-management`, `-identity-delegated-bootstrap`, `-qualification-identity-admin`, `-identity-admin` (us-east-1) | FDLC | `aws configure list-profiles`; `aws sts get-caller-identity --profile <each>` fails: SSO session expired | ? | ? | ? | ? | ? | ? | **Blocked by CLI auth**: needs interactive `aws sso login` by Jay. Also FDLC-owned, not Mission Control. Default (no-profile) credentials: none |
| 13 | Railway | not authorized per roadmap | `railway whoami` = Unauthorized; only `packages/telegram-bot/railway.json` in repo | ? | ? | ? | ? | ? | ? | **Blocked by CLI auth**; roadmap records it as not authorized |
| 14 | exe.dev (per-Attempt VMs) | Mission Control (preview, qualification-only) | `operational-dependencies.md` row 11; requirements section 1; no CLI/config on the Mac (`ssh exe.dev` failed host-key verification, not pursued) | Cost unknown (`providerCostUsd: null` in every record) | ? | ? | Y | Y (Codex linux-x64 in image) | Y | Disposable per-Attempt VM, not a control-loop host; its control loop is still the Mac worker. Whether a long-lived exe.dev VM is allowed is unverified (requirements option D) |
| 15 | Docker Desktop on the Mac | Mac | `docker info`: aarch64, 16 CPUs, 8.3 GB, runc | none | N | N | Y | P | P | Mac-bound; the dependency being removed |
| 16 | Tailscale | tailnet `tail64fe3c.ts.net`, one node (the Mac, `fairhome`) | `tailscale status` | free tier assumed | n/a | n/a | n/a | n/a | n/a | No second node. Not a host |
| 17 | DigitalOcean, Hetzner, Fly, Render, Netlify, Cloudflare Wrangler, Azure, Heroku CLIs | none | `command -v` returns nothing | n/a | n/a | n/a | n/a | n/a | n/a | No account evidence |
| 18 | Terraform | `~/.terraform.d` holds only `checkpoint_*` and `credentials` (contents not read) | `ls` | n/a | n/a | n/a | n/a | n/a | n/a | Tooling only, no state found |
| 19 | The Mac (LaunchAgent) | Mission Control | `operational-dependencies.md` sections 1-2 | none | N (FileVault, no auto-login, sleep) | Y | Y | darwin-arm64 only | P | The thing to replace |

Not inspected and why: Codespaces (CLI scope), AWS (expired SSO), Railway (not logged in), GCP budgets (API disabled on quota project),
Vercel plan limits (CLI does not expose), Convex deployment list (only the one deployment documented in the repo was used).

## Recommendation: one new host

**A dedicated GCP project for Mission Control, linked to the existing billing account, with one always-on Compute Engine VM.**
This is option B from `cloud-worker-qualification-requirements.md` section 6. It is the only option that gives W1 to W8 together:
a full VM (user namespaces for the Codex `bwrap` probe, Docker daemon, persistent disk). A managed container platform
(Cloud Run, Fly, Railway) fits poorly because the worker needs a persistent volume and nested sandboxing (same section).

| Setting | Value |
| --- | --- |
| Project | New `mission-control-worker` (not an existing product's project), billing account `01FDBF-6A554C-2E8CB4` |
| Region / zone | `us-central1-a` |
| Machine | `e2-standard-2` (2 vCPU, 8 GB): Node 24 server plus headless Chromium plus one Codex child |
| Disk | 100 GB `pd-balanced` boot and data disk, `auto-delete=no`, mounted for `/var/lib/mc-worker` and the checkout root |
| OS / runtime | Debian 12, Docker Engine enabled at boot, `infra/cloud-worker/docker-compose.cloud-worker.yml` unchanged (`restart: unless-stopped`) |
| Network | No external ingress (no firewall rule opening any port); egress only. Add the R4 egress allowlist before any canary |
| Identity | VM service account with no project roles except log writing; secrets as root-owned files under `MC_SECRETS_DIR`. Worker uses its existing HMAC service identity; model route is the `openai` API-key route, not `codex-chatgpt-auth` |
| Image additions needed (not part of this decision) | Playwright Chromium, Codex linux-x64 pin and Convex-side runtime admission, per-id service secret (requirements sections 3 and 5, `operational-dependencies.md` section 4 and 5) |

### Expected monthly cost

| Item | Monthly | Source |
| --- | --- | --- |
| `e2-standard-2`, us-central1, on-demand, 730 h | $48.92 ($0.067/h) | gcloud-compute.com e2-standard-2 page, retrieved 2026-12-07 |
| 100 GB `pd-balanced` | about $10 | GCP list price of $0.10 per GB-month, **from memory of the public price list, not re-verified in this run** |
| Egress | under $1 | Outbound-only HTTPS to Convex, GitHub and the model API; no bulk transfer expected |
| **Total** | **about $59 per month** | A 1-year committed-use discount would lower the VM line; not recommended before the canary |

The model API spend (OpenAI route) is separate and already governed by `maxCostUsd` and the accounting journal.

### Enforceable spending controls

A Google Cloud budget alone only notifies; it does not cap (Google Cloud docs, "Disable billing usage with notifications"). So:

1. **Budget alerts**: budget scoped to the new project only, amount $75, alerts at 50%, 90%, 100%, to Jay's email.
2. **Stop mechanism (the hard cap)**: budget publishes to a Pub/Sub topic. A small Cloud Run function subscribed to it
   stops the VM at 100% and, as a backstop, removes the project's billing account at 150% (documented method: clears
   `billingAccountName`). Because the project is dedicated, this cannot affect FairHome, FlatRatePA, Relay or MyEve.
   Caveats from the same page: notifications lag, so it does not guarantee spend stays under the budget; disabling billing stops
   all services and may irretrievably delete resources; re-enabling is manual. The function needs billing-account
   permissions, which is why it must be approved by the billing admin (Jay). This function itself is a (negligible) new resource.
3. **Quota fence**: set the project's `CPUS` regional quota to 2 (us-central1) and 0 elsewhere, so a mistake or leaked key cannot
   start a larger fleet. Quota decreases are made in the console and are reversible by Jay only.
4. **Structural limits**: one VM, one disk, no external IP reservation beyond the ephemeral one, no GPUs, no Cloud NAT, no load balancer.
5. **Pre-flight**: enable `billingbudgets` on the billing admin's own quota project first; the current CLI cannot even list
   existing budgets, so existing budget settings on `01FDBF-6A554C-2E8CB4` are unknown.

### The exact minimal human decision

Jay approves, in one sentence: "Create GCP project `mission-control-worker` on billing account `01FDBF-6A554C-2E8CB4`, one
`e2-standard-2` in `us-central1-a` with a 100 GB disk, capped at $75 per month by the budget stop-function above."
Everything else (image, Linux Codex admission, canary) follows from the existing roadmap decision and needs no further spend approval.

Independent of the spend decision, an owner decision is still required to admit a Linux Codex platform and a per-id service secret on Convex;
without those, a host that exists still cannot run Attempts (`CODEX_RUNTIME_NOT_QUALIFIED_FOR_PLATFORM:linux-x64`).

## What this inventory cannot rule out

- Existing AWS (FDLC) capacity: SSO expired. `aws sso login --profile fdlc-qualification` by Jay would let it be read-only inspected. It is
  FDLC-owned, so using it for Mission Control needs Jay's say-so, and it would still be a new paid resource there.
- Railway: not logged in and recorded as not authorized, so excluded.
- GitHub Codespaces: scope missing. Cannot be always-on in any case.
- Whether a long-lived exe.dev VM is permitted and its price: no evidence in the repo or on the Mac.
- Existing GCP budgets and quotas on the billing account: not readable without enabling an API.

## Sources

| Fact | Source |
| --- | --- |
| Worker spec, persistence, secrets, restart semantics | `docs/operations/cloud-worker-deployment.md`, `infra/cloud-worker/docker-compose.cloud-worker.yml`, `apps/orchestration-server/Dockerfile` on `origin/claude/cloud-worker-integration` |
| Mac dependencies, no Playwright in image, no Linux Codex, hosting candidates | `docs/qualification/operational-dependencies.md` on the same branch |
| Linux digests, hosting options A to E, R1 to R8, exe.dev status | `docs/qualification/cloud-worker-qualification-requirements.md` on the integration branch |
| Owner decision pending | `docs/qualification/autonomous-factory-roadmap.md` line 158 |
| Admitted Codex routes | `apps/orchestration-server/src/codexExecutorAdapter.ts` lines 730 to 736 |
| GCP projects, billing flags, API/instance checks | `gcloud projects list`, `gcloud billing accounts list`, `gcloud billing projects describe`, `gcloud compute instances list`, `gcloud run services list`, `gcloud container clusters list` on 2026-12-07 |
| GitHub runners, plan, Codespaces scope | `gh api repos/jaydubya818/MissionControl/actions/runners`, `.../actions/permissions`, `gh api user`, `gh api user/codespaces` |
| Vercel teams and projects | `vercel whoami`, `vercel teams ls`, `vercel project ls` |
| AWS, Railway, Docker, Tailscale | `aws configure list-profiles`, `aws sts get-caller-identity --profile ...`, `railway whoami`, `docker info`, `tailscale status` |
| e2-standard-2 price | https://gcloud-compute.com/e2-standard-2.html (retrieved 2026-12-07) |
| Budget does not cap; disable-billing mechanism and caveats | https://docs.cloud.google.com/billing/docs/how-to/disable-billing-with-notifications |
