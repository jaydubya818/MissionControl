# Revision approval lifecycle: one governance decision, one approval

Evidence (read-only, `adept-goldfish-756`): WO-002 r4 was approved with `approveWorkOrderRevision`
(`REVISION_APPROVED`, `REVISION_APPLIED`) and, in the same millisecond, a second decision
`CHANGE_REVIEW` / "Approve revision 4" / `source: revision-application` was created `PENDING`, leaving the
WorkOrder `AWAITING_APPROVAL`. The validator-handoff dispatcher only reads `READY` WorkOrders
(`convex/lib/validatorHandoff.ts`, `by_project_state ... "READY"`), so the human had to approve r4 a second time.

## Where CHANGE_REVIEW comes from

| Step | Code | Effect |
| --- | --- | --- |
| Impact | `evaluateRevisionImpact`, `convex/lib/workOrderRevision.ts:272` | `impactedApprovalTypes` = the revision's `requiredApprovals`, else `RISK_REVIEW` (risk HIGH/CRITICAL), else **`CHANGE_REVIEW`**. Only when `requiresReapproval` (materiality REAPPROVAL or BOTH). |
| Filing | `requestWorkOrderRevisionHandler`, `workOrders.ts:5831` | Stores the revision `PENDING_APPROVAL` (a service can only file, never apply). `NO_ACTION` materiality is applied at once by policy. |
| Apply | `applyRevisionToWorkOrder`, `workOrders.ts:1642` | Revokes prior approvals of impacted types, writes `requiredApprovals` = snapshot plus impacted types, sets state via `nextStateAfterRevision` (`AWAITING_APPROVAL` when reapproval is required), then opens one `PENDING` decision per impacted type (`createPendingApprovalForRevision`, `workOrders.ts:1540`, requestedAction "Approve revision N"). |
| Gate | `deriveApprovalStatus` / `evaluateAcceptance`, `convex/lib/workOrderGovernance.ts` | Every type in `requiredApprovals` needs its latest decision `APPROVED`/`CONDITIONAL`; otherwise `approvalStatus` is `PENDING` and `refreshWorkOrderGovernance` (`workOrders.ts:1310`) keeps the WorkOrder `AWAITING_APPROVAL`. When all are satisfied and no run is active it moves `AWAITING_APPROVAL` to `READY`. |
| Decide | `decideApprovalDecision`, `workOrders.ts:5020` | Requires `APPROVE_DELIVERY`; the approver is derived from `membership.operatorId` (never a caller value). It only patched the decision and refreshed governance. |

## Redundant or distinct?

`approveWorkOrderRevision` (`workOrders.ts:5975`) and a `CHANGE_REVIEW` decision are **redundant**:

- Same authority: both require `APPROVE_DELIVERY` on the same workspace and record the same verified `operatorId`.
- Same subject: the decision's requestedAction is literally "Approve revision N" for the revision the operator just approved.
- No different information: the decision is created at apply time, after the revision content was reviewed and approved.
- Both ended up "approved by the same operator" in WO-001 r5 and WO-002 r4.

Other impacted types are **distinct** and unchanged: `RISK_REVIEW` (changed risk), `HUMAN_REVIEW` (publication,
also added by scope policy to every mutating dispatch), and any custom boundary approvals (for example cost or
schema review labels). They guard different risks; approving a revision does not stand in for them.

## Lifecycle now

An authenticated, authorized human approval of a revision (`approveWorkOrderRevision`) or of a CHANGE_REVIEW filed
against a pending revision (`decideApprovalDecision`, `metadata.revisionId`) is one transaction:

| Transition | Actor in audit | Result |
| --- | --- | --- |
| Service files a revision (`requestWorkOrderRevisionServiceInternal`) | `REVISION_REQUESTED`, `SYSTEM`, `actorId` = service | `PENDING_APPROVAL`; a service cannot approve and cannot file `NO_ACTION`. |
| Human approves via `approveWorkOrderRevision` | `REVISION_APPROVED`, `HUMAN`, verified operator id (caller `approvedBy` ignored when authorization is enforced; fails closed without an operator id) | Revision applied; prior approvals of impacted types `REVOKED`. |
| Same mutation, impacted type `CHANGE_REVIEW` | `APPROVAL_APPROVED`, `HUMAN`, same operator | One `CHANGE_REVIEW` decision recorded `APPROVED` (`recordRevisionChangeReviewApproval`, `workOrders.ts:1597`), bound to the new revision number, `metadata.source = "revision-approval"`. No `PENDING` twin. |
| Same mutation, other impacted types | `APPROVAL_REQUESTED`, `SYSTEM` | `PENDING` decisions as before; WorkOrder stays `AWAITING_APPROVAL` until each is decided. |
| End of apply | `REVISION_APPLIED`, `HUMAN`, operator, `metadata.authority = HUMAN_APPROVAL`, `metadata.requestedBy` = filer | `refreshWorkOrderGovernance` moves the WorkOrder to `READY` if nothing else is pending (no active run); an active run keeps `BLOCKED` as before. |
| Human approves the CHANGE_REVIEW filed against a pending revision | `REVISION_APPROVED` (with `approvalDecisionId`), then the decision `APPROVED` | Revision approved and applied first (so its own revocation pass cannot revoke the decision), decision re-bound to the new revision number. Rejecting it leaves the revision pending. |
| `NO_ACTION` materiality | `REVISION_APPLIED`, `SYSTEM`, `actorId = policy:no-action-materiality`, `metadata.authority = POLICY` | Applied by policy; no approval is required or claimed, no `REVISION_APPROVED`. Previously logged as `HUMAN`. |
| Approve an already `APPLIED` revision again | none | Returns `alreadyApplied: true`; nothing written. |
| Decide a CHANGE_REVIEW that is already `APPROVED` | none | `cannot transition from APPROVED`; transaction rolls back, no duplicate. |
| Pending decision created before this change (for example `m97e2gav...`) | normal `APPROVAL_APPROVED` | No `metadata.revisionId`, so `decideApprovalDecision` behaves exactly as before and moves the WorkOrder to `READY`. Nothing is auto-resolved or back-filled. |
| Automation requester approving its own WorkOrder's revision | `APPROVAL_REQUESTED` | `isAutomationSelfApproval` still applies: the CHANGE_REVIEW stays `PENDING` for a different approver. |

## Scope and flags

- The new behavior applies to revisions applied after deployment; no historical record is modified.
- `NO_ACTION` `revision.approvedBy` still holds the requester (unchanged field); the audit event now says `SYSTEM`/policy.
- `apps/orchestration-server` no longer exposes `POST /workorder-revisions/:id/approve`, `POST /workorders/:id/reopen`
  or `POST /workorders/:id/supersede`. They forwarded a caller-supplied `approvedBy` (or `actorType`/`actorId`, which
  could claim `HUMAN`) to the human-only mutations `approveWorkOrderRevision`, `reopenWorkOrder` and
  `supersedeWorkOrder` from a service identity with no operator session, so the recorded approver was an unverified
  string (the `approveWorkOrderRevision` route defaulted to `"orchestration-server"`). They had no consumers: the UI
  calls Convex directly with the operator session. The routes are removed (requests get 404, or 401 without the bearer),
  the three mutations are removed from `convexCalls.ts`, and `humanGovernanceRoutes.test.ts` asserts that none of these
  paths reaches Convex. Approver identity now comes only from the verified session in `resolveRevisionApprover`.
- No historical record is rewritten. Revision approvals, reopen decisions and events already recorded with a
  caller-supplied or `orchestration-server` approver remain as written and must be read as unverified; nothing is
  back-filled or relabelled.
- Residual, not changed: `POST /approval-decisions/:id/decide` forwards no caller-supplied identity (the mutation
  resolves the actor from the session), so it is a different class; when authorization is not enforced the mutation
  records the generic `operator` actor for the service call.
- UI (`WorkOrdersView.tsx` revision approve buttons, `WorkOrderApprovalsView.tsx` Decision Center) needs no change: the
  CHANGE_REVIEW row simply no longer appears after a revision approval; other pending types still do. The mutation
  return gained `alreadyApplied` on the idempotent path only.
- Deploy: `convex/workOrders.ts` changes behavior of two public mutations; the deployment owner must redeploy Convex.
