# Sofie enterprise contract v2 (additive over v1)

Branch `claude/sofie-backend-gaps`, base `integration/qualification-20261207` (`015fe1d`). This is the single contract the
MyEve client must implement for gaps G1-G5 of `docs/qualification/myeve-sofie-integration-status.md`. Everything below is
**additive**: every v1 field keeps its name, type and meaning. Do not introduce a competing shape.

Status: contract published before the implementation is complete. Per-item implementation status is in the PR description;
this file is updated in the same branch if a shape below changes.

## 1. Transport and function names (unchanged)

- Public function: `sofieEnterprise:command` (Convex action). Args are exactly `{ envelope, payloadJson }` as in v1.
- Internal function: `sofieEnterprise:apply` (mutation, not callable by the application).
- The capability in the signed envelope equals `request.operation`. New operation: `enterprise.artifact`.
- `payloadJson` limit stays 16000 characters. Request objects are strict: exact key set, no extras.
- Response wrapper is unchanged: `{ schema:'sofie-enterprise-response/v1', applicationId, connectionId, projectId, ownerId, observedAt, responseDigest, response }`.
  `responseDigest = enterpriseDigest(response)`.
- `enterprise.result` and `enterprise.artifact` responses additionally carry
  `authentication: { commandId, requestDigest, expiresAt, signature }` (HMAC-SHA256 with the connection secret over
  `enterpriseDigest({...wrapper, authentication-without-signature})`), exactly as `enterprise.result` does in v1.
  `enterprise.read` and `enterprise.inspect` stay unsigned.
- `executionAuthority: 'NONE'` is present on every response. No operation grants execution, spending, verification,
  acceptance or publication authority.
- `connect` (owner session) adds `'enterprise.artifact'` to the returned `capabilities` when the connection is Result-scoped.

## 2. `enterprise.read` (extended)

Request unchanged: `{ operation:'enterprise.read', connectionId, proposalId, missionId, expectedPlanDigest: sha256|null }`.

`response` keeps every v1 field (`mission`, `plan`, `plans`, `workOrders`, `blockers`, `needsYou`, `resultProof`, `truncated`,
`executionAuthority`, `explanation`) and adds:

### 2.1 WorkOrder additions (each `workOrders[i]`)

| Field | Type | Source |
| --- | --- | --- |
| `blueprintId` | `string \| null` | `workOrders.metadata.missionBlueprintId` |
| `dependsOnWorkOrderIds` | `string[]` | current Plan blueprint `dependsOnBlueprintIds` resolved to WorkOrder ids; sorted |
| `dependsOnUnresolvedBlueprintIds` | `string[]` | dependencies with no WorkOrder yet (not inferred); sorted |
| `assignment` | `{ assignedAgent: string\|null, assignedSquad: string\|null, ownerMemberId: string\|null }` | `workOrders.assignedAgent/assignedSquad/ownerMemberId` |

`state` stays the `workOrders.state` value verbatim (`DRAFT READY DISPATCHED IN_PROGRESS BLOCKED AWAITING_APPROVAL
AWAITING_VERIFICATION REOPENED DONE CANCELED SUPERSEDED`).

### 2.2 `attempts` (new, G2) and `attemptsTruncated: boolean`

Authoritative `workflowRuns` rows for the Mission (index `by_mission`; scoped by tenant, project and Mission; the newest 200, returned oldest-first,
`attemptsTruncated` true when more exist). A scope mismatch fails the whole read with `ENTERPRISE_ACCESS_DENIED`. Nothing is
inferred: absent source fields are `null`; there is no progress percentage.

```
Attempt = {
  id: string,                    // workflowRuns._id, canonical Attempt id
  runId: string,                 // short display id
  workOrderId: string | null,
  workOrderRevisionId: string | null,
  purpose: 'IMPLEMENTATION' | 'VERIFICATION' | 'AUTOMATION' | null,
  status: 'PENDING'|'RUNNING'|'COMPLETED'|'FAILED'|'PAUSED'|'CANCELED',   // verbatim
  executionPhase: 'CLAIMED'|'PREPARING'|'EXECUTING'|'VALIDATING'|'AWAITING_HUMAN_REVIEW'|'AWAITING_VERIFICATION'|'PUBLISHING'|'TERMINAL' | null,
  executionEnvironment: 'LOCAL'|'CLOUD'|'REMOTE'|'POLICY_SELECTED' | null,
  worker: { workerId, workerSessionId, workerGeneration, claimedBy, hostId, sandboxAllocationId },   // each string|number|null
  timestamps: { startedAt, claimedAt, heartbeatAt, leaseExpiresAt, completedAt, runtimeReconciledAt },  // number|null
  failure: null | { class: 'RETRYABLE_INFRA'|'RETRYABLE_EXECUTION'|'NON_RETRYABLE_RESULT'|'UNKNOWN'|null,
                    code: string|null, stage: string|null, retryable: boolean|null, reason: string|null },
  recovery: {
    disposition: 'RETRYABLE'|'LOST'|'INTERRUPTED'|'CANCELLED'|'FAILED'|'RECOVERABLE' | null,   // runtimeDisposition verbatim
    reason: string|null, staleRecoveryCount: number|null, attemptNumber: number|null,
    retryOfClaimId: string|null, retryReason: string|null,
    quarantine: null | { code: string, reason: string, quarantinedAt: number },
    retryDecision: null | { allowed: boolean, sourceAttemptId: string|null, replacementAttemptId: string|null }
  },
  continuation: null | { status: 'AWAITING_HUMAN_REVIEW'|'READY_TO_PUBLISH'|'PUBLICATION_AUTHORIZED'|'PUBLISHED'|'CLOSED',
                         candidateRevision: string, sourceRevision: string, verificationReceiptId: string,
                         publishedAt: number|null, publicationValidUntil: number|null },
  verification: {
    sourceAttemptId: string | null,     // set on VERIFICATION attempts (verificationAttemptBinding.sourceAttemptId)
    evidenceState: 'PASSING'|'FAILING'|'STALE'|'MISSING'|'UNKNOWN' | null,
    receipts: { id: string, status: string, verdict: string|null, candidateRevision: string|null,
                validUntil: number|null, invalidatedAt: number|null }[]   // verificationReceipts whose workflowRunId or verificationAttemptId is this Attempt; max 20
  },
  candidate: { headSha: string|null, treeSha: string|null, executionBaseSha: string|null },
  artifactIds: string[]                // runArtifacts of this Attempt; max 50, sorted
}
```

### 2.3 `decisions` (new, G4) - structured governance decisions

`needsYou` (string|null) and `blockers` are kept unchanged for backward compatibility. `decisions` is a new array (max 100,
sorted by `kind` priority then `decisionId`). Every record:

```
Decision = {
  schema: 'sofie-decision/v1',
  decisionId: string,            // enterpriseDigest({missionId, kind, code, subject}); stable across reads while the situation is unchanged
  kind: 'ROUTINE_EXECUTION' | 'BLOCKED_EXECUTION' | 'MANDATORY_HUMAN_DECISION' | 'FINAL_ACCEPTANCE' | 'PUBLICATION_APPROVAL',
  status: 'OPEN' | 'INFORMATIONAL',        // INFORMATIONAL only for ROUTINE_EXECUTION
  actionable: boolean,                      // true iff a human must act (every kind except ROUTINE_EXECUTION)
  requiredFrom: 'OWNER' | 'OPERATOR' | 'NONE',
  subject: { type: 'MISSION'|'PLAN'|'WORK_ORDER'|'ATTEMPT', id: string },
  code: string,                             // machine reason, table below
  summary: string,                          // human text, derived from the same records as the code
  binding: { planDigest: string|null, workOrderRevisionId: string|null, candidateRevision: string|null },
  responseChannel: 'MISSION_CONTROL',       // Sofie cannot decide; the owner decides in Mission Control
  expiresAt: number | null,                 // only when an authoritative record carries one (publication validity)
  observedAt: number
}
```

| kind | code | derived from |
| --- | --- | --- |
| `ROUTINE_EXECUTION` | `PLANNING_IN_PROGRESS` | Mission `PLANNING` with no Plan awaiting approval |
| `ROUTINE_EXECUTION` | `EXECUTION_IN_PROGRESS` | WorkOrder `READY`/`DISPATCHED`/`IN_PROGRESS`/`AWAITING_VERIFICATION`/`REOPENED` |
| `BLOCKED_EXECUTION` | `WORK_ORDER_BLOCKED` | WorkOrder `BLOCKED` or `blockingIssue` set |
| `BLOCKED_EXECUTION` | `MISSION_BLOCKED` | `mission.blockingReason` set |
| `BLOCKED_EXECUTION` | `ATTEMPT_QUARANTINED` | Attempt `executionQuarantine` set |
| `MANDATORY_HUMAN_DECISION` | `MISSION_DRAFT_NEXT_ACTION` | Mission `DRAFT` |
| `MANDATORY_HUMAN_DECISION` | `PLAN_APPROVAL_REQUIRED` | Mission `AWAITING_PLAN_APPROVAL` |
| `MANDATORY_HUMAN_DECISION` | `WORK_ORDER_APPROVAL_REQUIRED` | WorkOrder `AWAITING_APPROVAL` |
| `MANDATORY_HUMAN_DECISION` | `HUMAN_REVIEW_REQUIRED` | Attempt `factoryContinuation.status = AWAITING_HUMAN_REVIEW` |
| `MANDATORY_HUMAN_DECISION` | `MISSION_HUMAN_ACTION_REQUIRED` | `mission.requiredHumanAction` set |
| `FINAL_ACCEPTANCE` | `MISSION_ACCEPTANCE_REQUIRED` | Mission `AWAITING_ACCEPTANCE` |
| `PUBLICATION_APPROVAL` | `PUBLICATION_APPROVAL_REQUIRED` | Attempt `factoryContinuation.status = READY_TO_PUBLISH` |

Decisions are read-only records. No operation lets the application answer one.

## 3. `enterprise.result` (extended, G1)

Request unchanged. The signed response keeps the v1 fields; changes:

- `scope`: `'ISOLATED_DETERMINISTIC'` when every WorkOrder settled on the isolated zero-charge basis (v1 behavior for that
  case), otherwise `'ACCOUNTED_EXECUTION'`.
- `workOrders[i]` keeps all v1 fields and adds `accounting`, `publication`, `worker`:

```
accounting = {
  basis: 'DETERMINISTIC_ENGINEERING_ZERO_CHARGE' | 'GOVERNED_INFERENCE_RECEIPTED',
  settlementDigest: string,           // isolated: enterpriseSettlement.digest; accounted: enterpriseDigest of the settled ledger
  totalCostMicrousd: number,          // isolated: 0
  authorizedCeilingMicrousd: number | null,
  reservationIds: string[], receiptIds: string[], reconciliationIds: string[], providerCalls: number   // [] / 0 for isolated
}
publication = { state: 'NOT_PUBLISHED'|'AWAITING_HUMAN_REVIEW'|'READY_TO_PUBLISH'|'PUBLICATION_AUTHORIZED'|'PUBLISHED'|'CLOSED',
                candidateRevision: string|null, publishedAt: number|null, publicationValidUntil: number|null }
worker = { workerId: string|null, claimedBy: string|null, hostId: string|null, sandboxAllocationId: string|null }   // producer Attempt
```

For `GOVERNED_INFERENCE_RECEIPTED` items the isolated-only fields (`provider`, `runtimeImage`, `reservationDigest`,
`proofDigest`, `verifierSettlementDigest`) are `null`; `factoryVersion` is the Attempt's `factoryConfigurationDigest`.
A WorkOrder is `GOVERNED_INFERENCE_RECEIPTED` only when ALL hold; any miss adds a reason and the Result is `NOT_AVAILABLE`:

1. The project has no `enterpriseAccountingMode` (the isolated-deterministic paid-authority fence is untouched; a fenced
   project keeps reporting `SETTLEMENT_REQUIRED`).
2. The source Attempt has no enterprise reservation, carries a `work-order-cost-authorization/v1` authorization, and every
   governed inference reservation for it is closed to further calls (`EXHAUSTED`/`EXPIRED`/`CANCELLED`, or `ACTIVE` with both
   `deadlineAt` and `leaseExpiresAt` already past). A stored `actualCost` label or a terminal run status never counts.
3. No intent is `PERSISTED`/`CLAIMED`/`AMBIGUOUS`; every `RECEIPTED` intent has exactly one receipt with known delivery and
   status, `costCompleteness COMPLETE`, a non-`UNKNOWN` cost class, a non-negative integer microusd cost and no violation codes;
   `ESTIMATED` costs are replaced by a `COMPLETE` provider reconciliation (no reconciliation: not settled). At least one
   receipted provider call must exist (no activity cannot be proven to be zero spend through this basis).
4. Total cost <= min(sum of reservation ceilings, authorization hard limit), receipts <= sum of reservation call limits, and
   the run's own recorded spend <= the hard limit. All rows are tenant/project scoped and bound to the WorkOrder's reservations.
5. The verifier Attempt is a distinct `VERIFICATION` Attempt on the exact WorkOrder revision, and either spent nothing with no
   governed inference rows at all (`verifierAccounting: 'ZERO_SPEND_NO_INFERENCE'`) or has its own settled ledger by rules 2-4.
   The existing independent-verification gate (`getCurrentVerificationRoutingOutcome`) must return eligible/current/`SUCCESS`.
6. Exact candidate: gate candidate == verification receipt candidate == `factoryContinuation.candidateRevision` when present.
7. The source Attempt was claimed by a worker (`executionClaimedBy`, `lease.workerId` or `checkpointLease.workerId`).

`accounting.verifierAccounting` is added for accounted items. Reason codes added (all additive; each is prefixed by the code
and, where per-WorkOrder, suffixed `: <workOrderId>`):
- `ACCOUNTING_SETTLEMENT_REQUIRED: <workOrderId>: <code>` with `<code>` one of `COST_AUTHORIZATION_MISSING`,
  `NO_ACCOUNTED_PROVIDER_ACTIVITY`, `ACCOUNTING_SCOPE_MISMATCH`, `RESERVATION_STILL_OPEN`, `OPEN_PROVIDER_EXPOSURE`,
  `RECEIPT_COVERAGE_INCOMPLETE`, `RECEIPT_COST_UNKNOWN`, `RECEIPT_VIOLATION`, `COST_RECONCILIATION_REQUIRED`,
  `SPEND_EXCEEDS_AUTHORITY`, `VERIFIER_ACCOUNTING_UNSETTLED`
- `PUBLICATION_CANDIDATE_MISMATCH: <workOrderId>`, `WORKER_ATTRIBUTION_REQUIRED: <workOrderId>`

`SETTLEMENT_REQUIRED` and all v1 reasons are unchanged.

## 4. `enterprise.artifact` (new, G5)

Request (strict keys):
```
{ operation:'enterprise.artifact', connectionId, missionId, expectedPlanDigest: sha256,
  kind: 'RUN_ARTIFACT' | 'VERIFICATION_RECEIPT' | 'EVIDENCE_ENVELOPE', id: string }
```
Authorization: the connection must be Result-scoped to `missionId` and the approved Plan digest must match (same checks as
`enterprise.result`; stale digest -> `ENTERPRISE_PLAN_STALE`). The requested row must be tenant/project/Mission scoped and
reachable from the Mission: a `RUN_ARTIFACT` via a `missionHandoffs.artifactIds` or a Mission receipt's `linkedRunArtifactIds`; an `EVIDENCE_ENVELOPE` via a Mission receipt's `evidenceEnvelopeIds`; a
`VERIFICATION_RECEIPT` by Mission scope. Anything else: `ENTERPRISE_RESULT_BINDING`.

Response `response`:
```
{ schema:'enterprise-artifact-retrieval/v1', missionId, plan: <result scope>, kind, id, workOrderId,
  status: 'AVAILABLE' | 'REFERENCE_ONLY',
  reasons: string[],                  // e.g. ARTIFACT_BYTES_NOT_HELD_BY_CONTROL_PLANE, SENSITIVITY_RESTRICTED, EVIDENCE_NOT_CURRENT, EVIDENCE_INVALIDATED
  record: { ... },                    // kind-specific descriptor, below
  recordDigest: string,               // enterpriseDigest(record)
  content: null | { encoding:'base64', mediaType: string, bytes: number, sha256: string, base64: string },   // <= 256000 bytes
  integrity: { storedContentHash: string|null, computedSha256: string|null, verified: boolean },
  observedAt, freshUntil, executionAuthority:'NONE' }
```
- `RUN_ARTIFACT`: `record = { artifactType, name, description, repositoryPath, externalLocation, contentHash, producer, workflowRunId, sensitivity, retentionPolicy, createdAt }`.
  `content` is returned (`AVAILABLE`) only when Mission Control itself holds the bytes inline (the retained authenticated
  result bundle) AND `sha256(bytes) == contentHash`; a hash mismatch fails closed (`ENTERPRISE_RESULT_BINDING`). Artifacts whose
  bytes live in the repository or an external location are `REFERENCE_ONLY` (`content: null`, `integrity.verified: false`):
  Mission Control does not proxy bytes it does not hold. Retrieve them from `repositoryPath` at the verified candidate revision.
- `VERIFICATION_RECEIPT`: `record = { status, verdict, verdictReasons, candidateRevision, sourceRevision, sourceAttemptId, verificationAttemptId, verificationRunId, verificationPlanDigest, verificationContractDigest, checks, criterionCoverage, evidenceEnvelopeIds, linkedRunArtifactIds, validUntil, invalidatedAt, recordedAt }`; `content: null`; `status: 'AVAILABLE'` (the record is the evidence; verify with `recordDigest`).
- `EVIDENCE_ENVELOPE`: `record = { checkId, category, result, summary, tool, producer, independence, acceptanceCriterionIds, sourceAttemptId, verificationAttemptId, sourceRevision, candidateRevision, artifactIds, artifactReferences, contentHash, provenance, recordedAt }`; cross-checked against the owning receipt (candidate and Attempt ids must match) or the request fails closed.

## 4a. Permit path additions (cancel guard, permit discovery, scope cancel)

These ride the existing permit actions (`sofieExecutionPermits:requestCancel` and `sofieExecutionPermits:readStatus`, signed command
envelope, `payloadJson`). No new public function; capabilities are the existing `enterprise.requestPermitCancel` and
`enterprise.readPermitStatus`. Every request is dispatched on `payloadJson.schema`; existing schemas and field names are unchanged.

**State guard (existing `mc-permit-cancel-request/v1`).** A cancel that is not an idempotent replay of an already-recorded request is
refused with `Error('PERMIT_CANCEL_REFUSED_TERMINAL_STATE')` when the permit's WorkOrder is `DONE`, `CANCELED` or `SUPERSEDED`, or its
Mission is `AWAITING_ACCEPTANCE` or `DONE`. A replay of a request recorded earlier returns the recorded outcome unchanged. Verified or
delivered work cannot be canceled through this path.

**Permit discovery.** Request `mc-permit-list-read/v1`, keys exactly `{ schema, connectionId, scopeKind, scopeId }`,
`scopeKind` in `MISSION | WORK_ORDER`. Response `mc-permit-list/v1`:

```
{ schema, scopeKind, scopeId, observedAt, executionAuthority: 'NONE',
  mission?: { state }, workOrder?: { state },
  permits: [{ permitId, permitSha256, missionId, workOrderId, workOrderRevisionId, planId, work, status,
              workOrder: { state }, createdAt, expiresAt,
              control: null | { sequence, operation, reason, requestedAt, authority, cleanup } }],
  truncated: boolean }                      // at most 100 permits; this connection's and owner's permits only
```

A scope the connection does not own, or that does not exist, reads as `permits: []` (no existence oracle). Read only; it grants nothing.

**Scope cancel.** Request `mc-scope-cancel-request/v1`, keys exactly `{ schema, connectionId, scopeKind, scopeId, correlationId, reason }`
(`reason` in `OWNER_CANCELED_WORK | WORK_ABANDONED`; `correlationId` matches `^[A-Za-z0-9._:-]{1,160}$`), sent to
`sofieExecutionPermits:requestCancel`. The scope must belong to the connection's owner and project and to a Mission submitted through
this connection's own proposal, otherwise `MISSIONCONTROL_PERMIT_DENIED`. The same state guard applies. Effect: every live permit of this
connection in scope is revoked (new admissions denied) and one cancel request is recorded per permit. Permits of an already-terminal
WorkOrder are skipped, not revoked. Response `mc-scope-cancel/v1`:

```
{ schema, scopeKind, scopeId, correlationId, replay, cancelRequest: 'RECORDED', revokedPermitIds, alreadyRevokedPermitIds,
  skippedPermits: [{ permitId, reason: 'WORK_ORDER_TERMINAL' }], admission: 'DENIED_NEW_PERMITS', ownerDecisionRequired: true,
  mission: 'UNCHANGED', workOrder: 'UNCHANGED', accounting: 'UNCHANGED', executionAuthority: 'NONE' }
```

This is authority reduction only. It does not change Mission or WorkOrder state, settlement, accounting or acceptance; those remain
MissionControl owner decisions. Idempotent on `(connectionId, correlationId)`; a replay with a different request digest is denied.

## 5. Errors (unchanged vocabulary)

`ENTERPRISE_ACCESS_DENIED`, `ENTERPRISE_RESULT_BINDING`, `ENTERPRISE_PLAN_STALE`, `ENTERPRISE_REQUEST_INVALID` (enterprise.* operations; no new codes).
Permit path: `MISSIONCONTROL_PERMIT_DENIED` (existing) and the new `PERMIT_CANCEL_REFUSED_TERMINAL_STATE` (section 4a).

## 6. Shared types

`packages/shared/src/sofieEnterprise.ts`: `SOFIE_CAPABILITIES` gains `'enterprise.artifact'`; `EnterpriseRequest` gains the
`enterprise.artifact` variant; `validateEnterpriseRequest` validates it. `SofieDecision` and `SOFIE_DECISION_KINDS` are exported there.

## 7. Runtime contract

`RUNTIME_CONTRACT_VERSION` stays **76**: no public Convex function was added or had its args/returns validator changed
(`sofieEnterprise:command` still takes `{ envelope, payloadJson }`; the new operation travels inside `payloadJson`), and no
table or index was added. The permit-path additions (section 4a) are new `payloadJson.schema` variants of existing functions. The guard result (`node scripts/check-runtime-contract.mjs`) is recorded in the PR.
