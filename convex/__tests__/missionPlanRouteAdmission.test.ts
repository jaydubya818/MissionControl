import { beforeEach, describe, expect, it, vi } from "vitest";
import { deterministicRouteCandidate } from "../lib/missionPlanAdmission";

const { previewMock, issuesMock } = vi.hoisted(() => ({
  previewMock: vi.fn(),
  issuesMock: vi.fn(),
}));
// The real preview skips isolated-container (deterministic) Factory Versions entirely, so for a repository whose
// only active Factory Versions are native-successor deterministic ones it returns zero candidates.
vi.mock("../lib/executionRouting", () => ({ buildExecutionRoutingPreview: previewMock }));
vi.mock("../lib/factoryWorkflowContract", () => ({ deterministicFactoryVersionIssues: issuesMock }));

import { evaluateMissionPlanRouteAdmission } from "../lib/missionPlanRouteAdmission";

const WORKFLOW = { _id: "wf-producer", workflowId: "native-successor-producer" };
const VERIFIER_WORKFLOW = { _id: "wf-verifier", workflowId: "native-successor-verifier" };

function version(overrides: Record<string, unknown> = {}) {
  return {
    _id: "ver-producer", factoryDefinitionId: "def-producer", workflowId: "wf-producer", purpose: "SOFTWARE",
    executionBackend: "isolated-container", riskBoundary: "GREEN", ...overrides,
  };
}

function ctxFor(input: { definitions: any[]; versions: any[]; workflows?: any[] }) {
  const workflows = input.workflows ?? [WORKFLOW, VERIFIER_WORKFLOW];
  return {
    db: {
      query: (table: string) => ({
        withIndex: (_name: string, build: (q: any) => unknown) => {
          const eqs: Record<string, unknown> = {};
          build({ eq: function eq(field: string, value: unknown) { eqs[field] = value; return this; } });
          const rows = table === "workflows"
            ? workflows.filter((row) => row.workflowId === eqs.workflowId)
            : input.definitions;
          return { first: async () => rows[0] ?? null, collect: async () => rows };
        },
      }),
      get: async (id: string) => input.versions.find((row) => row._id === id) ?? null,
    },
  } as any;
}

const definition = (overrides: Record<string, unknown> = {}) =>
  ({ _id: "def-producer", status: "ACTIVE", activeVersionId: "ver-producer", ...overrides });

// One WORKER blueprint, native-successor shape: LOW risk, estimatedCostUsd 0.
function compiled(overrides: Record<string, unknown> = {}, role = "WORKER", workflowId = "native-successor-producer") {
  return [{
    blueprint: { id: "native-document", role, workflowId, estimatedCostUsd: 0, ...overrides },
    contract: {},
    classifiedRisk: "LOW" as const,
  }] as any;
}

const mission = { _id: "mission-1", projectId: "p", tenantId: "t", repositoryId: "repo-1" } as any;

describe("pre-presentation route admission for deterministic (isolated-container) Factory Versions", () => {
  beforeEach(() => {
    previewMock.mockReset().mockResolvedValue({ result: { candidates: [] } });
    issuesMock.mockReset().mockReturnValue([]);
  });

  it("admits the native-successor shape: the inference preview has no candidates but an active producer Factory Version is registered", async () => {
    const result = await evaluateMissionPlanRouteAdmission(ctxFor({ definitions: [definition()], versions: [version()] }), { mission, compiled: compiled() });
    expect(result.errors).toEqual([]);
  });

  it("still rejects when the repository has no active Factory Version at all", async () => {
    const result = await evaluateMissionPlanRouteAdmission(ctxFor({ definitions: [], versions: [] }), { mission, compiled: compiled() });
    expect(result.errors.map((error) => error.code)).toEqual(["route-no-matching-factory"]);
  });

  it("does not count a Factory whose definition is inactive or whose version is not the active one", async () => {
    for (const definitions of [[definition({ status: "DRAFT" })], [definition({ activeVersionId: undefined })]]) {
      const result = await evaluateMissionPlanRouteAdmission(ctxFor({ definitions, versions: [version()] }), { mission, compiled: compiled() });
      expect(result.errors.map((error) => error.code)).toEqual(["route-no-matching-factory"]);
    }
  });

  it("does not let a producer Factory admit a validator blueprint, or a verification Factory admit a worker", async () => {
    const producerOnly = ctxFor({ definitions: [definition()], versions: [version()] });
    const validator = await evaluateMissionPlanRouteAdmission(producerOnly, { mission, compiled: compiled({}, "VALIDATOR", "native-successor-verifier") });
    expect(validator.errors.map((error) => error.code)).toEqual(["route-no-matching-factory"]);
    const verifierOnly = ctxFor({ definitions: [definition()], versions: [version({ purpose: "VERIFICATION" })] });
    const worker = await evaluateMissionPlanRouteAdmission(verifierOnly, { mission, compiled: compiled() });
    expect(worker.errors.map((error) => error.code)).toEqual(["route-no-matching-factory"]);
  });

  it("rejects a blueprint whose workflow is not the one the deterministic Factory Version runs", async () => {
    const result = await evaluateMissionPlanRouteAdmission(
      ctxFor({ definitions: [definition()], versions: [version({ workflowId: "some-other-workflow" })] }),
      { mission, compiled: compiled() },
    );
    expect(result.errors.map((error) => error.code)).toEqual(["route-inadmissible"]);
    expect(result.errors[0]?.message).toContain("WORKFLOW_MISMATCH");
  });

  it("rejects work above the deterministic Factory's GREEN risk boundary", async () => {
    const result = await evaluateMissionPlanRouteAdmission(
      ctxFor({ definitions: [definition()], versions: [version()] }),
      { mission, compiled: [{ ...compiled()[0], classifiedRisk: "MEDIUM" }] },
    );
    expect(result.errors.map((error) => error.code)).toEqual(["route-inadmissible"]);
    expect(result.errors[0]?.message).toContain("RISK_BOUNDARY_EXCEEDED");
  });

  it("does not admit a deterministic Factory Version whose composition dispatch would refuse", async () => {
    issuesMock.mockReturnValue(["deterministic-composition-invalid"]);
    const result = await evaluateMissionPlanRouteAdmission(ctxFor({ definitions: [definition()], versions: [version()] }), { mission, compiled: compiled() });
    expect(result.errors.map((error) => error.code)).toEqual(["route-no-matching-factory"]);
  });

  it("ignores non-deterministic versions here (the inference preview owns them)", async () => {
    const result = await evaluateMissionPlanRouteAdmission(
      ctxFor({ definitions: [definition()], versions: [version({ executionBackend: "persistent-worker" })] }),
      { mission, compiled: compiled() },
    );
    expect(result.errors.map((error) => error.code)).toEqual(["route-no-matching-factory"]);
  });
});

describe("deterministicRouteCandidate", () => {
  it("is eligible for LOW risk on a matching workflow under a GREEN boundary", () => {
    expect(deterministicRouteCandidate({ workflowMatches: true, classifiedRisk: "LOW", riskBoundary: "GREEN" }).rejectionCodes).toEqual([]);
  });
  it("reports exactly the plan-attributable codes", () => {
    expect(deterministicRouteCandidate({ workflowMatches: false, classifiedRisk: "HIGH", riskBoundary: "YELLOW" }).rejectionCodes)
      .toEqual(["WORKFLOW_MISMATCH", "RISK_BOUNDARY_EXCEEDED"]);
  });
});
