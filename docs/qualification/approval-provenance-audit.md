# Approval provenance audit (R6)

Scope: every WorkOrder revision on the qualification deployment (`adept-goldfish-756`) whose applying
record carries no identified human (`approvedBy` empty or the literal `operator`). Nothing in the
database was edited. This file is the reconciliation record; nothing here is retroactive approval.

## Root cause

`approveWorkOrderRevision` took `approvedBy` as an optional client argument and recorded it verbatim.
The signed-in operator was verified (`requireAuthorizedDeliveryScope`, `APPROVE_DELIVERY`) but never
read, so a UI approval was recorded as `None` or the fallback string `operator`. Fixed in `5b8003e`:
the approver is the verified membership's operator id, a caller-supplied value is ignored when
authorization is enforced, and the approval fails closed if no operator identity resolves
(`resolveRevisionApprover`, `convex/__tests__/revisionApprover.test.ts`).

## Findings

| Revision | Applied (PT) | Materiality | Result |
| --- | --- | --- | --- |
| WO `...918k53qr` r2 | Tue 12-01 20:14 | BOTH | Applied by an authenticated session; approver not captured |
| WO `...918k53qr` r7 | Fri 12-04 12:01 | BOTH | Applied by an authenticated session; approver not captured |
| WO `...ks8kfqqj` r3 | Sun 12-06 11:34 | NO_ACTION | Not an approval gap: non-material estimate fill applied by policy; no approval is required or claimed |
| Other `operator` applies (r3, r4, r6, r8-r17 of `...918k53qr`; r2, r4 of `...ks8kfqqj`; r4 of WO-002) | | | Same capture defect; approver recorded as the string `operator` |

## Evidence that the r2/r7 applies were authenticated

- A revision can only reach APPLIED through `approveWorkOrderRevision`, which calls
  `requireAuthorizedDeliveryScope(..., APPROVE_DELIVERY)`. With an active operator and no
  anonymous-demo override the deployment is in `ENFORCED` mode (`resolveAuthorizationMode`), so an
  unauthenticated call throws.
- The only operator, `p57gaceb40tbaxnhfcbsndksc18k2vh0`, was provisioned Sat 11-28 08:23 PT, before both
  applies. The deployment holds exactly one operator row.
- `MC_ALLOW_ANONYMOUS_COMPANY_CONTEXT` is not set on the deployment now.

Limit of the evidence: the deployment keeps no history of its environment variables or request
identities, and Convex request logs do not reach back to 12-01 or 12-04. This establishes that an
authenticated principal applied r2 and r7 and that the only possible principal is that operator. It
does not independently prove which person was at the keyboard, so it is not recorded as a named
approval. The owner's chat approvals are corroborating, not primary, evidence.

## Reconciliation decision

- r2 and r7: classify as `AUTHENTICATED_APPLY_APPROVER_NOT_CAPTURED`. No `approvedBy` is written and the
  records stay as they were.
- Publication does not rely on these revisions: the publication approvals are separate HUMAN_REVIEW
  decisions that do record `p57gace...` as approver.
- From `5b8003e` on, every revision approval and the CHANGE_REVIEW it opens carry the verified operator id.
