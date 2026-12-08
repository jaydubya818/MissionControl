# MyEve/Sofie integration contract (roadmap Phase 6)

This is an index plus one addition, not a redefinition. The analysis, gap matrix and end-to-end plan are in
`docs/qualification/workstreams/ws-F.md` (PR #255, draft on #250); connection lifetime and owner connect are PR #264; the
per-installation receivers are PR #250. The contract below is what already exists in `convex/sofieEnterprise.ts` and
`convex/sofieExecutionPermits.ts` on this line.

## How a MyEve/Sofie request becomes a Mission
| Step | Operation | Authority | Boundary |
| --- | --- | --- | --- |
| 1 | `enterprise.propose` (stable `intentKey`, `budgetMicrousd: 0`) | per-connection HMAC envelope | proposal only; `executionAuthority: NONE` |
| 2 | Owner `sofieEnterprise:decide AUTHORIZE_DRAFT` in Mission Control | authenticated owner session | **human**; not callable by the application |
| 3 | `enterprise.submit` (proposal digest must equal the authorized digest) | envelope + owner authorization | creates one DRAFT Mission (`idempotencyKey sofie-proposal:<id>`); retries return the same Mission |
| 4 | Mission planning, **Plan approval**, WorkOrder release, dispatch, verification, acceptance | Mission Control owner decisions | unchanged canonical path; the application cannot reach it |
| 5 | `enterprise.read` / `inspect` (poll), `readPermitStatus`, `requestPermitCancel` | envelope | read or reduce authority only |
| 6 | `enterprise.result` bound to the exact Plan digest | envelope; **response HMAC-signed** | evidence return |

Authentication: HMAC-SHA256 over the canonical service-command envelope (`mc-service-command-v1`), TTL at most 5 minutes,
`repositoryId = connection:<id>`. Evidence return: only `enterprise.result` is signed; `read`, `inspect` and permit status are
unsigned and informational (ws-F).

## Typed client (this change): `packages/shared/src/sofieEnterpriseClient.ts`
Thin, no new endpoint, no new authority. It validates each request with the server's own `validateEnterpriseRequest` before
signing, builds the envelope exactly as `authorizeSofieApplicationCommand` verifies it, and verifies every response: identity
(application, connection, project), `responseDigest`, freshness, `executionAuthority: NONE`, and for Results the connection HMAC
bound to the request's `commandId` and `requestDigest`. It also implements ws-F's "MyEve change needed" items 2-3:
`requestPermitCancel` with `permitCancelCorrelationId(workId, generation)` (deterministic, so a retry replays) and
`readPermitStatus`. It exposes no execute, approve, accept or dispatch method (a test enforces the absence).

## Not done (needs MyEve or the owner; ws-F open items still apply)
Wiring the client into MyEve (`apps/eve/lib/missioncontrol/installed-client.ts`), Postgres tests non-skippable in consumer CI,
project discovery, event push, the single-scheduler boundary, the fresh-commandId second-admission defect, and contract
renumbering when #250/#255/#251/#248 integrate. No live MyEve or Sofie call was made; no phase is qualified by this.
