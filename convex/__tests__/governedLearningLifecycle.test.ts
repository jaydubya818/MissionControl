import "./support/domainFunctions.fixture";
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import scenarioEvidence from "../../docs/testing/evidence/system-factory-e2e-v2/scenario-evidence.json";
import frozenWorkloads from "../../docs/qualification/workstreams/ws-GH-frozen-eval-workloads-v1.json";
import {
  MISSION_CONTROL_GOLDEN_SUITE_V1,
  canonicalDigest,
  evalSuiteDigest,
  evaluateEvalCase,
  runSuiteNegativeControls,
  validateEvalSuite,
  type EvalSuiteDefinition,
} from "@mission-control/shared";
import { installGoldenSuiteV1, promoteRunToBaseline, recordSuiteRun } from "../evalControlPlane";
import { activate } from "../factory/configuration";
import { get as getSuggestion, recordMeasurement, resolve, transitionLifecycle } from "../factory/metaLoop";
import { getExperimentReview } from "../factory/learning";
import { evaluateFactoryAction } from "../companyContext";
import { assertReplayManifest, replayDigest } from "../lib/factoryReplay";
import { context as replayContext, installManifest } from "./fixtures/factoryReplay.fixture";
import { handler, memoryDb, operatorCtx, type Row } from "./helpers/memoryDb.fixture";

/**
 * Governed learning lifecycle:
 * Observed execution -> Evidence -> Improvement proposal -> Candidate Factory Version
 * -> Frozen evaluation -> Independent verification -> Comparative measurement
 * -> Governance decision -> Promotion or rejection (and rollback).
 *
 * Real registered handlers run against an in-memory database with the real
 * company-access resolver. No live model, worker, or deployment is involved and
 * nothing here is evidence that a real improvement was measured.
 */

const TENANT = "tenant-a";
const PROJECT = "project-a1";
const NOW = Date.now();

function governanceSeed(): Record<string, Row[]> {
  return {
    tenants: [{ _id: TENANT, name: "Qualification A", slug: "qual-a", active: true }],
    projects: [{ _id: PROJECT, tenantId: TENANT, name: "A1", slug: "a1", githubRepo: "qual/a1" }],
    operators: [
      { _id: "op-approver", tenantId: TENANT, authId: "auth-approver", email: "x@example.invalid", name: "Approver", active: true },
      { _id: "op-improver", tenantId: TENANT, authId: "auth-improver", email: "y@example.invalid", name: "Improver", active: true },
    ],
    roles: [
      { _id: "role-approver", tenantId: TENANT, name: "Factory approver", permissions: ["factory.approve", "factory.improve"] },
      { _id: "role-improver", tenantId: TENANT, name: "Factory improver", permissions: ["factory.improve"] },
    ],
    roleAssignments: [
      { _id: "ra-approver", operatorId: "op-approver", roleId: "role-approver", scope: { type: "project", id: PROJECT } },
      { _id: "ra-improver", operatorId: "op-improver", roleId: "role-improver", scope: { type: "project", id: PROJECT } },
    ],
    teamMemberships: [],
    orgMembers: [],
    featureFlags: [],
  };
}

beforeEach(() => vi.stubEnv("MC_ALLOW_ANONYMOUS_COMPANY_CONTEXT", "0"));
afterEach(() => vi.unstubAllEnvs());

describe("promotion and rollback of a Factory Version require human approval authority", () => {
  function versionSeed() {
    const assessment = (versionId: string, expiresAt: number) => ({
      _id: `assessment-${versionId}`, tenantId: TENANT, projectId: PROJECT, factoryDefinitionId: "fd-a1",
      factoryDefinitionVersionId: versionId, configurationDigest: `factory-v1-digest-${versionId}`,
      status: "PASS", checks: [], assessedBy: "op-approver", assessedAt: NOW - 1_000, expiresAt,
    });
    const version = (id: string, number: number) => ({
      _id: id, tenantId: TENANT, projectId: PROJECT, factoryDefinitionId: "fd-a1", version: number,
      configurationDigest: `factory-v1-digest-${id}`, repositoryId: "repo-a1", workflowId: "wf",
      executor: { adapter: "codex", version: "v1" }, budget: { maxCostUsd: 5, maxRuntimeMinutes: 30, maxAttempts: 2 },
      verifierIds: [], riskBoundary: "GREEN", recovery: { pause: false, cancel: true, retry: true, resume: false },
      createdBy: "op-approver", createdAt: NOW - 10_000,
    });
    return {
      ...governanceSeed(),
      factoryDefinitions: [{ _id: "fd-a1", tenantId: TENANT, projectId: PROJECT, repositoryId: "repo-a1", name: "A1 Factory",
        status: "ACTIVE", activeVersionId: "ver-2", latestVersion: 2, createdBy: "op-approver", createdAt: NOW - 20_000, updatedAt: NOW - 5_000 }],
      factoryDefinitionVersions: [version("ver-1", 1), version("ver-2", 2), version("ver-stale", 3)],
      factoryReadinessAssessments: [
        assessment("ver-1", NOW + 60 * 60_000),
        assessment("ver-2", NOW + 60 * 60_000),
        assessment("ver-stale", NOW - 1),
      ],
      activities: [],
    };
  }

  it("refuses promotion from a service identity (no human session) and from an improve-only identity", async () => {
    const { db } = memoryDb(versionSeed());
    await expect(handler(activate)(operatorCtx(db, null), { factoryDefinitionVersionId: "ver-1" }))
      .rejects.toThrow("Company account is unavailable or unauthorized.");
    await expect(handler(activate)(operatorCtx(db, "auth-improver"), { factoryDefinitionVersionId: "ver-1" }))
      .rejects.toThrow("does not permit this factory action");
    expect((await db.get("fd-a1")).activeVersionId).toBe("ver-2");
  });

  it("rolls back by re-activating the previous version under current readiness, with an attributed audit record", async () => {
    const { db, rows } = memoryDb(versionSeed());
    await expect(handler(activate)(operatorCtx(db, "auth-approver"), { factoryDefinitionVersionId: "ver-1" }))
      .resolves.toEqual({ factoryDefinitionId: "fd-a1", activeVersionId: "ver-1" });
    expect((await db.get("fd-a1")).activeVersionId).toBe("ver-1");
    expect(rows("activities")).toEqual([expect.objectContaining({
      action: "FACTORY_VERSION_ACTIVATED", actorType: "HUMAN", actorId: "op-approver", targetId: "ver-1",
    })]);
    await handler(activate)(operatorCtx(db, "auth-approver"), { factoryDefinitionVersionId: "ver-2" });
    expect((await db.get("fd-a1")).activeVersionId).toBe("ver-2");
  });

  it("does not let rollback or promotion bypass readiness for the exact frozen configuration", async () => {
    const { db } = memoryDb(versionSeed());
    await expect(handler(activate)(operatorCtx(db, "auth-approver"), { factoryDefinitionVersionId: "ver-stale" }))
      .rejects.toThrow("A current passing readiness assessment for this exact Factory version is required.");
    await db.patch("ver-1", { configurationDigest: "factory-v1-digest-edited-after-assessment" });
    await expect(handler(activate)(operatorCtx(db, "auth-approver"), { factoryDefinitionVersionId: "ver-1" }))
      .rejects.toThrow("A current passing readiness assessment for this exact Factory version is required.");
    expect((await db.get("fd-a1")).activeVersionId).toBe("ver-2");
  });
});

describe("improvement proposal governance decisions", () => {
  function proposalSeed(status: string) {
    return {
      ...governanceSeed(),
      metaLoopSuggestions: [{ _id: "proposal-1", projectId: PROJECT, kind: "SKILL_UPDATE", title: "Tighten verifier prompt",
        summary: "Recurring verification retries.", status, workOrderId: "wo-improvement", dedupeKey: "proposal-1", createdAt: NOW - 1_000 }],
      workOrders: [{ _id: "wo-improvement", projectId: PROJECT, state: "DONE" }],
      activities: [],
    };
  }

  it("requires approval authority to roll back an improvement", async () => {
    const { db } = memoryDb(proposalSeed("EFFECTIVE"));
    await expect(handler(transitionLifecycle)(operatorCtx(db, "auth-improver"), { suggestionId: "proposal-1", toStatus: "ROLLED_BACK", reason: "regressed" }))
      .rejects.toThrow("does not permit this factory action");
    await handler(transitionLifecycle)(operatorCtx(db, "auth-approver"), { suggestionId: "proposal-1", toStatus: "ROLLED_BACK", reason: "regressed" });
    expect((await db.get("proposal-1")).status).toBe("ROLLED_BACK");
  });

  it.each(["ROLLED_BACK", "RETIRED", "DISMISSED", "REJECTED"])(
    "does not let a later measurement reopen a %s proposal as effective",
    async (status) => {
      const { db, rows } = memoryDb(proposalSeed(status));
      await expect(handler(recordMeasurement)(operatorCtx(db, "auth-improver"), {
        suggestionId: "proposal-1", baseline: 10, result: 2, target: 5, targetDirection: "LOWER_IS_BETTER",
        unit: "retries", evidenceRefs: ["experiment:1"],
      })).rejects.toThrow(`Measurement cannot reopen a ${status} improvement proposal`);
      expect((await db.get("proposal-1")).status).toBe(status);
      expect(rows("activities")).toHaveLength(0);
    },
  );
});

describe("learning-candidate promotion requires a passing comparison against the baseline", () => {
  const baselineMetrics = { successRate: 0.9, averageDurationMs: 100, averageCostUsd: 1, averageScore: 0.95 };

  function learningSeed(input: { experimentStatus?: string; candidateMetrics?: Record<string, number> | null }) {
    const variants: Row[] = [{ _id: "variant-baseline", projectId: PROJECT, experimentId: "exp-1", name: "Current baseline",
      sampleSize: 40, metrics: baselineMetrics }];
    if (input.candidateMetrics !== null) {
      variants.push({ _id: "variant-candidate", projectId: PROJECT, experimentId: "exp-1", name: "Proposed candidate",
        sampleSize: 40, metrics: input.candidateMetrics ?? baselineMetrics });
    }
    return {
      ...governanceSeed(),
      metaLoopSuggestions: [{ _id: "candidate-1", projectId: PROJECT, repositoryId: "repo-a1", kind: "SKILL_UPDATE",
        title: "Verifier prompt candidate", summary: "Fewer retries expected.", status: "ACCEPTED", candidateType: "PROMPT_UPDATE",
        proposedChange: "Use the candidate verifier prompt.", learningClusterId: "cluster-1", experimentId: "exp-1",
        acceptanceAuthority: false, impact: "MEDIUM", risk: "MEDIUM", sourceLinks: ["trace:1"], createdAt: NOW - 1_000 }],
      experiments: [{ _id: "exp-1", projectId: PROJECT, status: input.experimentStatus ?? "COMPLETED", metadata: {} }],
      experimentVariants: variants,
    };
  }

  function actionCtx(db: unknown, subject: string | null) {
    const queryCtx = operatorCtx(db, subject);
    const realQueries: Record<string, unknown> = {
      "factory/metaLoop:get": getSuggestion,
      "companyContext:evaluateFactoryAction": evaluateFactoryAction,
      "factory/learning:getExperimentReview": getExperimentReview,
    };
    const mutations: Array<{ name: string; args: any }> = [];
    const ctx = {
      runQuery: async (reference: unknown, args: any) => {
        const name = getFunctionName(reference as any);
        if (realQueries[name]) return await handler(realQueries[name])(queryCtx, args);
        if (name === "projects:get") return await (db as any).get(args.projectId);
        if (name === "featureFlags:isEnabled") return true;
        if (name === "workflows:get") return { workflowId: "feature-dev", version: 1, active: true };
        throw new Error(`Unexpected query ${name}`);
      },
      runMutation: async (reference: unknown, args: any) => {
        const name = getFunctionName(reference as any);
        mutations.push({ name, args });
        if (name === "companyContext:recordFactoryActionDenial") return null;
        if (name === "missions:createDraft") return { mission: { _id: "mission-1" }, created: true };
        if (name === "missions:savePlanDraft") return { plan: { _id: "plan-1" }, created: true };
        if (name === "missions:submitPlan") return { plan: { _id: "plan-1", status: "PROPOSED" }, created: true };
        if (name === "factory/metaLoop:applyResolution") return args.suggestionId;
        throw new Error(`Unexpected mutation ${name}`);
      },
    };
    return { ctx, mutations };
  }

  const promote = (ctx: unknown) => handler(resolve)(ctx, { suggestionId: "candidate-1", action: "ACCEPT" });
  const promoted = (mutations: Array<{ name: string }>) => mutations.some((call) => call.name === "missions:createDraft");

  it("refuses promotion by a service identity (no human session)", async () => {
    const { db } = memoryDb(learningSeed({ candidateMetrics: { ...baselineMetrics, successRate: 0.97 } }));
    const { ctx, mutations } = actionCtx(db, null);
    await expect(promote(ctx)).rejects.toThrow("Company account is unavailable or unauthorized.");
    expect(mutations).toEqual([]);
  });

  it("refuses promotion by an improve-only (proposal) identity and records the denial", async () => {
    const { db } = memoryDb(learningSeed({ candidateMetrics: { ...baselineMetrics, successRate: 0.97 } }));
    const { ctx, mutations } = actionCtx(db, "auth-improver");
    await expect(promote(ctx)).rejects.toThrow("This factory operation is unavailable or unauthorized.");
    expect(promoted(mutations)).toBe(false);
    expect(mutations).toEqual([expect.objectContaining({ name: "companyContext:recordFactoryActionDenial",
      args: expect.objectContaining({ actorId: "op-improver", permission: "factory.approve" }) })]);
  });

  it("refuses promotion before the comparative experiment is complete", async () => {
    const { db } = memoryDb(learningSeed({ experimentStatus: "RUNNING", candidateMetrics: { ...baselineMetrics, successRate: 0.97 } }));
    const { ctx, mutations } = actionCtx(db, "auth-approver");
    await expect(promote(ctx)).rejects.toThrow("Complete the linked canonical experiment");
    expect(promoted(mutations)).toBe(false);
  });

  it.each([
    ["a quality-score regression hidden by a cost gain", { ...baselineMetrics, averageCostUsd: 0.5, averageScore: 0.2 }],
    ["a success-rate regression", { ...baselineMetrics, successRate: 0.7 }],
    ["no measured difference from the baseline", { ...baselineMetrics }],
    ["a candidate without a measured variant", null],
  ])("refuses promotion for %s", async (_label, candidateMetrics) => {
    const { db } = memoryDb(learningSeed({ candidateMetrics }));
    const { ctx, mutations } = actionCtx(db, "auth-approver");
    await expect(promote(ctx)).rejects.toThrow("requires a completed comparison that recommends promotion");
    expect(promoted(mutations)).toBe(false);
    expect((await db.get("candidate-1")).missionPlanId).toBeUndefined();
  });

  it("submits a governed Mission plan (not live configuration) when the comparison recommends promotion", async () => {
    const { db } = memoryDb(learningSeed({ candidateMetrics: { ...baselineMetrics, successRate: 0.97, averageScore: 0.96 } }));
    const { ctx, mutations } = actionCtx(db, "auth-approver");
    await expect(promote(ctx)).resolves.toEqual({ suggestionId: "candidate-1", missionId: "mission-1", missionPlanId: "plan-1" });
    expect(mutations.map((call) => call.name)).toEqual([
      "missions:createDraft", "missions:savePlanDraft", "missions:submitPlan", "factory/metaLoop:applyResolution",
    ]);
    expect(mutations[0].args.metadata).toMatchObject({ acceptanceAuthority: false, factoryLearningCandidateId: "candidate-1" });
  });
});

describe("frozen evaluation workloads are digest-bound", () => {
  function evalRunInput(suiteId: string, runKey: string, failingCaseKey?: string) {
    const suiteDigest = evalSuiteDigest(MISSION_CONTROL_GOLDEN_SUITE_V1);
    return {
      projectId: PROJECT,
      suiteId,
      runKey,
      idempotencyKey: runKey,
      runStatus: "COMPLETED",
      provenance: {
        repository: "qual/a1",
        revision: "0123456789abcdef0123456789abcdef01234567",
        adapter: {
          id: "system-factory-scenario-evidence",
          version: "1.0.0",
          digest: canonicalDigest("mission-control/eval-adapter", { id: "system-factory-scenario-evidence", version: "1.0.0" }),
        },
        runtime: { name: "node", version: "24.0.0" },
        datasetDigest: suiteDigest,
        resolvedConfigDigest: canonicalDigest("mission-control/eval-config", { suiteDigest, seed: "test" }),
        seed: "test",
        artifacts: [{ path: "scenario-evidence.json", digest: canonicalDigest("mission-control/eval-artifact", scenarioEvidence) }],
      },
      outcomes: MISSION_CONTROL_GOLDEN_SUITE_V1.cases.map((testCase) => ({
        caseKey: testCase.key,
        status: "SCORED",
        actual: testCase.key === failingCaseKey ? {} : scenarioEvidence,
        evidenceRefs: ["scenario-evidence.json"],
      })),
      startedAt: 1_000,
      finishedAt: 2_000,
    };
  }

  async function installed() {
    const fixture = memoryDb({ ...governanceSeed(), activities: [] });
    const ctx = operatorCtx(fixture.db, "auth-improver");
    const { suiteId } = await handler(installGoldenSuiteV1)(ctx, { projectId: PROJECT });
    return { ...fixture, ctx, suiteId };
  }

  it.each([
    ["sealed acceptance criteria", (row: Row) => { row.definition.sealedAssertions = row.definition.sealedAssertions.slice(1); }],
    ["the public workload objective", (row: Row) => { row.definition.publicInput.objective += " (edited after freeze)"; }],
    ["the case severity", (row: Row) => { row.definition.severity = row.definition.severity === "BLOCKING" ? "ADVISORY" : "BLOCKING"; }],
  ])("refuses runs and baselines after %s change post-freeze", async (_label, tamper) => {
    const { ctx, rows, suiteId } = await installed();
    const first = await handler(recordSuiteRun)(ctx, evalRunInput(suiteId, "run-before-edit"));
    tamper(rows("evalSuiteCases")[0]);
    await expect(handler(recordSuiteRun)(ctx, evalRunInput(suiteId, "run-after-edit")))
      .rejects.toThrow("Stored eval suite does not match its immutable digest.");
    await expect(handler(promoteRunToBaseline)(ctx, { projectId: PROJECT, runId: first.runId, baselineId: "baseline-1", reason: "freeze" }))
      .rejects.toThrow("Stored eval suite does not match its immutable digest.");
    expect(rows("evalBaselines")).toHaveLength(0);
  });

  it("keeps a frozen baseline immutable and reports a blocking regression against it", async () => {
    const { ctx, rows, suiteId } = await installed();
    const first = await handler(recordSuiteRun)(ctx, evalRunInput(suiteId, "baseline-run"));
    await handler(promoteRunToBaseline)(ctx, { projectId: PROJECT, runId: first.runId, baselineId: "baseline-1", reason: "frozen baseline" });
    await expect(handler(promoteRunToBaseline)(ctx, { projectId: PROJECT, runId: first.runId, baselineId: "baseline-1", reason: "overwrite" }))
      .rejects.toThrow("Baseline id already exists and baseline contents are immutable.");

    const blockingCase = MISSION_CONTROL_GOLDEN_SUITE_V1.cases.find((testCase) => testCase.severity === "BLOCKING")!;
    const regressed = await handler(recordSuiteRun)(ctx, evalRunInput(suiteId, "candidate-run", blockingCase.key));
    expect(regressed.receipt.verdict).toBe("FAIL");
    expect(regressed.receipt.regressions).toEqual(expect.arrayContaining([
      expect.objectContaining({ scope: "CASE", key: blockingCase.key, blocking: true }),
    ]));

    rows("evalBaselines")[0].baseline.cases[0].score = 0;
    await expect(handler(recordSuiteRun)(ctx, evalRunInput(suiteId, "after-baseline-edit")))
      .rejects.toThrow("Stored eval baseline is invalid: Baseline digest does not match its contents.");
  });

  it("rejects a frozen replay workload edited after freeze even when the outer digest is recomputed", () => {
    const fixture = replayContext();
    const manifest = installManifest(fixture);
    expect(() => assertReplayManifest(manifest as any)).not.toThrow();
    const edited = structuredClone(manifest);
    edited.definition.cases[0].workload.acceptanceCriteria = [];
    edited.digest = replayDigest(edited.definition);
    expect(() => assertReplayManifest(edited as any)).toThrow("Frozen replay manifest failed integrity validation.");
    const relimited = structuredClone(manifest);
    relimited.definition.maxAttemptsPerCase = 5;
    expect(() => assertReplayManifest(relimited as any)).toThrow("Frozen replay manifest failed integrity validation.");
  });
});

describe("prepared frozen governed-learning workload definitions (no results)", () => {
  const suite = frozenWorkloads.suite as unknown as EvalSuiteDefinition;

  it("is a valid suite whose recorded digests match its contents", () => {
    expect(frozenWorkloads.status).toBe("FROZEN_DEFINITION_NOT_EXECUTED");
    expect(validateEvalSuite(suite)).toEqual([]);
    expect(evalSuiteDigest(suite)).toBe(frozenWorkloads.suiteDigest);
    for (const testCase of suite.cases) {
      expect(canonicalDigest("mission-control/eval-case", testCase)).toBe((frozenWorkloads.caseDigests as Record<string, string>)[testCase.key]);
    }
    expect(canonicalDigest("mc-governed-learning-comparison-evidence/shape-example", frozenWorkloads.shapeExample))
      .toBe(frozenWorkloads.shapeExampleDigest);
  });

  it("changes its digest when any acceptance criterion is edited", () => {
    const edited = structuredClone(suite);
    (edited.cases[2].sealedAssertions[3] as { minimum: number }).minimum = 5;
    expect(evalSuiteDigest(edited)).not.toBe(frozenWorkloads.suiteDigest);
  });

  it("accepts the labelled shape example and every negative control strictly degrades it", () => {
    expect(frozenWorkloads.shapeExample.label).toBe("SYNTHETIC_SHAPE_EXAMPLE_NOT_A_RESULT");
    for (const testCase of suite.cases) {
      expect(evaluateEvalCase(testCase, { caseKey: testCase.key, status: "SCORED", actual: frozenWorkloads.shapeExample, evidenceRefs: ["shape"] }).verdict)
        .toBe("PASS");
    }
    expect(runSuiteNegativeControls(suite, frozenWorkloads.shapeExample).filter((control) => !control.passed)).toEqual([]);
  });
});
