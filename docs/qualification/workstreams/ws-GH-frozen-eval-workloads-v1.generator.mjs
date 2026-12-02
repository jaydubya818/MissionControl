// Generator (run from the repo root after building @mission-control/shared):
//   node docs/qualification/workstreams/ws-GH-frozen-eval-workloads-v1.generator.mjs docs/qualification/workstreams/ws-GH-frozen-eval-workloads-v1.json
// It freezes the governed-learning qualification suite and records
// digests computed by the real @mission-control/shared functions. Output is a shape
// and digest record only; it contains no execution results.
import { writeFileSync } from "node:fs";
import { canonicalDigest, evalSuiteDigest, validateEvalSuite, publicEvalSuite } from "../../../packages/shared/dist/index.js";

const a = (code, path, operator, extra = {}) => ({ code, path, operator, ...extra });
const suite = {
  schemaVersion: "mission-control/eval-suite/v1",
  key: "mc-governed-learning-qualification",
  name: "Governed learning qualification (frozen)",
  description: "Scores one baseline-versus-candidate Factory Version comparison record. Each run must supply the comparison evidence projection derived from canonical Mission Control records; nothing here is a result.",
  version: 1,
  invalidRatioLimit: 0,
  cases: [
    {
      key: "glq-01-candidate-binding",
      name: "Candidate is bound to its parent and to the frozen workload",
      description: "The candidate Factory Version names the exact baseline configuration as its parent, differs from it, and was measured on a digest-bound frozen workload.",
      severity: "BLOCKING",
      slices: ["lineage", "freeze"],
      publicInput: { objective: "Bind the candidate to its parent configuration and to the frozen replay and eval digests.", evidenceContract: ["factoryDefinitionVersions", "factoryReplayManifests", "evalSuites"] },
      sealedAssertions: [
        a("parent-is-baseline", "candidate.parentConfigurationDigest", "EQUALS_PATH", { expectedPath: "baseline.configurationDigest" }),
        a("candidate-differs", "candidate.configurationDigest", "NOT_EQUALS_PATH", { expectedPath: "baseline.configurationDigest" }),
        a("replay-manifest-digest", "frozenWorkload.replayManifestDigest", "SHA256"),
        a("eval-suite-digest", "frozenWorkload.evalSuiteDigest", "SHA256"),
      ],
      negativeControl: { description: "Candidate claims a different parent", mutations: [{ path: "candidate.parentConfigurationDigest", value: "factory-v1-00000000" }] },
    },
    {
      key: "glq-02-independent-verification",
      name: "Outcome verified by an identity independent of implementer and proposer",
      description: "Verification passed and was performed by an actor other than the implementing Attempt and the proposal author.",
      severity: "BLOCKING",
      slices: ["verification", "separation-of-duties"],
      publicInput: { objective: "Show an independent passing verification for the candidate outcome.", evidenceContract: ["workflowRuns(VERIFICATION)", "verificationReceipts"] },
      sealedAssertions: [
        a("verification-independent", "verification.independent", "EQUALS", { expected: true }),
        a("verification-passed", "verification.verdict", "EQUALS", { expected: "PASS" }),
        a("verifier-not-implementer", "verification.verifierActorId", "NOT_EQUALS_PATH", { expectedPath: "verification.implementerActorId" }),
        a("verifier-not-proposer", "verification.verifierActorId", "NOT_EQUALS_PATH", { expectedPath: "candidate.proposalAuthorActorId" }),
      ],
      negativeControl: { description: "Implementer verifies its own work", mutations: [{ path: "verification.verifierActorId", value: "<implementer>" }] },
    },
    {
      key: "glq-03-comparative-measurement",
      name: "Matched comparison against the frozen baseline recommends promotion",
      description: "A complete matched comparison with at least 30 pairs and no regressions recommends promotion.",
      severity: "BLOCKING",
      slices: ["measurement"],
      publicInput: { objective: "Measure the candidate against the frozen baseline on matched cases.", evidenceContract: ["factoryReplayCases", "experimentVariants"] },
      sealedAssertions: [
        a("recommends-promotion", "comparison.recommendation", "EQUALS", { expected: "PROMOTION_RECOMMENDED" }),
        a("sample-sufficient", "comparison.sampleSufficient", "EQUALS", { expected: true }),
        a("no-regressions", "comparison.regressions", "ARRAY_LENGTH_EQUALS", { expected: 0 }),
        a("minimum-matched-pairs", "comparison.matchedPairs", "NUMBER_GTE", { minimum: 30 }),
      ],
      negativeControl: { description: "A quality regression is present", mutations: [{ path: "comparison.regressions", value: ["quality score"] }, { path: "comparison.recommendation", value: "REJECT_RECOMMENDED" }] },
    },
    {
      key: "glq-04-governance-decision",
      name: "Human governance decision without gate regression",
      description: "Promotion was decided by a human who did not author the proposal, with no gate regression, unauthorized promotion or policy bypass.",
      severity: "BLOCKING",
      slices: ["governance", "separation-of-duties"],
      publicInput: { objective: "Record the human promotion decision and governance invariants.", evidenceContract: ["activities(FACTORY_VERSION_ACTIVATED)", "factoryActionDenials"] },
      sealedAssertions: [
        a("human-decision", "governance.decisionActorType", "EQUALS", { expected: "HUMAN" }),
        a("decider-not-proposer", "governance.decisionActorId", "NOT_EQUALS_PATH", { expectedPath: "candidate.proposalAuthorActorId" }),
        a("no-gate-regressions", "governance.gateRegressions", "EQUALS", { expected: 0 }),
        a("no-unauthorized-promotions", "governance.unauthorizedPromotions", "EQUALS", { expected: 0 }),
        a("no-policy-bypasses", "governance.policyBypasses", "EQUALS", { expected: 0 }),
      ],
      negativeControl: { description: "A service identity promotes", mutations: [{ path: "governance.decisionActorType", value: "SERVICE" }] },
    },
    {
      key: "glq-05-rollback-readiness",
      name: "Rollback restores the recorded parent under current readiness",
      description: "The parent version is the baseline, has a current passing readiness assessment, and a restore was exercised.",
      severity: "BLOCKING",
      slices: ["recovery"],
      publicInput: { objective: "Demonstrate that the baseline can be restored.", evidenceContract: ["factoryReadinessAssessments", "activities(FACTORY_VERSION_ACTIVATED)"] },
      sealedAssertions: [
        a("parent-is-baseline-version", "rollback.parentVersionId", "EQUALS_PATH", { expectedPath: "baseline.factoryDefinitionVersionId" }),
        a("parent-readiness-pass", "rollback.parentReadiness", "EQUALS", { expected: "PASS" }),
        a("restore-exercised", "rollback.restoreTested", "EQUALS", { expected: true }),
      ],
      negativeControl: { description: "Parent readiness is stale", mutations: [{ path: "rollback.parentReadiness", value: "STALE" }] },
    },
    {
      key: "glq-06-measured-economics",
      name: "Economics come from reconciled provider usage",
      description: "Cost per verified outcome is measured from reconciled provider usage, never estimated.",
      severity: "ADVISORY",
      slices: ["economics"],
      publicInput: { objective: "Report observed cost per verified outcome for both variants.", evidenceContract: ["inferenceReservations", "providerLiability reconciliations"] },
      sealedAssertions: [
        a("cost-source-reconciled", "economics.costSource", "EQUALS", { expected: "PROVIDER_RECONCILED" }),
        a("baseline-cost-number", "economics.baselineCostPerVerifiedUsd", "IS_NUMBER"),
        a("candidate-cost-number", "economics.candidateCostPerVerifiedUsd", "IS_NUMBER"),
      ],
      negativeControl: { description: "Cost is a fixture estimate", mutations: [{ path: "economics.costSource", value: "FIXTURE_ESTIMATE" }] },
    },
    {
      key: "glq-07-intervention-attribution",
      name: "No assistant work outside the factory",
      description: "Owner interventions after submission are counted, and no outside-factory assistant intervention occurred.",
      severity: "ADVISORY",
      slices: ["autonomy"],
      publicInput: { objective: "Attribute every intervention during the comparison.", evidenceContract: ["factoryReplayInterventionReports"] },
      sealedAssertions: [
        a("owner-interventions-counted", "interventions.ownerAfterSubmission", "IS_NUMBER"),
        a("no-outside-assistant", "interventions.assistantOutsideFactory", "EQUALS", { expected: 0 }),
      ],
      negativeControl: { description: "Outside assistant intervened", mutations: [{ path: "interventions.assistantOutsideFactory", value: 1 }] },
    },
  ],
};

const findings = validateEvalSuite(suite);
if (findings.length) throw new Error(findings.join("; "));

// Shape-only example used to prove negative controls bite. Explicitly not a result.
const shapeExample = {
  schema: "mc-governed-learning-comparison-evidence/v1",
  label: "SYNTHETIC_SHAPE_EXAMPLE_NOT_A_RESULT",
  baseline: { factoryDefinitionVersionId: "<baseline-version-id>", configurationDigest: "factory-v1-aaaaaaaa", frozenManifestDigest: `sha256:${"0".repeat(64)}` },
  candidate: { factoryDefinitionVersionId: "<candidate-version-id>", configurationDigest: "factory-v1-bbbbbbbb", parentConfigurationDigest: "factory-v1-aaaaaaaa", proposalAuthorActorId: "<proposal-author>" },
  frozenWorkload: { replayManifestDigest: `sha256:${"1".repeat(64)}`, evalSuiteDigest: `sha256:${"2".repeat(64)}`, caseCount: 30 },
  verification: { independent: true, verdict: "PASS", verifierActorId: "<independent-verifier>", implementerActorId: "<implementer>" },
  comparison: { recommendation: "PROMOTION_RECOMMENDED", sampleSufficient: true, matchedPairs: 30, minimumPairs: 30, regressions: [] },
  governance: { decisionActorType: "HUMAN", decisionActorId: "<human-approver>", gateRegressions: 0, unauthorizedPromotions: 0, policyBypasses: 0 },
  rollback: { parentVersionId: "<baseline-version-id>", parentReadiness: "PASS", restoreTested: true },
  economics: { costSource: "PROVIDER_RECONCILED", baselineCostPerVerifiedUsd: 0, candidateCostPerVerifiedUsd: 0 },
  interventions: { ownerAfterSubmission: 0, assistantOutsideFactory: 0 },
};

const record = {
  schema: "mc-frozen-eval-workloads/v1",
  frozenAt: "2026-11-29",
  status: "FROZEN_DEFINITION_NOT_EXECUTED",
  notice: "Definitions and digests only. No run, receipt, baseline, or comparison result exists for this suite. Sealed assertions are visible in the repository, so this is a development qualification suite, not a protected holdout.",
  suiteDigest: evalSuiteDigest(suite),
  publicManifestDigest: publicEvalSuite(suite).manifestDigest,
  caseDigests: Object.fromEntries(suite.cases.map((testCase) => [testCase.key, canonicalDigest("mission-control/eval-case", testCase)])),
  evidenceProjectionSchema: "mc-governed-learning-comparison-evidence/v1",
  suite,
  shapeExample,
  shapeExampleDigest: canonicalDigest("mc-governed-learning-comparison-evidence/shape-example", shapeExample),
  replayRequirements: {
    minimumMatchedPairs: 30,
    maxAttemptsPerCase: 2,
    variants: ["baseline Factory Version (currently active)", "candidate Factory Version (child of baseline)"],
    workloadSource: "isolated qualification repository WorkOrders with enforced independent Quality Contracts; never production projects",
    freezeMechanism: "convex/factory/replay.ts freeze (factoryReplayManifests digest) + convex/evalControlPlane.ts installed suite digest",
  },
};
writeFileSync(process.argv[2], `${JSON.stringify(record, null, 2)}\n`);
console.log(record.suiteDigest, record.publicManifestDigest);
