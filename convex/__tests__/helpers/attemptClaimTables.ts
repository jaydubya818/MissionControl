import { CODEX_V1_HARNESS_MANIFEST, CODEX_V1_RUNTIME_ARTIFACT, harnessCapabilityManifestDigest, harnessRuntimeArtifactDigest } from "@mission-control/workflow-engine/harness-contract";
import { computeCanonicalHash } from "../../lib/genomeHash";
import { exactModelRouteDigest, exactModelRouteQualificationSnapshot, exactModelRouteSnapshot, modelRouteQualificationDigest } from "../../lib/modelRouteAdmission";

// Attempt/Host/Factory fixture shared by recovery qualification tests. Same rows as ownLeaseReclaim.test.ts
// (kept as a copy so that existing suite is untouched); see that file for the stubbing rationale.
export type Row = Record<string, any> & { _id: string };
export const BASE = "a".repeat(40);
export const LEASE_MS = 120_000;

export function buildAttemptTables(): Record<string, Row[]> {
  const harnessDigest = harnessCapabilityManifestDigest(CODEX_V1_HARNESS_MANIFEST);
  const runtimeDigest = harnessRuntimeArtifactDigest(CODEX_V1_RUNTIME_ARTIFACT);
  const route = exactModelRouteSnapshot({ provider: "openai", providerRoute: "openai", modelId: "fixture-explicit-model" });
  const routeDigest = exactModelRouteDigest(route);
  const qualification = exactModelRouteQualificationSnapshot({ routeDigest, evidenceReference: "synthetic-fixture",
    evidenceDigest: `sha256:${"2".repeat(64)}`, workloadClasses: ["SOFTWARE_CHANGE"], riskClasses: ["GREEN"],
    promotedBy: "fixture-operator", promotedAt: 1, compatibility: { adapter: "codex", version: "v1",
      capabilityManifestDigest: harnessDigest, effectiveConfigSha256: CODEX_V1_HARNESS_MANIFEST.effectiveConfigSha256,
      runtimeArtifactDigest: runtimeDigest, executionBackend: "persistent-worker" } });
  const qualificationDigest = modelRouteQualificationDigest(qualification);
  const manifest = { version: "factory-execution-manifest/v1", causation: { workflowRunId: "run-1" },
    repository: { baseSha: BASE, worktree: "/fixture/worktree", dataClassification: "PUBLIC" },
    harness: { adapter: "codex", version: "v1", capabilityManifestSha256: harnessDigest,
      effectiveConfigSha256: CODEX_V1_HARNESS_MANIFEST.effectiveConfigSha256, executionBackend: "persistent-worker",
      modelCatalogId: "model-1", modelRouteDigest: routeDigest, modelRouteSnapshot: route, modelQualificationDigest: qualificationDigest },
    workflow: { steps: [{ kind: "EXECUTE", modelRoute: route.modelId, modelConfiguration: { provider: route.provider } }] },
    workOrderSpecification: { verificationContract: { schemaVersion: 2, enforcementMode: "ENFORCED" } } };
  const tables: Record<string, Row[]> = {
    workflowRuns: [{ _id: "attempt-1", runId: "run-1", tenantId: "tenant-1", projectId: "project-1",
      repositoryId: "repository-1", workOrderId: "work-order-1", workOrderRevisionNumber: 1, status: "PENDING",
      attemptPurpose: "IMPLEMENTATION", factoryPurpose: "SOFTWARE", isMutating: true, branch: "mc/candidate",
      steps: [], currentStepIndex: 0, hostBindingId: "host-binding-1", factoryDefinitionVersionId: "version-1",
      factoryConfigurationDigest: "config-1", executorAdapter: "codex", executorVersion: "v1", executorHostId: "worker-1",
      worktree: "/fixture/worktree", verificationContractDigest: `sha256:${"f".repeat(64)}`,
      executionManifest: manifest, executionManifestDigest: `sha256:${computeCanonicalHash(manifest)}` }],
    workOrders: [{ _id: "work-order-1", tenantId: "tenant-1", projectId: "project-1", repositoryId: "repository-1",
      currentRevisionNumber: 1, currentExecutionRunId: "attempt-1" }],
    workspaceRepositories: [{ _id: "repository-1", projectId: "project-1", repository: "qualification/repo",
      provider: "GITHUB", providerRepositoryId: "provider-repository-1", defaultBranch: "main", status: "READY", dataClassification: "PUBLIC" }],
    githubAppInstallations: [{ _id: "installation-row-1", repositoryId: "repository-1", projectId: "project-1",
      installationId: "installation-1", status: "CONNECTED" }],
    workspaceHostBindings: [{ _id: "host-binding-1", hostId: "worker-1", status: "READY", dirty: false,
      checkoutRoot: "/fixture", baseCommit: BASE, capacity: { maxConcurrentRuns: 1 },
      workerRuntime: { sessionId: "session-1", generation: 1, repositoryAccess: [] } }],
    modelCatalog: [{ _id: "model-1", routeSnapshot: route, routeDigest, qualificationSnapshot: qualification, qualificationDigest,
      enabled: true, qualificationStatus: "EVIDENCE_QUALIFIED", admissionStatus: "PRODUCTION_PILOT_ELIGIBLE" }],
    factoryDefinitionVersions: [{ _id: "version-1", factoryDefinitionId: "definition-1", configurationDigest: "config-1",
      executor: { adapter: "codex", version: "v1" }, harnessRuntimeArtifact: CODEX_V1_RUNTIME_ARTIFACT,
      modelCatalogId: "model-1", modelRouteSnapshot: route, modelRouteDigest: routeDigest, modelQualificationSnapshot: qualification,
      modelQualificationDigest: qualificationDigest, repositoryDataClassification: "PUBLIC" }],
    factoryDefinitions: [{ _id: "definition-1", status: "ACTIVE", activeVersionId: "version-1" }],
  };
  return tables;
}
