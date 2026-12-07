# Workstream C — Independent Quality Engineering (acceptance contract and browser verifier)

Branch `ws/c-acceptance-verifier` from `75e5a9b`. Preparation only: no roadmap phase is
qualified by this work. No factory run, WorkOrder, Mission, deployment or model call was
made. Nothing was written to `adept-goldfish-756`, `mc-qualification-todo` or any factory
workspace. Details: [todo-acceptance-contract.md](../todo-acceptance-contract.md).

## Summary

- Frozen contract `contracts/todo-acceptance/v1/acceptance-contract.json` (34 criteria,
  stable IDs, each objective clause traced) and `contract-lock.json`:
  canonical digest `sha256:f49d0d4904030fc1489c4b6e6eb3d2553c34718c924cd59147b0dae7222f7bcc`,
  file `sha256:8d5b487a75cca26ab7f1340ebdd3f6da28f5823d8f36cbfaf7729332acdf4519`.
- Standalone Playwright verifier `scripts/acceptance/todo-verifier/verify.mjs`
  (`--url --repo --commit --artifact-digest [--expected-contract-digest]`), sealed evidence
  bound to contract, subject, verifier digest, runtime and browser versions.
- `check-evidence.mjs` rejects altered, partial and stale evidence; `workorder-binding.mjs`
  prints the WorkOrder fragment; `artifact-digest.mjs` defines a reproducible artifact digest.
- Location: `scripts/` holds the repo's standalone `.mjs` qualification tools and its vitest
  include already covers `scripts/**/*.test.mjs`; `contracts/<name>/v1/` + lock follows
  `contracts/venture-factory/v1`. Neither path is in a candidate repository, so implementing
  agents never hold write authority over them.

## Findings

CONFIRMED (reproduced by commands in this worktree):

1. No Verifier implementation exists for a browser acceptance check against an external
   candidate. Only `TRUSTED_VERIFIER_IDS` (change budget, negative constraints, verification
   authority) count as independent; command checks run in the candidate checkout via
   `FactoryCommandVerifier` and are candidate-dependent. An ENFORCED check with
   `verifierId: mc-todo-acceptance-browser/v1` therefore stays NOT_CONFIGURED (fail closed).
2. Factory Version (`factoryDefinitionVersions`) has no field to bind an acceptance contract;
   verification is expressed through `purpose: VERIFICATION`, `verifierIds`, execution
   profile. Binding therefore happens on the WorkOrder (`acceptanceCriteria`,
   `verificationContract`, `verificationContractDigest`).
3. `experiment/independent-verification` (head `4916963`) is a local-only branch, not on
   origin and not an ancestor of `75e5a9b`; its protected-suite/verifier-principal/signed
   evidence code is absent from the base.
4. Worktree install had skipped devDependencies (`NODE_ENV=production`). Reinstalled with
   `NODE_ENV=development pnpm install --frozen-lockfile --prod=false` (lockfile unchanged);
   Playwright 1.59.1 needed `chromium-headless-shell` 1217, installed into the user cache.

LEADS (not reproduced or out of scope):

- Browser evidence is digest-sealed, not signed; authenticity depends on custody.
- Only Chromium is exercised; Firefox/WebKit behaviour of the candidate is unverified.
- Focus visibility uses computed-style comparison (element, pseudo-elements, parent,
  siblings, labels); an indicator drawn elsewhere would be a false FAIL.

## Changes

| Commit | Content |
| --- | --- |
| `9590dd8` | contract, lock, verifier, evidence gate, binding/artifact tools, unit tests, self-test, fixtures, human doc, `package.json` scripts |
| (this commit) | this record |

## Evidence

| Command | Result |
| --- | --- |
| `pnpm exec vitest run scripts/acceptance/todo-verifier` | 2 files, 28 passed, 0 failed |
| `node scripts/acceptance/todo-verifier/__tests__/selftest.mjs` (quick) | 17/17 expectations met |
| `node scripts/acceptance/todo-verifier/__tests__/selftest.mjs --full` | 16/16 expectations met |
| `node scripts/check-factory-docs.mjs` | PASS |
| `node scripts/check-repository-secrets.mjs` | PASS, no credential material |
| `node --check` on every verifier `.mjs` | clean |

Positive fixture at `9590dd8` (clean verifier paths): verdict PASS 34/34; verifier digest
`sha256:81a2999150b12e92275ae7cf35802e8a6e9d37e877363e1d209683cca409d56d`; Chromium
147.0.7727.15, Playwright 1.59.1, axe-core 4.12.1, Node 24.18.1.

Full-contract runs on the negative fixtures (criteria not PASS, failing assertions):

| Fixture | Expected | Observed |
| --- | --- | --- |
| unsafe-render (`innerHTML`) | SAFE-01 | SAFE-01[a1,a2,a3] |
| wrong-counts (active = total) | CNT-01 | CNT-01[a3–a7], PER-01[a2] |
| silent-persistence-failure | PER-02, PER-03 | PER-02[a1], PER-03[a1] |
| no-persistence | PER-01 | PER-01[a1,a3] plus every after-reload assertion and PER-02/03/04 |
| no-focus-indicator | KBD-02 | KBD-02[a2] |
| accepts-empty | VAL-01, VAL-02 | VAL-01, VAL-02, VAL-05, A11Y-01[a5] |
| horizontal-overflow (min-width 420px) | RESP-01 | RESP-01, LONG-01[a1,a2] |
| normalizes-unicode (NFC) | UNI-03 | UNI-03[a1] |

Refusals: modified contract → exit 2 before any browser launch; wrong
`--expected-contract-digest` → exit 2. Staleness gate: exact candidate exit 0; other
commit / artifact / verifier build → STALE (exit 4); evidence re-pointed at another commit →
INVALID (digest mismatch, exit 5); subset run → INVALID (exit 5).

## Blockers

None for this package. No `tsc` target applies (only `.mjs` files and JSON were added).

## Next actions and dependencies on the primary session

1. Bind on the WorkOrder from `pnpm run verify:todo-acceptance:binding` (criteria, check,
   negative constraints) and record the contract and verifier digests.
2. Decide how the check becomes executable: a reviewed Verifier adapter invoking
   `verify.mjs` from the MC checkout, or an out-of-band run with recorded evidence.
3. Against the exact candidate: fresh detached clone at the candidate commit, build,
   `artifact-digest.mjs`, serve on loopback, `verify.mjs`, then `check-evidence.mjs`; accept
   only exit 0. Compare TRACE-01 `rootDocumentSha256` with the artifact's `index.html`.
4. Hand the observable-interface table in the contract doc to the factory as requirements.
