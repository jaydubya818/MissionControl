# To-do candidate: frozen acceptance contract and independent browser verifier

Owner: Mission Control independent verification (Workstream C). Implementation agents
have no authority over these files. This page is preparation; it does not qualify any
roadmap phase. No factory run, WorkOrder or candidate exists yet.

## Files

| Path | Role |
| --- | --- |
| `contracts/todo-acceptance/v1/acceptance-contract.json` | Machine-readable contract: verbatim objective, clause trace, observable interface, 34 criteria with stable IDs and assertions |
| `contracts/todo-acceptance/v1/contract-lock.json` | Frozen identity: file SHA-256 and canonical digest (same convention as `contracts/venture-factory/v1/contract-lock.json`) |
| `scripts/acceptance/todo-verifier/verify.mjs` | Standalone Playwright verifier → sealed evidence JSON |
| `scripts/acceptance/todo-verifier/check-evidence.mjs` | Staleness / integrity gate for evidence |
| `scripts/acceptance/todo-verifier/workorder-binding.mjs` | Prints the WorkOrder fragment to bind (read-only) |
| `scripts/acceptance/todo-verifier/artifact-digest.mjs` | Reproducible digest of a built candidate directory |
| `scripts/acceptance/todo-verifier/__tests__/` | Unit tests, browser self-test, `verifier-selftest-fixture` and negative fixtures (verifier use only) |

Frozen identity (v1.0.0):

- canonical digest `sha256:f49d0d4904030fc1489c4b6e6eb3d2553c34718c924cd59147b0dae7222f7bcc`
  = `canonicalDigest("mc.acceptance-contract/v1", contract)` with the `@mission-control/shared`
  canonical JSON (a unit test pins byte equality with the shared implementation)
- file SHA-256 `sha256:8d5b487a75cca26ab7f1340ebdd3f6da28f5823d8f36cbfaf7729332acdf4519`

Changing anything means a new `contracts/todo-acceptance/v2/` with a new lock. Evidence
under one digest never satisfies another.

## Requirements handed to the factory (observable interface)

Stated only as roles, accessible names, visible text and keyboard behaviour; no selectors,
test ids, framework or layout. Names match case-insensitively after trimming.

| Element | Requirement |
| --- | --- |
| heading level 1 | exactly one, name matches `/to-?do/i` |
| textbox **New task** | always present; `aria-invalid="true"` while a validation error shows |
| button **Add task** | submits; Enter in the textbox does the same |
| list **Tasks** | always present; one listitem per visible task, oldest first |
| per task: checkbox | name contains the title; checked = completed |
| per task: button **Edit…** / **Delete…** | name starts with Edit / Delete; delete is immediate, no native dialog |
| per task while editing: textbox **Edit…** | pre-filled with the exact stored title, focused; Enter commits, Escape cancels; focus stays in the listitem |
| filters **All**, **Active**, **Completed** | role button, radio, tab or link; exactly one exposes selection (`aria-pressed`, `aria-checked`/checked radio, `aria-selected` or `aria-current`); All by default |
| status **Task counts** | text contains `<n> active`, `<n> completed`, `<n> total` for all tasks regardless of filter |
| alerts | validation and persistence errors as visible `role=alert`; persistence text matches `/sav|stor|persist/i` |

Behaviour: titles trimmed, never normalized or interpreted as HTML; empty/whitespace
rejected on create and edit; max 500 code points (longer is rejected with an alert or
entry is limited; never silently truncated); state persisted client-side (Web Storage or
IndexedDB) across reload and new tab; every write failure caught and shown; no native
dialogs; keyboard-operable with visible focus.

## Criteria

| IDs | Covers |
| --- | --- |
| TODO-UI-01 | interface present, defaults (All selected, 0/0/0) |
| TODO-CRUD-01…07 | create (button, Enter, order, focus), edit commit/cancel, complete, reopen, delete, each across reload |
| TODO-FLT-01…02 | filter contents and exposed selection; views update after state changes |
| TODO-CNT-01 | counts after every add, complete, reopen, edit, delete, filter change and reload |
| TODO-PER-01 | titles, order and completion across reload and a new tab |
| TODO-PER-02…04 | write throws, quota exceeded, storage unavailable → alert, no uncaught error, app usable |
| TODO-VAL-01…05 | empty, whitespace, trimming, 500/501 length, edit to empty |
| TODO-UNI-01…03 | emoji/ZWJ/flags, Arabic/Hebrew/mixed bidi, NFD combining marks preserved exactly |
| TODO-LONG-01 | 500-char unbroken title and long sentence at 320 and 1280 px |
| TODO-SAFE-01 | script, `onerror`, svg `onload`, iframe `srcdoc`, plain HTML: literal text, no execution, no elements, also after edit and reload |
| TODO-KBD-01…03 | keyboard-only workflow; visible focus at every tab stop; focus after edit cancel/commit and delete |
| TODO-A11Y-01 | axe-core `wcag2a/2aa/21a/21aa`, zero serious or critical in six states |
| TODO-RESP-01…03 | 320 / 768 / 1280 px: no horizontal scroll, all controls within the viewport |
| TODO-STAB-01 | no uncaught errors, console errors or native dialogs in normal use |
| TODO-TRACE-01 | candidate URL serves HTML; repo/commit/artifact binding well formed; served root document digest recorded |

Each objective clause maps to criteria in `objectiveTrace`; a unit test fails if a clause,
criterion or trace entry goes missing.

## Verifier

```sh
pnpm run verify:todo-acceptance -- --url <candidate URL> --repo jaydubya818/mc-qualification-todo \
  --commit <40-hex sha> --artifact-digest sha256:<64 hex> \
  --expected-contract-digest sha256:f49d0d4904030fc1489c4b6e6eb3d2553c34718c924cd59147b0dae7222f7bcc \
  --out <evidence.json>
```

- Refuses (exit 2, no browser launched) if the contract bytes or canonical content differ
  from the lock, if the digest bound on the WorkOrder differs, if the subject is malformed,
  or if the verifier build and the contract disagree on the criterion set.
- Each criterion runs in a fresh browser context (isolated storage) at its contract viewport.
- Persistence failures are injected from the browser side with an init script (Storage and
  IDBObjectStore write methods throw `Error` / `QuotaExceededError`, or the storage getters
  throw `SecurityError`); write-throws also aborts same-origin non-GET requests. An in-page
  probe confirms the injection is active; otherwise the run is a verifier fault, not a
  candidate failure.
- Exit 0 verdict PASS, 1 FAIL/INCOMPLETE, 2 REFUSED, 70 verifier fault. `--criteria` runs a
  subset for diagnosis; such evidence is `INCOMPLETE` and is rejected by the gate.

Evidence (`mc.todo-acceptance-evidence/v1`) binds contract `{id, version, digest,
fileSha256}`, subject `{url, repo, commit, artifactDigest}`, verifier `{name, version,
digest over its source files, verifierId, MC commit, dirty flag}`, runtime (Node, Playwright,
axe-core, Chromium version), timestamps, per-criterion and per-assertion results with
details and observations, summary, verdict, and `evidenceDigest` (canonical digest of
everything else).

## Rejecting stale evidence

```sh
pnpm run verify:todo-acceptance:check -- --evidence <evidence.json> --repo jaydubya818/mc-qualification-todo \
  --commit <sha> --artifact-digest sha256:<hex> --contract-digest <digest on the WorkOrder> \
  [--verifier-digest <bound verifier digest>] [--url <candidate URL>] [--max-age-hours N]
```

INVALID (exit 5): altered after sealing, subset run, missing criteria, recorded verdict
differs from the recomputed one, bad timestamps. STALE (exit 4): another contract digest,
repository, commit, artifact, URL, verifier build, or too old. Exit 0 only for CURRENT and
PASS; exit 3 for CURRENT but not PASS. The verifier digest defaults to this checkout's build.

## Existing Mission Control constructs (base `75e5a9b`) and how this fits

| Construct | Where | Use here |
| --- | --- | --- |
| WorkOrder `acceptanceCriteria[]` with `verificationMethod: "BROWSER"`, `requiredEvidence {category: "BROWSER_RESULT", independent, independenceLevel: "INDEPENDENT_REQUIRED"}` | `convex/lib/workOrderSpecificationValidators.ts` | one entry per contract criterion (binding script output) |
| WorkOrder `verificationContract` v1/v2 (`checks[]`, `independence.minimumBoundary: SEPARATE_ATTEMPT`) and `verificationContractDigest` = `verificationContractDigest(contract, qualityContractDigest)` (`verification-contract/v2`) | same; `packages/workflow-engine/src/verificationIdentity.ts` | one mandatory `ACCEPTANCE` check whose name carries the acceptance contract digest, so the WorkOrder digest commits to it |
| `verificationRuns`, `verificationReceipts` (`receiptScope: ACCEPTANCE_CRITERION`), `evidenceEnvelopes`, `qualityGateDecisions`; subject `GIT_CANDIDATE {candidateSha, treeSha}` | `convex/schema.ts` | where evidence is recorded (mapping below) |
| Currentness (subject/contract/plan changes, superseded runs, expiry) | `packages/workflow-engine/src/verificationCurrentness.ts` | `check-evidence.mjs` applies the same idea to the browser evidence file |
| Independence: only `TRUSTED_VERIFIER_IDS` (change budget, negative constraints, verification authority) are independent; command checks are candidate-dependent; `FactoryCommandVerifier` runs commands in the candidate checkout | `packages/workflow-engine/src/verificationAuthority.ts`, `apps/orchestration-server/src/factoryVerification.ts` | the browser check has **no `command`** so it can never run from the candidate checkout |
| Factory Version: no acceptance-contract field; verification is expressed by `purpose: "VERIFICATION"`, `verifierIds` (`contextVerifiers`), execution profile; independence policy requires a separate VERIFICATION-purpose attempt | `factoryDefinitionVersions` in `convex/schema.ts`; `verificationIndependence.ts` | contract binds at WorkOrder level; verifier runs as the VERIFICATION-purpose side |
| Existing browser checks: Playwright + `@axe-core/playwright` for MC's own UI; a seeded WorkOrder uses `BROWSER_RESULT` through `factory-command/v1` (candidate-dependent) | `tests/e2e/*.e2e.spec.ts`, `convex/workOrders.ts` | reused tooling and WCAG tag set; not reused as an authority |
| `experiment/independent-verification` (local branch only, head `4916963`, not an ancestor of `75e5a9b`, not on origin): protected suites by digest, verifier principal, signed Ed25519 evidence; report CONDITIONAL PASS, explicitly not production | `docs/experiments/independent-verification/report.md` on that branch | same principle (verification owns expected behaviour, evidence bound to exact identity); this workstream does not depend on that unmerged code |

## Binding and running against the exact candidate (primary session)

1. Record the contract on the WorkOrder: run `pnpm run verify:todo-acceptance:binding` from
   this branch and copy `workOrder.acceptanceCriteria`, `workOrder.verificationContractCheck`
   (into `verificationContract.checks`, schemaVersion 2, ENFORCED, independence required)
   and `negativeConstraints`. Keep the acceptance contract digest and the printed verifier
   digest with the WorkOrder (the check name already carries the contract digest). Add a
   `sourceOfTruthRefs` DOC entry pointing at the contract path and MC commit.
2. No Factory Version field exists for an acceptance contract. Do not overload an existing
   digest field. The verifying attempt must be a separate `VERIFICATION`-purpose attempt.
3. Until a Verifier adapter for `mc-todo-acceptance-browser/v1` exists in the engine, an
   ENFORCED check with that `verifierId` stays NOT_CONFIGURED and blocks acceptance (fail
   closed). Either add such an adapter (invokes `verify.mjs` from the Mission Control
   checkout, never from the candidate; adding it to `TRUSTED_VERIFIER_IDS` needs review),
   or run the verifier out-of-band and record its evidence. Both are primary-session decisions.
4. Exact candidate: from a fresh clone of `mc-qualification-todo` at the candidate commit
   (detached), build, compute `artifact-digest.mjs --dir <build output>`, serve that output
   on loopback, run `verify.mjs` with that URL, commit and artifact digest and
   `--expected-contract-digest`. TODO-TRACE-01 records the served root document SHA-256;
   it should equal `rootDocumentSha256` from `artifact-digest.mjs`.
5. Before acceptance run `check-evidence.mjs` with the WorkOrder's contract digest, the
   bound verifier digest and the candidate's commit/artifact. Only exit 0 may be accepted.
6. Map to MC records: `evidenceEnvelopes.category = BROWSER_RESULT`, `checkId =
   todo-independent-browser-acceptance`, `acceptanceCriterionIds` = all IDs,
   `candidateRevision = subject.commit`, `contentHash = evidenceDigest`, `tool = {name:
   "mc-todo-acceptance-verifier", version, command}`, `producer = {actorType: "SERVICE",
   role: "independent-acceptance-verifier", independent: true}`, `provenance = "LIVE"`;
   per-criterion receipts with `receiptScope: ACCEPTANCE_CRITERION`, `verificationMethod: BROWSER`.

## Self-test fixtures

`__tests__/fixtures/verifier-selftest-fixture.html` is labelled in its markup and title. It
exists only to prove the verifier can pass something and is the base for the negative
fixtures in `__tests__/fixtures/negative/defects.json`. It must never be copied into a
factory workspace, `mc-qualification-todo`, or any candidate.

## Limits

- Browser evidence is unsigned; integrity is a digest, so authenticity rests on who ran the
  verifier and where the file was kept (the experiment branch shows the signing approach).
- Only Chromium is exercised. Focus visibility is a computed-style comparison (element,
  pseudo-elements, parent, siblings, labels), not a pixel comparison.
- Persistence injection covers Web Storage and IndexedDB; a server-backed design is outside
  the contract by requirement.
