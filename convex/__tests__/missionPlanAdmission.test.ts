import { describe, expect, it } from "vitest";
import { resolveExecutionRoute, type ExecutionRoutingCandidate } from "@mission-control/shared";
import {
  evaluateMissionPlanAdmission,
  routeAdmissionFindings,
  routeCandidatesFromResult,
  type MissionPlanAdmissionInput,
} from "../lib/missionPlanAdmission";
import type { MissionPlanAssertionInput, MissionPlanBlueprintInput, MissionPlanInput } from "../lib/missionPlan";

const assertion: MissionPlanAssertionInput = {
  assertionId: "ASSERT-001",
  title: "Behavior is verified",
  outcome: "The approved behavior is observable.",
  verificationMethod: "TEST",
  passCondition: "The exact command exits zero.",
  requiredEvidence: "Durable test output",
  requiresIndependentValidation: true,
  waiverAllowed: false,
};

const worker: MissionPlanBlueprintInput = {
  id: "WO-001",
  title: "Implement the change",
  desiredOutcome: "The candidate matches the Mission contract.",
  workflowId: "software-delivery",
  workflowVersion: 1,
  sequence: 1,
  role: "WORKER",
  isMutating: true,
  priority: 2,
  riskLevel: "MEDIUM",
  branchStrategy: "isolated-worktree",
  constraints: ["Preserve the acceptance boundary"],
  requiredApprovals: [],
  estimatedCostUsd: 2,
  implementationPolicy: {
    allowedCommands: ["npm test"],
    independentVerification: {
      executable: "npm",
      args: ["run", "test:browser"],
      category: "INTEGRATION_TEST",
      commandClass: "TEST",
      evidenceCategory: "TEST_RESULT",
      timeoutMs: 120_000,
    },
    maxFilesChanged: 12,
    maxLinesChanged: 700,
    maxCostUsd: 2,
    maxAttempts: 2,
    timeoutMinutes: 30,
    stopCondition: "Stop after the exact candidate is committed.",
  },
  dependsOnBlueprintIds: [],
  assertionIds: [assertion.assertionId],
};

const validator: MissionPlanBlueprintInput = {
  id: "WO-002",
  title: "Independently verify the candidate",
  desiredOutcome: "The exact delivered candidate is verified.",
  workflowId: "software-delivery",
  workflowVersion: 1,
  sequence: 2,
  role: "VALIDATOR",
  isMutating: false,
  priority: 2,
  riskLevel: "MEDIUM",
  constraints: [],
  requiredApprovals: [],
  estimatedCostUsd: 1,
  dependsOnBlueprintIds: ["WO-001"],
  assertionIds: [assertion.assertionId],
};

function plan(overrides: Partial<MissionPlanInput> = {}): MissionPlanInput {
  return {
    summary: "Deliver the change.",
    rollbackApproach: "Revert the candidate commit.",
    estimatedCostUsd: 3,
    repository: "owner/repo",
    repositoryBranch: "main",
    workOrderBlueprints: [worker, validator],
    assertions: [assertion],
    ...overrides,
  };
}

function admit(overrides: Partial<MissionPlanAdmissionInput> = {}) {
  return evaluateMissionPlanAdmission({
    plan: plan(),
    mission: { budgetUsd: 5, context: "A small to-do application." },
    codeScopes: [{ includePaths: ["src/**", "scripts/**"], excludePaths: [] }],
    ...overrides,
  });
}

const codes = (result: ReturnType<typeof admit>) => result.errors.map((error) => error.code);

describe("pre-presentation Mission plan admission", () => {
  it("admits a complete plan and compiles every blueprint exactly as release would", () => {
    const result = admit();
    expect(result.errors).toEqual([]);
    expect(result.compiled.map((item) => item.blueprint.id)).toEqual(["WO-001", "WO-002"]);
    const validatorContract = result.compiled[1].contract as any;
    expect(validatorContract.verificationContract.enforcementMode).toBe("ENFORCED");
    expect(validatorContract.changeBudget.allowedPaths).toEqual([]);
  });

  it("rejects a validator that has no verifier to freeze (missing verification contract)", () => {
    const result = admit({ plan: plan({ workOrderBlueprints: [{ ...worker, implementationPolicy: { ...worker.implementationPolicy!, independentVerification: undefined } }, validator] }) });
    expect(codes(result)).toContain("validator-verification-source-required");
    expect(result.compiled).toEqual([]);
  });

  it("rejects a mutating WorkOrder with no change budget inputs (missing change budget / code scope)", () => {
    const noMaxLines = { ...worker, implementationPolicy: { ...worker.implementationPolicy!, maxLinesChanged: undefined } };
    expect(codes(admit({ plan: plan({ workOrderBlueprints: [noMaxLines, validator] }) }))).toContain("implementation-max-lines-invalid");
    const noScope = admit({ codeScopes: [] });
    expect(codes(noScope)).toContain("contract-compile-failed");
    expect(noScope.errors.find((error) => error.code === "contract-compile-failed")?.message).toMatch(/code scope/);
  });

  it("rejects a plan with no cost estimate on a worker or validator (BUDGET_ESTIMATE_UNKNOWN before the human sees it)", () => {
    const noWorkerEstimate = admit({ plan: plan({ workOrderBlueprints: [{ ...worker, estimatedCostUsd: undefined }, validator] }) });
    expect(codes(noWorkerEstimate)).toEqual(["cost-estimate-required"]);
    expect(noWorkerEstimate.errors[0].blueprintId).toBe("WO-001");
    expect(codes(admit({ plan: plan({ workOrderBlueprints: [worker, { ...validator, estimatedCostUsd: undefined }] }) }))).toContain("validator-cost-estimate-required");
  });

  it("rejects an estimate above the approved WorkOrder cap and a plan above the Mission budget", () => {
    expect(codes(admit({ plan: plan({ workOrderBlueprints: [{ ...worker, estimatedCostUsd: 3 }, validator] }) }))).toContain("cost-estimate-exceeds-work-order-cap");
    expect(codes(admit({ mission: { budgetUsd: 2.5 } }))).toContain("plan-cost-exceeds-mission-budget");
    expect(codes(admit({ mission: { budgetUsd: 3 } }))).toEqual([]);
  });

  it("rejects a declared risk the contract classifies higher (wrong classification), instead of silently reclassifying at release", () => {
    const broad = { ...worker, riskLevel: "MEDIUM" as const, implementationPolicy: { ...worker.implementationPolicy!, maxLinesChanged: 2_500 } };
    const result = admit({ plan: plan({ workOrderBlueprints: [broad, validator] }) });
    expect(codes(result)).toEqual(["risk-classification-understated"]);
    expect(result.errors[0].message).toMatch(/classifies as HIGH/);
    // Declaring the real risk is admitted.
    expect(admit({ plan: plan({ workOrderBlueprints: [{ ...broad, riskLevel: "HIGH" }, validator] }) }).errors).toEqual([]);
    // A scope that touches production credentials is CRITICAL, not LOW (blueprint constraints become positive constraints).
    const secrets = { ...worker, riskLevel: "LOW" as const, constraints: ["Rotate the production credential store"] };
    expect(codes(admit({ plan: plan({ workOrderBlueprints: [secrets, validator] }) }))).toEqual(["risk-classification-understated"]);
    // A negated boundary is not a risk: "no production access" stays LOW.
    const negated = { ...worker, riskLevel: "LOW" as const, constraints: ["No production access and no secrets"] };
    expect(admit({ plan: plan({ workOrderBlueprints: [negated, validator] }) }).errors).toEqual([]);
    const titled = { ...worker, riskLevel: "LOW" as const, title: "Update production infrastructure credentials" };
    expect(codes(admit({ plan: plan({ workOrderBlueprints: [titled, validator] }) }))).toContain("risk-classification-understated");
  });

  it("rejects invalid predecessors: unknown, self, out of order, cyclic, and a validator whose predecessor is not mutating", () => {
    const unknown = admit({ plan: plan({ workOrderBlueprints: [worker, { ...validator, dependsOnBlueprintIds: ["WO-404"] }] }) });
    expect(codes(unknown)).toContain("blueprint-dependency-unknown");
    const self = admit({ plan: plan({ workOrderBlueprints: [{ ...worker, dependsOnBlueprintIds: ["WO-001"] }, validator] }) });
    expect(codes(self)).toContain("blueprint-dependency-self");
    const reversed = admit({ plan: plan({ workOrderBlueprints: [{ ...worker, sequence: 3 }, validator] }) });
    expect(codes(reversed)).toContain("blueprint-dependency-order");
    const cyclic = admit({ plan: plan({ workOrderBlueprints: [{ ...worker, dependsOnBlueprintIds: ["WO-002"], sequence: 2 }, { ...validator, sequence: 3 }] }) });
    expect(codes(cyclic).some((code) => code.startsWith("blueprint-dependency"))).toBe(true);
    const nonMutatingPredecessor = admit({ plan: plan({ workOrderBlueprints: [{ ...worker, isMutating: false }, validator] }) });
    expect(codes(nonMutatingPredecessor)).toContain("validator-verification-source-required");
    expect(codes(admit({ plan: plan({ workOrderBlueprints: [worker, { ...validator, dependsOnBlueprintIds: [] }] }) }))).toContain("validator-dependency-required");
  });

  it("rejects a validator classified as mutating (wrong role classification)", () => {
    expect(codes(admit({ plan: plan({ workOrderBlueprints: [worker, { ...validator, isMutating: true }] }) }))).toContain("validator-must-be-read-only");
  });

  it("rejects a spec-bound plan whose assertions reference an unknown Spec requirement instead of failing inside approval", () => {
    const result = admit({
      plan: plan({ assertions: [{ ...assertion, sourceRequirementIds: ["REQ-404"] }] }),
      spec: { requirements: [], nonFunctionalRequirements: [], verificationExpectations: [] } as any,
    });
    expect(codes(result)).toContain("contract-compile-failed");
  });
});

function candidate(overrides: Partial<ExecutionRoutingCandidate["eligibility"]> = {}, tuple: Partial<ExecutionRoutingCandidate["tuple"]> = {}): ExecutionRoutingCandidate {
  return {
    tuple: {
      tupleKey: "v1:digest",
      factoryDefinitionId: "f1",
      factoryDefinitionVersionId: "v1",
      factoryVersion: 1,
      factoryConfigurationDigest: "digest",
      harness: { adapter: "codex", version: "1", capabilityManifestDigest: "m", maturity: "PRODUCTION" },
      model: { provider: "openai", modelId: "m", contextWindow: 200_000, estimatedCostPerRunUsd: 1 },
      backend: "persistent-worker",
      riskBoundary: "YELLOW",
      budget: { maxCostUsd: 5, maxRuntimeMinutes: 60, maxAttempts: 2 },
      ...tuple,
    },
    eligibility: {
      factoryActive: true, factoryVersionActive: true, readiness: "PASS", readinessCurrent: true, readinessDigestMatches: true,
      workflowMatches: true, repositoryMatches: true, repositoryAccess: true, workerEligible: true,
      harnessCapabilitiesSatisfied: true, harnessModelSupported: true, backendSupported: true, isolationSupported: true,
      networkPolicySatisfied: true, credentialPolicySatisfied: true, modelApproved: true, modelAvailable: true,
      productionCertified: true, ...overrides,
    },
    evidence: { windowStartedAt: 0, cutoffAt: 1, attemptCount: 0, verifiedAttemptCount: 0, repositoryAttemptCount: 0 },
  };
}

function route(candidate: ExecutionRoutingCandidate, riskTier: "GREEN" | "YELLOW" | "RED" = "YELLOW", maximumEstimatedCostUsd?: number) {
  return resolveExecutionRoute({
    riskTier,
    candidates: [candidate],
    policy: {
      mode: "ADVISORY", policyVersion: 1, guardedAutoPromoted: false, guardedAutoEnabled: false, minimumVerifiedAttempts: 5,
      minimumEvidenceCoverage: 0.6, minimumScoreMargin: 5, evidenceWindowDays: 30, maximumEstimatedCostUsd,
    },
  });
}

const findings = (result: ReturnType<typeof route>, classifiedRisk: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" = "MEDIUM") =>
  routeAdmissionFindings({ blueprint: { id: "WO-001" }, classifiedRisk, candidates: routeCandidatesFromResult(result) });

describe("pre-presentation route admission (real execution-routing eligibility rules)", () => {
  it("admits a blueprint that a Factory Version qualifies for", () => {
    expect(findings(route(candidate()))).toEqual({ notes: [] });
  });

  it("rejects when no active Factory Version of the right purpose exists", () => {
    expect(findings({ ...route(candidate()), candidates: [] }).error?.code).toBe("route-no-matching-factory");
  });

  it("rejects each plan-attributable incompatibility before approval", () => {
    const cases: Array<[string, ExecutionRoutingCandidate, ("GREEN" | "YELLOW" | "RED")?, number?]> = [
      ["BUDGET_ESTIMATE_UNKNOWN", candidate({}, { model: { provider: "openai", modelId: "m", estimatedCostPerRunUsd: undefined } })],
      ["BUDGET_EXCEEDED", candidate({}, { model: { provider: "openai", modelId: "m", estimatedCostPerRunUsd: 9 } })],
      ["RISK_BOUNDARY_EXCEEDED", candidate(), "RED"],
      ["MODEL_NOT_APPROVED", candidate({ modelApproved: false })],
      ["WORKFLOW_MISMATCH", candidate({ workflowMatches: false })],
      ["PRODUCTION_CERTIFICATION_MISSING", candidate({ productionCertified: false })],
    ];
    for (const [code, input, tier, maximum] of cases) {
      const result = findings(route(input, tier ?? "YELLOW", maximum), tier === "RED" ? "HIGH" : "MEDIUM");
      expect(result.error?.code, code).toBe("route-inadmissible");
      expect(result.error?.message, code).toContain(code);
    }
  });

  it("treats operational state (worker heartbeat, stale readiness) as a dispatch-time concern, not a plan defect", () => {
    expect(findings(route(candidate({ workerEligible: false, workerReason: "worker-heartbeat-stale", readinessCurrent: false }))).error).toBeUndefined();
  });

  it("allows missing production certification for LOW risk only, and says so", () => {
    const uncertified = route(candidate({ productionCertified: false }), "GREEN");
    const low = findings(uncertified, "LOW");
    expect(low.error).toBeUndefined();
    expect(low.notes[0]).toMatch(/qualification admission/);
    expect(findings(uncertified, "MEDIUM").error?.code).toBe("route-inadmissible");
  });

  it("admits when at least one candidate is clean even if another is not", () => {
    const bad = candidate({ modelApproved: false });
    const good = candidate();
    const both = resolveExecutionRoute({
      riskTier: "YELLOW",
      candidates: [bad, { ...good, tuple: { ...good.tuple, tupleKey: "v2:digest", factoryDefinitionVersionId: "v2" } }],
      policy: {
        mode: "ADVISORY", policyVersion: 1, guardedAutoPromoted: false, guardedAutoEnabled: false, minimumVerifiedAttempts: 5,
        minimumEvidenceCoverage: 0.6, minimumScoreMargin: 5, evidenceWindowDays: 30,
      },
    });
    expect(findings(both).error).toBeUndefined();
    // Purpose filtering: only the bad (v1) factory has the right purpose for this blueprint.
    const filtered = routeAdmissionFindings({ blueprint: { id: "WO-001" }, classifiedRisk: "MEDIUM", candidates: routeCandidatesFromResult(both, new Set(["v1"])) });
    expect(filtered.error?.code).toBe("route-inadmissible");
  });
});
