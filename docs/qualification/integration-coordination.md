# Integration coordination: hosted line + MyEve integration + factory delivery hardening

This document governs the branch `integration/hosted-250-248-251`.

## Ownership and rules

- Integration owner: Claude (principal).
- Codex must not push to `integration/*` branches.
- Codex changes land as pull requests that target `integration/hosted-250-248-251`.
- The branch is an integration candidate. It is not deployed, installed, or released, and no
  Convex or Vercel deployment was touched to produce it.

## Source heads merged

The branch base is the hosted line of PR #250. PR #251 was merged first (smaller overlap),
then PR #248.

| Order | Source | Head SHA | Branch |
| --- | --- | --- | --- |
| base | PR #250 (hosted line) | `756fb53dfca98c3b20dcd2282aed5d20264bc868` | `claude/mc-multi-receiver-20261117` |
| 1 | PR #251 (factory delivery hardening, contract 64) | `d0a291e1114e812a7707592ccd59caa3387d8e83` | `codex/mission-control-transcript-qualification` |
| 2 | PR #248 (MyEve integration, contract 72) | `8b3e85b52f2171b01ac5fcc7295962c2cfd14182` | `codex/integration-reconcile-20261104` |

PR #250 carries an earlier single-commit snapshot of the exact-owner enterprise authority
(`02c9f26`) that PR #248 evolved over many commits. The PR #248 merge therefore used
`02c9f26` as the three-way base for files both lines changed, so that only genuine
divergence from the snapshot conflicted.

## Runtime contract decision

`RUNTIME_CONTRACT_VERSION` is **73** (`convex/lib/runtimeContract.ts`).

PR #250 and PR #251 each advanced to 64 with different meanings, and PR #248 is at 72.
The versions are not comparable, so the integration contract is `max(72) + 1 = 73`, set once.
Version 73 means: hosted capability line (PR #250) plus MyEve integration and run-receipt wire
encoding (PR #248, v72) plus governed factory intake, frozen replay and explicit measurement
direction (PR #251, v64). `README.md` and `docs/OVERVIEW.md` cite v73. The UI gate
(`RuntimeCompatibilityGate`) reads the constant and has no literal to update.

Any later change that needs a contract bump must take 74 or higher on this branch.

## Reconciliation decisions that need owner awareness

- `convex/orgMembers.ts`: PR #251's company-scoped member administration and audit trail is
  kept. PR #248's `convex/lib/orgMemberAuthority.ts` remains in the tree but `orgMembers.ts`
  does not call it.
- `convex/factory/intake.ts` and `convex/factory/replay.ts` now use the Mission-scoped
  builders. Intake-created Missions set `ownerOperatorId` and the OWNER assignment
  `operatorId` from the policy owner member, so exact-owner access applies to them.
- `scripts/enterprise-golden-journey/boundary.test.mjs` has an exact allowlist for the three
  hosted Sofie bridge modules whose public actions authenticate by signed envelope and carry
  no Clerk identity (`sofieConfirmations`, `sofieExecutionPermits`, `sofieFactoryResults`).
- `convex/__tests__/support/domainFunctions.support.ts` was removed. PR #248 renamed it to
  `domainFunctions.fixture.ts` so the helper is not a Convex deployment entry point.
- PR #251's launcher fix (`scripts/factory-worker-launch.sh`) and
  `docs/qualification/autonomous-factory-roadmap.md` are retained.
- `@hono/node-server` stays at 2.1.11; `hono` is 4.13.22 (PR #248).

## `integrate/hosted-v2`: #251 workstreams and PR #255 on the hosted line (contract 74)

Local branch `integrate/hosted-v2` = this branch + the updated #251 branch (workstreams from
PRs #253/#254/#256/#257) + PR #255. Not pushed or deployed.

Workstream production changes confirmed present and identical to the #251 diffs:
service identity binding in `serviceCommands.authorize` (the only path that authenticates the
worker service identity; the Sofie/enterprise envelope paths authenticate per-connection
identities already bound to the connection's project and `connection:<id>` repository),
own-lease reclaim in `factory/attempts.claimInternal`, `operatorControls.setMode` scope
containment, and the `factory/metaLoop` promotion gate and terminal-proposal reopen guard.

Test port decisions:

- The six workstream suites use `support/domainFunctions.fixture` like the other
  domain-handler suites. The fixture now keeps the production `serviceAttemptAction` and
  `serviceInternalAction`, and its service-internal query/mutation doubles keep the declared
  capability gate; only Mission-scoped authority resolution is omitted.
- `serviceIdentityBinding` discovers commands declared with `action` or
  `serviceAttemptAction`; all 35 worker commands are covered.
- Replay receipts: the hosted line (`02c9f26`) detects a replay or repeated refusal without
  writing to the existing receipt. The base line's replay counter expectations
  (`attemptCount: 2`, `replayDetectedAt`) were replaced with "single unmodified receipt, no
  write during replay". Side-effect-once assertions are unchanged.

Hosted-line fix: Attempt commands refused after the service claim is bound (scope mismatch,
invalid payload) now record their DENIED receipt. Previously the claim was carried into the
capability-less `serviceCommands:deny`, which threw `SERVICE_EFFECT_NOT_ALLOWED`
(`convex/__tests__/serviceAttemptDenialReceipt.test.ts`).

Leads for the primary session (not changed here):

- `claimInternal` reads through the handler's database. Under service authority the
  Mission-scoped view hides other Attempts' `workflowRuns`, so the worker capacity count
  (`by_status` RUNNING) and the own-lease execution-evidence check may see fewer rows than
  exist. Both are enforcement reads and should use `missionAuthorityDatabase`. Needs
  confirmation against the real-database isolation suite.
- `authorize()` reports any exception after HMAC verification, including
  `bindServiceAttempt` failures, as `payload-json-invalid`.
- The hosted replay path keeps no replay telemetry on the receipt.
