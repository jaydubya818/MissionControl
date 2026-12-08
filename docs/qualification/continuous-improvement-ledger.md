# Continuous improvement ledger

Defects found during the Mission Control qualification, recorded as governed improvement candidates. Source of truth:
`continuous-improvement-ledger.json`; this table is generated from it and a test requires every id to appear here.
Status values: FIXED (change merged on the integration line, with a test or commit cited), MITIGATED, IN_PROGRESS, PARTIAL.
A measurement is labelled as such and is not a repository test. Governance context: PR #256 (`ws-GH.md`) tested the learning lifecycle
(human-only promotion, rollback, digest-bound evals); candidates here follow it: status `OPEN` (pending human approval),
`acceptanceAuthority: false`, `proposalOnly: true`.

| id | status | risk | candidate type | evidence | remaining gap |
|---|---|---|---|---|---|
| `service-dispatch-authorization` | FIXED | HIGH | MODIFY_GATE | `428c4e4`; `convex/__tests__/serviceDispatchAuthorization.test.ts` | None recorded. |
| `corrective-iteration-off-by-one` | FIXED | MEDIUM | MODIFY_GATE | `864715b`; `convex/__tests__/missionGovernance.test.ts` | The cap-raise workaround (raiseCorrectiveIterationCap) stays audited and unchanged by design. |
| `excessive-idle-polling` | FIXED | LOW | CHANGE_RETRY_POLICY | `7abfdd7`; `apps/orchestration-server/src/__tests__/idlePollGate.test.ts`; measurement: Idle worker-attributable calls 84/min before, 13.8/min after over 15 minutes (roadmap Session 5; measured on adept-goldfish-756, not a repository test) | Browser UIs add 10-40 calls/min per open tab; an always-open UI plus active Attempts may exceed 1M/month. Plan decision is the owner's. |
| `shared-deployment-collision` | MITIGATED | HIGH | ADD_DETERMINISTIC_GATE | `e1567f5`; `37ef0a1` | Enforcement is procedural plus a script; nothing prevents a direct convex deploy from another checkout. Candidate: a deployment-side check of the deployed revision against the integration SHA. |
| `human-dependent-verification-handoff` | IN_PROGRESS | MEDIUM | ADD_DETERMINISTIC_GATE | `375a004`; `00634bb`; `convex/__tests__/validatorCandidateVerification.test.ts` | No live end-to-end validator run is recorded. Human acceptance of WO-001 stays a deliberate gate and is not bypassed. |
| `planner-validators-without-verification-contract` | FIXED | MEDIUM | ADD_DETERMINISTIC_GATE | `b4ccca7`; `apps/orchestration-server/src/__tests__/missionPlanningContract.test.ts`; `convex/__tests__/missionPlan.test.ts`; `convex/__tests__/missionWorkOrderContract.test.ts` | None recorded. |
| `worker-persistence-across-mac-restarts` | PARTIAL | MEDIUM | CHANGE_TOOL_CONFIG | `apps/orchestration-server/src/__tests__/cloudWorkerPreflight.test.ts`; `infra/cloud-worker/local-container-test.sh` | No cloud host exists; Codex has no qualified linux digest, so a cloud worker cannot run Codex Attempts. A Mac reboot has not been tested end to end. The LaunchAgent plist is not versioned. |
| `built-artifact-esm-import` | FIXED | MEDIUM | ADD_DETERMINISTIC_GATE | `infra/cloud-worker/local-container-test.sh` | Verify that CI runs `pnpm run smoke:orchestration-start` against the built artifact. |
| `orchestration-dockerfile-unbuildable` | FIXED | LOW | ADD_DOCUMENTATION | `infra/cloud-worker/local-container-test.sh` | No CI job builds the image. |

## Filing as governed candidates

`node scripts/qualification/file-improvement-candidates.mjs` (dry run only, no network, no Convex call) prints each entry as a
`metaLoopSuggestions` record: `status: OPEN`, `acceptanceAuthority: false`, `payload.proposalOnly: true`, deterministic `dedupeKey`.
There is no `--apply`. The existing creation path (`factoryMemory` proposal mutation) is human-authorized and needs a Context
Package; a service-authorized ingest would be a new governed mutation, which is an owner decision. Review, approval, promotion
and rollback stay with the existing human-only paths (`metaLoop.resolve`, Factory Version activation).
