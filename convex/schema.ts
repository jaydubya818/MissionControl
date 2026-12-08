import { fixtureRegistration, fixtureBudget, trialState } from "./lib/enterpriseCompatibilityValidators";
import { enterpriseReservationValidator, enterpriseSettlementValidator } from "./lib/enterpriseAccountingValidators";
import { providerPriceValidator, providerReservationValidator, providerUsageValidator } from "./lib/providerLiabilityValidators";
import { capabilityPolicyTables } from './lib/capabilityPolicySchema';
/**
 * Convex Database Schema — V0
 *
 * Aligned with Bootstrap Kit (docs/openclaw-bootstrap/schema/SCHEMA.md)
 * Source of truth for Mission Control data model.
 */

import { defineSchema, defineTable, type SchemaDefinition } from "convex/server";
import { v } from "convex/values";
import { factoryWorkerVersionBindingValidator } from "./lib/factoryWorkerValidators";
import {
  acceptanceCriterionValidator,
  attemptPurposeValidator,
  automationDesignValidator,
  automationOutputSnapshotValidator,
  changeBudgetValidator,
  criterionCoverageValidator,
  dataBoundaryValidator,
  discoveredVerificationRiskValidator,
  evidenceCategoryValidator,
  factoryPurposeValidator,
  gitSubjectPublicationBindingValidator,
  negativeConstraintValidator,
  requiredVerificationRiskValidator,
  requirementValidator,
  traceContextValidator,
  verificationAttemptBindingValidator,
  verificationCheckResultValidator,
  persistedVerificationCheckStatusValidator,
  verificationContractValidator,
  verificationCoverageV2Validator,
  verificationIndependenceValidator,
  verificationIsolationAttestationValidator,
  verificationPlanValidator,
  verificationSubjectValidator,
  verificationVerdictValidator,
  workOrderKindValidator,
} from "./lib/workOrderSpecificationValidators";
import {
  factoryContextBudgetValidator,
  factoryContextItemValidator,
  factoryEntityTypeValidator,
  factoryKnowledgeDerivationValidator,
  factoryMemoryProvenanceValidator,
  factoryMemorySourceTypeValidator,
  factoryRelationValidator,
  factoryRetrievalStrategyValidator,
} from "./lib/factoryMemoryValidators";
import {
  missionSpecContentValidator,
  missionSpecFindingValidator,
  missionSpecLineageValidator,
  projectConstitutionContentValidator,
  requirementsCoverageProjectionValidator,
} from "./lib/missionSpecValidators";
import {
  decisionCandidateCategoryValidator,
  decisionCandidateStatusValidator,
  decisionCandidateTargetValidator,
  residualFindingValidator,
  reviewActionValidator,
  reviewCorrectionCategoryValidator,
} from "./lib/reviewIntelligenceValidators";
import { evalControlPlaneTables } from "./lib/evalControlPlaneSchema";
import { factoryReplayTables } from "./lib/factoryReplaySchema";
import {
  factoryIncidentContainmentActionValidator,
  factoryIncidentControlExecutionValidator,
  factoryIncidentEvidenceRefValidator,
  factoryIncidentPhaseValidator,
  factoryIncidentProposalKindValidator,
  factoryIncidentSeverityValidator,
} from "./lib/factoryIncident";
import { intakeSourceValidator } from "./lib/factoryIntake";
import {
  factoryIncidentControlReceiptTypeValidator,
  repositoryDispatchAdmissionValidator,
  repositoryDispatchOperationValidator,
} from "./lib/factoryIncidentControl";

// ============================================================================
// ENUMS (as union types)
// ============================================================================

const agentRole = v.union(
  v.literal("INTERN"),
  v.literal("SPECIALIST"),
  v.literal("LEAD"),
  v.literal("CEO")
);

const agentStatus = v.union(
  v.literal("ACTIVE"),
  v.literal("PAUSED"),
  v.literal("DRAINED"),
  v.literal("QUARANTINED"),
  v.literal("OFFLINE")
);

const taskStatus = v.union(
  v.literal("INBOX"),
  v.literal("READY"),
  v.literal("ASSIGNED"),
  v.literal("IN_PROGRESS"),
  v.literal("REVIEW"),
  v.literal("NEEDS_APPROVAL"),
  v.literal("BLOCKED"),
  v.literal("FAILED"),
  v.literal("DONE"),
  v.literal("CANCELED")
);

const taskType = v.union(
  v.literal("CONTENT"),
  v.literal("SOCIAL"),
  v.literal("EMAIL_MARKETING"),
  v.literal("CUSTOMER_RESEARCH"),
  v.literal("SEO_RESEARCH"),
  v.literal("ENGINEERING"),
  v.literal("DOCS"),
  v.literal("OPS")
);

const taskPriority = v.union(
  v.literal(1), // critical
  v.literal(2), // high
  v.literal(3), // normal
  v.literal(4)  // low
);

const actorType = v.union(
  v.literal("AGENT"),
  v.literal("HUMAN"),
  v.literal("SYSTEM")
);

const messageType = v.union(
  v.literal("COMMENT"),
  v.literal("WORK_PLAN"),
  v.literal("PROGRESS"),
  v.literal("ARTIFACT"),
  v.literal("REVIEW"),
  v.literal("APPROVAL_REQUEST"),
  v.literal("SYSTEM")
);

const riskLevel = v.union(
  v.literal("GREEN"),
  v.literal("YELLOW"),
  v.literal("RED")
);

const workOrderRiskLevel = v.union(
  v.literal("LOW"),
  v.literal("MEDIUM"),
  v.literal("HIGH"),
  v.literal("CRITICAL")
);

const workOrderState = v.union(
  v.literal("DRAFT"),
  v.literal("READY"),
  v.literal("DISPATCHED"),
  v.literal("IN_PROGRESS"),
  v.literal("BLOCKED"),
  v.literal("AWAITING_APPROVAL"),
  v.literal("AWAITING_VERIFICATION"),
  v.literal("REOPENED"),
  v.literal("DONE"),
  v.literal("CANCELED"),
  v.literal("SUPERSEDED")
);

const verificationStatus = v.union(
  v.literal("PENDING"),
  v.literal("PASS"),
  v.literal("FAIL"),
  v.literal("WAIVED"),
  v.literal("STALE")
);

const approvalDecisionStatus = v.union(
  v.literal("NOT_REQUIRED"),
  v.literal("PENDING"),
  v.literal("APPROVED"),
  v.literal("REJECTED"),
  v.literal("CONDITIONAL"),
  v.literal("REVISION_REQUESTED"),
  v.literal("EXPIRED"),
  v.literal("REVOKED")
);

const workOrderApprovalDecisionStatus = v.union(
  v.literal("PENDING"),
  v.literal("APPROVED"),
  v.literal("CONDITIONAL"),
  v.literal("REJECTED"),
  v.literal("REVISION_REQUESTED"),
  v.literal("EXPIRED"),
  v.literal("SUPERSEDED"),
  v.literal("REVOKED")
);

const workOrderRevisionStatus = v.union(
  v.literal("APPLIED"),
  v.literal("PENDING_APPROVAL"),
  v.literal("REJECTED"),
  v.literal("SUPERSEDED")
);

const revisionMateriality = v.union(
  v.literal("NO_ACTION"),
  v.literal("REVERIFICATION"),
  v.literal("REAPPROVAL"),
  v.literal("BOTH"),
  v.literal("FULL_REOPEN")
);

const riskReassessment = v.union(
  v.literal("UNCHANGED"),
  v.literal("INCREASED"),
  v.literal("DECREASED")
);

const workOrderApprovalDecisionAction = v.union(
  v.literal("APPROVE"),
  v.literal("APPROVE_WITH_CONDITIONS"),
  v.literal("REJECT"),
  v.literal("REQUEST_REVISION")
);

const verificationReceiptStatus = v.union(
  v.literal("PENDING"),
  v.literal("PASSED"),
  v.literal("FAILED"),
  v.literal("WAIVED"),
  v.literal("STALE")
);

const runEventType = v.union(
  v.literal("RUN_STARTED"),
  v.literal("EXECUTION_CLAIMED"),
  v.literal("EXECUTION_HEARTBEAT"),
  v.literal("STALE_RUN_RECOVERED"),
  v.literal("RUN_QUARANTINED"),
  v.literal("CANCELLATION_REQUESTED"),
  v.literal("POLICY_DEVIATION"),
  v.literal("PULL_REQUEST_CREATED"),
  v.literal("STEP_STARTED"),
  v.literal("STEP_COMPLETED"),
  v.literal("TOOL_CALLED"),
  v.literal("COMMAND_EXECUTED"),
  v.literal("FILE_CHANGED"),
  v.literal("ARTIFACT_CREATED"),
  v.literal("CHECKPOINT_CREATED"),
  v.literal("RETRY_STARTED"),
  v.literal("RETRY_COMPLETED"),
  v.literal("HUMAN_INTERVENTION_REQUESTED"),
  v.literal("SPEC_VALIDATED"),
  v.literal("RISK_CLASSIFIED"),
  v.literal("CHANGE_BUDGET_ASSIGNED"),
  v.literal("COMMAND_REQUESTED"),
  v.literal("COMMAND_APPROVED"),
  v.literal("COMMAND_DENIED"),
  v.literal("CHANGE_BUDGET_EXCEEDED"),
  v.literal("VERIFICATION_STARTED"),
  v.literal("VERIFICATION_ATTEMPT_DISPATCHED"),
  v.literal("VERIFICATION_PLAN_CREATED"),
  v.literal("VERIFICATION_SUBJECT_ATTESTED"),
  v.literal("VERIFICATION_CHECK_STARTED"),
  v.literal("VERIFICATION_CHECK_PASSED"),
  v.literal("VERIFICATION_CHECK_FAILED"),
  v.literal("VERIFICATION_REQUIREMENT_PASSED"),
  v.literal("VERIFICATION_REQUIREMENT_FAILED"),
  v.literal("VERIFICATION_COMPLETED"),
  v.literal("VERIFICATION_EXECUTION_FAILED"),
  v.literal("VERIFICATION_BLOCKED"),
  v.literal("VERIFICATION_REQUIRES_HUMAN_REVIEW"),
  v.literal("EVIDENCE_CREATED"),
  v.literal("INDEPENDENT_REVIEW_STARTED"),
  v.literal("VERIFICATION_RECEIPT_CREATED"),
  v.literal("CANDIDATE_READY"),
  v.literal("PUBLICATION_REQUESTED"),
  v.literal("PUBLICATION_RECONCILED"),
  v.literal("SANDBOX_REQUESTED"),
  v.literal("SANDBOX_ALLOCATED"),
  v.literal("SANDBOX_STARTED"),
  v.literal("SANDBOX_RESULT_RECEIVED"),
  v.literal("SANDBOX_CANCELLATION_REQUESTED"),
  v.literal("SANDBOX_CREDENTIAL_REVOKED"),
  v.literal("SANDBOX_TERMINATION_REQUESTED"),
  v.literal("SANDBOX_TERMINATED"),
  v.literal("SANDBOX_ORPHANED"),
  v.literal("ORPHAN_RECONCILED"),
  v.literal("SANDBOX_FAILED"),
  v.literal("RUN_PAUSED"),
  v.literal("RUN_RESUMED"),
  v.literal("RUN_CANCELED"),
  v.literal("RUN_FAILED"),
  v.literal("RUN_COMPLETED")
);

const runArtifactType = v.union(
  v.literal("CODE_DIFF"),
  v.literal("TEST_OUTPUT"),
  v.literal("BUILD_OUTPUT"),
  v.literal("LOG_BUNDLE"),
  v.literal("SCREENSHOT"),
  v.literal("GENERATED_DOCUMENT"),
  v.literal("VERIFICATION_EVIDENCE"),
  v.literal("PULL_REQUEST"),
  v.literal("CHECKPOINT"),
  v.literal("AUTOMATION_DESIGN"),
  v.literal("AUTOMATION_OUTPUT_SNAPSHOT"),
  v.literal("STRUCTURED_OUTPUT"),
  v.literal("OTHER")
);

const reviewType = v.union(
  v.literal("PRAISE"),
  v.literal("REFUTE"),
  v.literal("CHANGESET"),
  v.literal("APPROVE")
);

const reviewStatus = v.union(
  v.literal("PENDING"),
  v.literal("ACCEPTED"),
  v.literal("REJECTED"),
  v.literal("SUPERSEDED")
);

const agentVersionStatus = v.union(
  v.literal("DRAFT"),
  v.literal("TESTING"),
  v.literal("CANDIDATE"),
  v.literal("APPROVED"),
  v.literal("DEPRECATED"),
  v.literal("RETIRED")
);

const agentInstanceStatus = v.union(
  v.literal("PROVISIONING"),
  v.literal("ACTIVE"),
  v.literal("PAUSED"),
  v.literal("READONLY"),
  v.literal("DRAINING"),
  v.literal("QUARANTINED"),
  v.literal("RETIRED")
);

const deploymentStatus = v.union(
  v.literal("PENDING"),
  v.literal("ACTIVE"),
  v.literal("ROLLING_BACK"),
  v.literal("RETIRED")
);

const factoryReleaseState = v.union(
  v.literal("MERGED"),
  v.literal("DEPLOYED"),
  v.literal("VERIFIED"),
  v.literal("ROLLED_BACK")
);

const factoryProductionReleaseState = v.union(
  v.literal("ELIGIBLE"),
  v.literal("DEPLOYED"),
  v.literal("VERIFIED"),
  v.literal("PROMOTED"),
  v.literal("ROLLED_BACK")
);

const factoryReleaseEvidenceKind = v.union(
  v.literal("MERGE"),
  v.literal("DEPLOYMENT_APPROVAL"),
  v.literal("DEPLOYMENT"),
  v.literal("PROVENANCE"),
  v.literal("SMOKE_TEST"),
  v.literal("HEALTH_CHECK"),
  v.literal("ROLLBACK"),
  v.literal("PRODUCTION_APPROVAL"),
  v.literal("PRODUCTION_DEPLOYMENT"),
  v.literal("PRODUCTION_PROVENANCE"),
  v.literal("PRODUCTION_SMOKE_TEST"),
  v.literal("PRODUCTION_HEALTH_CHECK"),
  v.literal("PRODUCTION_PROMOTION"),
  v.literal("PRODUCTION_ROLLBACK")
);

const contextPackageType = v.union(
  v.literal("SKILL"),
  v.literal("RULES"),
  v.literal("DOCUMENTATION"),
  v.literal("SOUL"),
  v.literal("WORKFLOW"),
  v.literal("TOOL_GUIDE"),
  v.literal("PROMPT_TEMPLATE"),
  v.literal("POLICY"),
  v.literal("ARCHITECTURE_GUIDE"),
  v.literal("EVALUATION_GUIDE")
);

const contextPackageStatus = v.union(
  v.literal("DRAFT"),
  v.literal("ACTIVE"),
  v.literal("DEPRECATED")
);

const contextVersionStatus = v.union(
  v.literal("DRAFT"),
  v.literal("PUBLISHED"),
  v.literal("DEPRECATED")
);

const contextSecurityStatus = v.union(
  v.literal("UNSCANNED"),
  v.literal("PASSED"),
  v.literal("FAILED"),
  v.literal("QUARANTINED")
);

const contextEvalRunStatus = v.union(
  v.literal("PENDING"),
  v.literal("RUNNING"),
  v.literal("COMPLETED"),
  v.literal("FAILED"),
  v.literal("CANCELED")
);

export const missionPlanningRunsTable = defineTable({
  tenantId: v.optional(v.id("tenants")),
  projectId: v.id("projects"),
  missionId: v.id("missions"),
  repositoryId: v.id("workspaceRepositories"),
  idempotencyKey: v.string(),
  status: v.union(
    v.literal("QUEUED"),
    v.literal("RESEARCHING"),
    v.literal("GENERATING"),
    v.literal("VALIDATING"),
    v.literal("SUCCEEDED"),
    v.literal("FAILED"),
    v.literal("CANCELED"),
  ),
  attemptCount: v.number(),
  maxAttempts: v.number(),
  nextAttemptAt: v.optional(v.number()),
  lease: v.optional(v.object({
    leaseId: v.string(),
    ownerId: v.string(),
    workerId: v.string(),
    workerSessionId: v.string(),
    claimedAt: v.number(),
    heartbeatAt: v.number(),
    expiresAt: v.number(),
  })),
  planningRepositorySha: v.string(),
  hostBindingId: v.id("workspaceHostBindings"),
  hostId: v.string(),
  factoryDefinitionId: v.id("factoryDefinitions"),
  factoryDefinitionVersionId: v.id("factoryDefinitionVersions"),
  factoryConfigurationDigest: v.string(),
  executionProfileId: v.optional(v.id("factoryExecutionProfiles")),
  executionProfileKey: v.optional(v.string()),
  executionProfileVersion: v.optional(v.number()),
  executionProfileDigest: v.optional(v.string()),
  executionProfileSnapshot: v.optional(v.any()),
  executionProfileQualificationDigest: v.optional(v.string()),
  executionProfileQualificationSnapshot: v.optional(v.any()),
  workflowId: v.id("workflows"),
  workflowVersion: v.number(),
  plannerIdentity: v.optional(v.any()),
  factoryAdmissionAgentVersionId: v.optional(v.id("agentVersions")),
  factoryAdmissionAgentSnapshot: v.optional(v.any()),
  // Legacy fields remain readable for runs created before truthful built-in
  // planner provenance was introduced.
  plannerAgentVersionId: v.optional(v.id("agentVersions")),
  plannerAgentSnapshot: v.optional(v.any()),
  executor: v.object({
    adapter: v.string(),
    version: v.string(),
    capabilityManifestSha256: v.string(),
    effectiveConfigSha256: v.string(),
    runtimeArtifact: v.optional(v.any()),
    runtimeArtifactSha256: v.optional(v.string()),
    requireFactoryVersionRuntimeArtifactBinding: v.optional(v.boolean()),
  }),
  executionBackend: v.optional(v.union(v.literal("persistent-worker"), v.literal("remote-sandbox"))),
  modelRoutingDecisionId: v.id("modelRoutingDecisions"),
  modelCatalogId: v.id("modelCatalog"),
  modelProvider: v.string(),
  modelId: v.string(),
  modelRouteDigest: v.string(),
  modelRouteSnapshot: v.optional(v.any()),
  modelQualificationDigest: v.optional(v.string()),
  modelQualificationSnapshot: v.optional(v.any()),
  inputSnapshot: v.any(),
  inputDigest: v.string(),
  researchPacket: v.optional(v.any()),
  researchPacketDigest: v.optional(v.string()),
  harnessExecutions: v.optional(v.array(v.any())),
  candidatePlan: v.optional(v.any()),
  candidateDigest: v.optional(v.string()),
  provenance: v.optional(v.any()),
  outputDigest: v.optional(v.string()),
  validationErrors: v.optional(v.array(v.string())),
  failure: v.optional(v.object({
    code: v.string(),
    message: v.string(),
    retryable: v.boolean(),
    failedAt: v.number(),
  })),
  adoptedPlanId: v.optional(v.id("missionPlans")),
  requestedBy: v.string(),
  requestedActorSource: v.union(v.literal("AUTHENTICATED"), v.literal("DEVELOPMENT_FALLBACK")),
  createdAt: v.number(),
  startedAt: v.optional(v.number()),
  completedAt: v.optional(v.number()),
  updatedAt: v.number(),
})
  .index("by_mission", ["missionId"])
  .index("by_mission_created", ["missionId", "createdAt"])
  .index("by_mission_status", ["missionId", "status"])
  .index("by_repository_status", ["repositoryId", "status"])
  .index("by_idempotency", ["idempotencyKey"]);

export const missionPlanningRunEventsTable = defineTable({
  tenantId: v.optional(v.id("tenants")),
  projectId: v.id("projects"),
  missionId: v.id("missions"),
  planningRunId: v.id("missionPlanningRuns"),
  eventType: v.string(),
  status: v.union(
    v.literal("QUEUED"),
    v.literal("RESEARCHING"),
    v.literal("GENERATING"),
    v.literal("VALIDATING"),
    v.literal("SUCCEEDED"),
    v.literal("FAILED"),
    v.literal("CANCELED"),
  ),
  actorType,
  actorId: v.optional(v.string()),
  summary: v.string(),
  timestamp: v.number(),
  metadata: v.optional(v.any()),
})
  .index("by_run", ["planningRunId"])
  .index("by_run_timestamp", ["planningRunId", "timestamp"])
  .index("by_mission_timestamp", ["missionId", "timestamp"]);

const inferenceRouteValidator = v.object({
  provider: v.string(),
  providerRoute: v.string(),
  modelId: v.string(),
  routeDigest: v.string(),
  adapter: v.string(),
  adapterVersion: v.string(),
  endpoint: v.string(),
});

const inferenceCompletenessValidator = v.union(
  v.literal("COMPLETE"),
  v.literal("PARTIAL"),
  v.literal("UNKNOWN"),
);

const factoryOutcomeStageValidator = v.union(
  v.literal("VERIFICATION_PASSED"),
  v.literal("HUMAN_ACCEPTED"),
  v.literal("MERGED"),
  v.literal("DEPLOYED"),
  v.literal("PRODUCTION_VERIFIED"),
  v.literal("INCIDENT"),
  v.literal("ROLLED_BACK"),
  v.literal("REJECTED"),
  v.literal("ABANDONED"),
);

// ============================================================================
// SCHEMA
// ============================================================================

export const schemaTablesPartOne = {
  // -------------------------------------------------------------------------
  // AUTONOMOUS VENTURE FACTORY: EXECUTION INTENT SHADOW INTAKE
  // -------------------------------------------------------------------------
  executionIntents: defineTable({
    intentId: v.string(),
    organizationId: v.string(),
    serviceSubject: v.string(),
    idempotencyKey: v.string(),
    requestDigest: v.string(),
    requestJson: v.string(),
    mode: v.literal("SHADOW"),
    status: v.literal("INTAKE_ACCEPTED"),
    missionControlCorrelationId: v.string(),
    latestSequence: v.literal(1),
    executionObjectsCreated: v.literal(false),
    softwareAcceptance: v.literal(false),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_intent", ["organizationId", "intentId"])
    .index("by_idempotency", ["organizationId", "idempotencyKey"])
    .index("by_organization_created", ["organizationId", "createdAt"]),

  executionIntentEvents: defineTable({
    intentId: v.string(),
    organizationId: v.string(),
    sequence: v.literal(1),
    eventId: v.string(),
    eventDigest: v.string(),
    eventJson: v.string(),
    createdAt: v.number(),
  })
    .index("by_intent_sequence", ["organizationId", "intentId", "sequence"])
    .index("by_event", ["eventId"]),

  executionIntentTransportReceipts: defineTable({
    organizationId: v.string(),
    serviceSubject: v.string(),
    nonce: v.string(),
    keyId: v.string(),
    transportTimestamp: v.number(),
    expiresAt: v.number(),
    requestDigest: v.string(),
    idempotencyKey: v.string(),
    intentId: v.string(),
    outcome: v.union(
      v.literal("CREATED"),
      v.literal("DUPLICATE"),
      v.literal("CONFLICT"),
    ),
    receivedAt: v.number(),
  })
    .index("by_service_nonce", ["serviceSubject", "nonce"])
    .index("by_expires_at", ["expiresAt"])
    .index("by_intent", ["organizationId", "intentId", "receivedAt"]),

  // -------------------------------------------------------------------------
  // ARM: TENANTS (Multi-Tenancy Foundation)
  // -------------------------------------------------------------------------
  tenants: defineTable({
    name: v.string(),
    slug: v.string(),
    description: v.optional(v.string()),
    missionStatement: v.optional(v.string()),
    
    // Status
    active: v.boolean(),
    
    // Metadata
    metadata: v.optional(v.any()),
    createdAt: v.optional(v.number()),
    updatedAt: v.optional(v.number()),
    updatedBy: v.optional(v.id("operators")),
  })
    .index("by_slug", ["slug"])
    .index("by_active", ["active"]),

  // -------------------------------------------------------------------------
  // ARM: ENVIRONMENTS (Release Channels)
  // -------------------------------------------------------------------------
  environments: defineTable({
    tenantId: v.id("tenants"),
    name: v.string(),
    type: v.union(
      v.literal("dev"),
      v.literal("staging"),
      v.literal("prod")
    ),
    description: v.optional(v.string()),
    
    // Metadata
    metadata: v.optional(v.any()),
  })
    .index("by_tenant", ["tenantId"])
    .index("by_type", ["type"])
    .index("by_tenant_type", ["tenantId", "type"]),

  // -------------------------------------------------------------------------
  // ARM: OPERATORS (Human Identity)
  // -------------------------------------------------------------------------
  operators: defineTable({
    tenantId: v.id("tenants"),
    
    // Identity
    email: v.string(),
    name: v.string(),
    authId: v.optional(v.string()), // External auth provider ID
    
    // Status
    active: v.boolean(),
    
    // GDPR fields
    lastLoginAt: v.optional(v.number()),
    createdAt: v.number(),
    
    // Metadata
    metadata: v.optional(v.any()),
  })
    .index("by_tenant", ["tenantId"])
    .index("by_email", ["email"])
    .index("by_auth_id", ["authId"])
    .index("by_tenant_auth_id", ["tenantId", "authId"])
    .index("by_tenant_email", ["tenantId", "email"]),

  // -------------------------------------------------------------------------
  // ARM: ROLES (RBAC Role Definitions)
  // -------------------------------------------------------------------------
  roles: defineTable({
    tenantId: v.id("tenants"),
    name: v.string(),
    description: v.optional(v.string()),
    
    // Permissions array (references permissions table)
    permissions: v.array(v.string()),
    
    // Metadata
    metadata: v.optional(v.any()),
  })
    .index("by_tenant", ["tenantId"])
    .index("by_name", ["name"])
    .index("by_tenant_name", ["tenantId", "name"]),

  // -------------------------------------------------------------------------
  // ARM: PERMISSIONS (Permission Registry)
  // -------------------------------------------------------------------------
  permissions: defineTable({
    resource: v.string(), // e.g., "tasks", "agents", "approvals"
    action: v.string(),   // e.g., "create", "read", "update", "delete"
    description: v.optional(v.string()),
    
    // Metadata
    metadata: v.optional(v.any()),
  })
    .index("by_resource", ["resource"])
    .index("by_resource_action", ["resource", "action"]),

  // -------------------------------------------------------------------------
  // ARM: ROLE ASSIGNMENTS (Operator-to-Role Mappings)
  // -------------------------------------------------------------------------
  roleAssignments: defineTable({
    operatorId: v.id("operators"),
    roleId: v.id("roles"),
    
    // Scope (optional: tenant-wide if not specified)
    scope: v.optional(v.object({
      type: v.union(
        v.literal("tenant"),
        v.literal("project"),
        v.literal("team"),
        v.literal("repository"),
        v.literal("environment")
      ),
      id: v.string(),
    })),
    
    // Metadata
    assignedBy: v.optional(v.id("operators")),
    assignedAt: v.number(),
    metadata: v.optional(v.any()),
  })
    .index("by_operator", ["operatorId"])
    .index("by_role", ["roleId"])
    .index("by_operator_role", ["operatorId", "roleId"]),

  // -------------------------------------------------------------------------
  // ARM: AGENT TEMPLATES (Registry)
  // -------------------------------------------------------------------------
  agentTemplates: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    name: v.string(),
    slug: v.string(),
    description: v.optional(v.string()),
    active: v.boolean(),
    createdBy: v.optional(v.id("operators")),
    createdAt: v.number(),
    updatedAt: v.number(),
    metadata: v.optional(v.any()),
  })
    .index("by_tenant", ["tenantId"])
    .index("by_project", ["projectId"])
    .index("by_slug", ["slug"])
    .index("by_tenant_slug", ["tenantId", "slug"]),

  // -------------------------------------------------------------------------
  // ARM: AGENT VERSIONS (Registry)
  // -------------------------------------------------------------------------
  agentVersions: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    templateId: v.id("agentTemplates"),
    version: v.number(),
    genomeHash: v.string(),
    genome: v.object({
      modelConfig: v.object({
        provider: v.string(),
        modelId: v.string(),
        temperature: v.optional(v.number()),
        maxTokens: v.optional(v.number()),
      }),
      promptBundleHash: v.string(),
      toolManifestHash: v.string(),
      provenance: v.object({
        createdBy: v.string(),
        source: v.string(),
        createdAt: v.number(),
      }),
    }),
    status: agentVersionStatus,
    notes: v.optional(v.string()),
    createdBy: v.optional(v.id("operators")),
    approvedBy: v.optional(v.id("operators")),
    createdAt: v.number(),
    updatedAt: v.number(),
    metadata: v.optional(v.any()),
  })
    .index("by_tenant", ["tenantId"])
    .index("by_project", ["projectId"])
    .index("by_template", ["templateId"])
    .index("by_template_status", ["templateId", "status"])
    .index("by_genome_hash", ["genomeHash"])
    .index("by_status", ["status"]),

  // -------------------------------------------------------------------------
  // ARM: AGENT INSTANCES (Registry)
  // -------------------------------------------------------------------------
  agentInstances: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    templateId: v.id("agentTemplates"),
    versionId: v.id("agentVersions"),
    environmentId: v.optional(v.id("environments")),
    name: v.string(),
    status: agentInstanceStatus,
    legacyAgentId: v.optional(v.id("agents")),
    assignedOperatorId: v.optional(v.id("operators")),
    activatedAt: v.optional(v.number()),
    retiredAt: v.optional(v.number()),
    metadata: v.optional(v.any()),
  })
    .index("by_tenant", ["tenantId"])
    .index("by_project", ["projectId"])
    .index("by_template", ["templateId"])
    .index("by_version", ["versionId"])
    .index("by_environment", ["environmentId"])
    .index("by_status", ["status"])
    .index("by_legacy_agent", ["legacyAgentId"]),

  // -------------------------------------------------------------------------
  // ARM: POLICY ENVELOPES (Governance)
  // -------------------------------------------------------------------------
  policyEnvelopes: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    templateId: v.optional(v.id("agentTemplates")),
    versionId: v.optional(v.id("agentVersions")),
    name: v.string(),
    active: v.boolean(),
    priority: v.number(),
    rules: v.any(),
    createdBy: v.optional(v.id("operators")),
    createdAt: v.number(),
    updatedAt: v.number(),
    metadata: v.optional(v.any()),
  })
    .index("by_tenant", ["tenantId"])
    .index("by_project", ["projectId"])
    .index("by_template", ["templateId"])
    .index("by_version", ["versionId"])
    .index("by_active", ["active"]),

  // -------------------------------------------------------------------------
  // ARM: APPROVAL RECORDS (Governance)
  // -------------------------------------------------------------------------
  approvalRecords: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    instanceId: v.optional(v.id("agentInstances")),
    versionId: v.optional(v.id("agentVersions")),
    legacyApprovalId: v.optional(v.id("approvals")),
    actionType: v.string(),
    riskLevel: riskLevel,
    rollbackPlan: v.optional(v.string()),
    justification: v.string(),
    escalationLevel: v.optional(v.number()),
    status: v.union(
      v.literal("PENDING"),
      v.literal("APPROVED"),
      v.literal("DENIED"),
      v.literal("EXPIRED"),
      v.literal("CANCELED")
    ),
    requestedBy: v.optional(v.id("operators")),
    requestedAt: v.number(),
    decidedBy: v.optional(v.id("operators")),
    decidedAt: v.optional(v.number()),
    decisionReason: v.optional(v.string()),
    metadata: v.optional(v.any()),
  })
    .index("by_tenant", ["tenantId"])
    .index("by_project", ["projectId"])
    .index("by_status", ["status"])
    .index("by_instance", ["instanceId"])
    .index("by_legacy_approval", ["legacyApprovalId"]),

  // -------------------------------------------------------------------------
  // ARM: CHANGE RECORDS (Governance + Audit)
  // -------------------------------------------------------------------------
  changeRecords: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    templateId: v.optional(v.id("agentTemplates")),
    versionId: v.optional(v.id("agentVersions")),
    instanceId: v.optional(v.id("agentInstances")),
    operatorId: v.optional(v.id("operators")),
    legacyAgentId: v.optional(v.id("agents")),
    type: v.union(
      v.literal("TEMPLATE_CREATED"),
      v.literal("VERSION_CREATED"),
      v.literal("VERSION_TRANSITIONED"),
      v.literal("INSTANCE_CREATED"),
      v.literal("INSTANCE_TRANSITIONED"),
      v.literal("IDENTITY_UPDATED"),
      v.literal("POLICY_ATTACHED"),
      v.literal("TASK_TRANSITIONED"),
      v.literal("APPROVAL_REQUESTED"),
      v.literal("APPROVAL_DECIDED"),
      v.literal("DEPLOYMENT_CREATED"),
      v.literal("DEPLOYMENT_ACTIVATED"),
      v.literal("DEPLOYMENT_ROLLED_BACK"),
      v.literal("EMERGENCY_PAUSE"),
      v.literal("POLICY_DENIED"),
      v.literal("QC_RUN_CREATED"),
      v.literal("QC_FINDINGS_RECORDED")
    ),
    summary: v.string(),
    payload: v.optional(v.any()),
    relatedTable: v.optional(v.string()),
    relatedId: v.optional(v.string()),
    timestamp: v.number(),
    metadata: v.optional(v.any()),
  })
    .index("by_tenant", ["tenantId"])
    .index("by_project", ["projectId"])
    .index("by_type", ["type"])
    .index("by_timestamp", ["timestamp"])
    .index("by_instance", ["instanceId"]),

  // -------------------------------------------------------------------------
  // ARM: DEPLOYMENTS (Governance)
  // -------------------------------------------------------------------------
  deployments: defineTable({
    tenantId: v.optional(v.id("tenants")),
    templateId: v.id("agentTemplates"),
    environmentId: v.id("environments"),
    targetVersionId: v.id("agentVersions"),
    previousVersionId: v.optional(v.id("agentVersions")),
    rolloutPolicy: v.optional(v.any()),
    status: deploymentStatus,
    createdBy: v.optional(v.id("operators")),
    approvedBy: v.optional(v.id("operators")),
    activatedAt: v.optional(v.number()),
    createdAt: v.number(),
    metadata: v.optional(v.any()),
  })
    .index("by_tenant", ["tenantId"])
    .index("by_template", ["templateId"])
    .index("by_environment", ["environmentId"])
    .index("by_status", ["status"])
    .index("by_target_version", ["targetVersionId"]),

  // -------------------------------------------------------------------------
  // ARM: OP EVENTS (Operational Telemetry)
  // -------------------------------------------------------------------------
  opEvents: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    type: v.union(
      v.literal("RUN_STARTED"),
      v.literal("RUN_STEP"),
      v.literal("RUN_COMPLETED"),
      v.literal("RUN_FAILED"),
      v.literal("TOOL_CALL_STARTED"),
      v.literal("TOOL_CALL_COMPLETED"),
      v.literal("TOOL_CALL_BLOCKED"),
      v.literal("WORKFLOW_STEP_STARTED"),
      v.literal("WORKFLOW_STEP_COMPLETED"),
      v.literal("WORKFLOW_STEP_FAILED"),
      v.literal("HEARTBEAT"),
      v.literal("COST_TICK"),
      v.literal("MESSAGE_SENT"),
      v.literal("DECISION_MADE"),
      v.literal("QC_RUN_STARTED"),
      v.literal("QC_RUN_COMPLETED"),
      v.literal("QC_RUN_FAILED")
    ),
    timestamp: v.number(),
    instanceId: v.optional(v.id("agentInstances")),
    versionId: v.optional(v.id("agentVersions")),
    taskId: v.optional(v.id("tasks")),
    runId: v.optional(v.id("runs")),
    toolCallId: v.optional(v.id("toolCalls")),
    workflowRunId: v.optional(v.id("workflowRuns")),
    qcRunId: v.optional(v.id("qcRuns")),
    changeRecordId: v.optional(v.id("changeRecords")),
    payload: v.optional(v.any()),
  })
    .index("by_tenant", ["tenantId"])
    .index("by_project", ["projectId"])
    .index("by_type", ["type"])
    .index("by_timestamp", ["timestamp"])
    .index("by_instance", ["instanceId"])
    .index("by_run", ["runId"])
    .index("by_qc_run", ["qcRunId"]),

  // -------------------------------------------------------------------------
  // PROJECTS (Multi-Project Workspaces)
  // -------------------------------------------------------------------------
  projects: defineTable({
    enterpriseAccountingMode: v.optional(v.literal("ISOLATED_DETERMINISTIC")),
    // ARM: Tenant scope (optional for migration; will be required after backfill)
    tenantId: v.optional(v.id("tenants")),
    
    name: v.string(),
    slug: v.string(),
    description: v.optional(v.string()),
    purpose: v.optional(v.string()),
    owner: v.optional(v.string()),
    ownerMemberId: v.optional(v.id("orgMembers")),
    defaultPolicy: v.optional(v.string()),
    status: v.optional(
      v.union(v.literal("ACTIVE"), v.literal("PAUSED"), v.literal("ARCHIVED"))
    ),
    
    // GitHub integration
    githubRepo: v.optional(v.string()), // e.g., "owner/repo"
    githubBranch: v.optional(v.string()),
    githubWebhookSecret: v.optional(v.string()),
    repositoryStatus: v.optional(
      v.union(
        v.literal("UNCONFIGURED"),
        v.literal("CONFIGURED"),
        v.literal("READY"),
        v.literal("DEGRADED"),
        v.literal("ERROR")
      )
    ),
    repositoryValidatedAt: v.optional(v.number()),
    repositoryValidationError: v.optional(v.string()),
    
    // Agent swarm configuration
    swarmConfig: v.optional(v.object({
      maxAgents: v.number(),
      defaultModel: v.optional(v.string()),
      autoScale: v.boolean(),
    })),
    
    // Per-project policy defaults (optional, merged with global policy)
    policyDefaults: v.optional(v.object({
      budgetDefaults: v.optional(v.any()),
      riskThresholds: v.optional(v.any()),
    })),
    // Planning lineage only. Runtime policy remains in governancePolicies,
    // policyEnvelopes, Quality Contracts, and Verification Plans.
    currentConstitutionRevisionId: v.optional(v.id("projectConstitutionRevisions")),
    
    // Human-readable task identifier config
    taskPrefix: v.optional(v.string()),   // e.g., "MC", "OPS" — derived from slug if not set
    nextTaskNumber: v.optional(v.number()), // Auto-incrementing counter for task identifiers
    
    // Metadata
    metadata: v.optional(v.any()),
    createdAt: v.optional(v.number()),
    updatedAt: v.optional(v.number()),
    createdBy: v.optional(v.id("operators")),
    updatedBy: v.optional(v.id("operators")),
  })
    .index("by_tenant", ["tenantId"])
    .index("by_slug", ["slug"])
    .index("by_github_repo", ["githubRepo"])
    .index("by_tenant_slug", ["tenantId", "slug"]),

  // Portable repository connections for a workspace. The legacy repository
  // fields on projects remain the compatibility projection for the default
  // connection while consumers migrate to this one-to-many model.
  workspaceRepositories: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    provider: v.union(v.literal("GITHUB"), v.literal("LOCAL")),
    repositoryMode: v.optional(v.union(v.literal("GITHUB"), v.literal("LOCAL_SYNTHETIC_QUALIFICATION"))),
    localAdmissionDigest: v.optional(v.string()),
    localAdmission: v.optional(v.object({
      schema: v.literal("local-synthetic-repository-admission/v1"),
      mode: v.literal("LOCAL_SYNTHETIC_QUALIFICATION"), program: v.literal("unpublished-handoff-fixture/v1"),
      tenantId: v.string(), projectId: v.string(), engagementId: v.string(), operatorId: v.string(),
      environmentId: v.string(), hostId: v.string(), fixtureId: v.string(), root: v.string(),
      baselineCommit: v.string(), baselineTree: v.string(), fixtureContentDigest: v.string(), expiresAt: v.number(),
      publicationAuthority: v.literal("NONE"), productionAuthority: v.literal("NONE"),
    })),
    repository: v.string(),
    displayName: v.string(),
    providerRepositoryId: v.optional(v.string()),
    defaultBranch: v.string(),
    isDefault: v.boolean(),
    status: v.union(
      v.literal("CONFIGURED"),
      v.literal("READY"),
      v.literal("DEGRADED"),
      v.literal("ERROR")
    ),
    validatedAt: v.optional(v.number()),
    validationError: v.optional(v.string()),
    webhookStatus: v.union(
      v.literal("MISSING"),
      v.literal("CONFIGURED"),
      v.literal("READY"),
      v.literal("ERROR")
    ),
    // Missing legacy values fail closed as UNCLASSIFIED. Every non-public
    // repository requires provider-enforced egress for remote execution.
    dataClassification: v.optional(v.union(
      v.literal("PUBLIC"),
      v.literal("INTERNAL"),
      v.literal("CONFIDENTIAL"),
      v.literal("RESTRICTED")
    )),
    policyOverrides: v.optional(v.any()),
    migrationVersion: v.optional(v.number()),
    fixtureKey: v.optional(v.string()),
    createdBy: v.optional(v.id("operators")),
    updatedBy: v.optional(v.id("operators")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_repository", ["projectId", "repository"])
    .index("by_project_default", ["projectId", "isDefault"])
    .index("by_tenant", ["tenantId"]),

  // GitHub App identity and its last verified capability envelope. Short-lived
  // installation tokens are minted by the orchestration boundary and are never
  // persisted in Convex.
  githubAppInstallations: defineTable({
    issueIntakeEnabled: v.optional(v.boolean()),
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    repositoryId: v.id("workspaceRepositories"),
    installationId: v.string(),
    appId: v.string(),
    accountLogin: v.string(),
    accountType: v.optional(v.string()),
    repositorySelection: v.union(v.literal("ALL"), v.literal("SELECTED")),
    permissions: v.array(v.object({
      name: v.string(),
      access: v.union(
        v.literal("none"),
        v.literal("read"),
        v.literal("write"),
        v.literal("admin")
      ),
    })),
    subscribedEvents: v.array(v.string()),
    status: v.union(
      v.literal("CONNECTED"),
      v.literal("DEGRADED"),
      v.literal("REVOKED")
    ),
    installedAt: v.number(),
    verifiedAt: v.optional(v.number()),
    lastTokenIssuedAt: v.optional(v.number()),
    lastError: v.optional(v.string()),
    updatedAt: v.number(),
  })
    .index("by_repository", ["repositoryId"])
    .index("by_installation", ["installationId"])
    .index("by_project", ["projectId"]),

  githubAppSetupSessions: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    repositoryId: v.id("workspaceRepositories"),
    actorId: v.string(),
    stateHash: v.string(),
    status: v.union(
      v.literal("PENDING"),
      v.literal("COMPLETED"),
      v.literal("FAILED"),
      v.literal("EXPIRED")
    ),
    createdAt: v.number(),
    expiresAt: v.number(),
    completedAt: v.optional(v.number()),
    installationId: v.optional(v.string()),
    error: v.optional(v.string()),
  })
    .index("by_state_hash", ["stateHash"])
    .index("by_repository", ["repositoryId"]),

  // Inbound GitHub webhook ledger. Payload bodies and credentials are
  // deliberately excluded; exact provider identifiers are enough for replay,
  // investigation, and idempotency.
  githubWebhookDeliveries: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    repositoryId: v.optional(v.id("workspaceRepositories")),
    deliveryId: v.string(),
    event: v.string(),
    action: v.optional(v.string()),
    repository: v.optional(v.string()),
    providerRepositoryId: v.optional(v.string()),
    installationId: v.optional(v.string()),
    signatureStatus: v.union(
      v.literal("VALID"),
      v.literal("INVALID"),
      v.literal("MISSING")
    ),
    status: v.union(
      v.literal("RECEIVED"),
      v.literal("PROCESSED"),
      v.literal("IGNORED"),
      v.literal("FAILED")
    ),
    replayState: v.union(v.literal("ORIGINAL"), v.literal("DUPLICATE"), v.literal("RETRY")),
    payloadDigest: v.optional(v.string()),
    processingLeaseExpiresAt: v.optional(v.number()),
    failureHistory: v.optional(v.array(v.object({ attempt: v.number(), reason: v.string(), at: v.number() }))),
    attemptCount: v.number(),
    receivedAt: v.number(),
    lastAttemptAt: v.number(),
    completedAt: v.optional(v.number()),
    result: v.optional(v.string()),
    error: v.optional(v.string()),
  })
    .index("by_delivery", ["deliveryId"])
    .index("by_repository", ["repositoryId"])
    .index("by_installation", ["installationId"])
    .index("by_received", ["receivedAt"]),

  factoryIntakePolicies: defineTable({
    tenantId: v.id("tenants"),
    projectId: v.id("projects"),
    repositoryId: v.id("workspaceRepositories"),
    version: v.number(),
    enabled: v.boolean(),
    githubEnabled: v.boolean(),
    githubInstallationId: v.optional(v.string()),
    githubRequiredLabel: v.string(),
    githubActorIds: v.array(v.string()),
    productErrorsEnabled: v.boolean(),
    productConnectionKey: v.optional(v.string()),
    productSecretEnv: v.optional(v.string()),
    productActorIds: v.array(v.string()),
    application: v.optional(v.string()),
    environmentId: v.optional(v.id("environments")),
    ownerMemberId: v.id("orgMembers"),
    owningTeamId: v.id("scrumTeams"),
    codeScopeIds: v.array(v.id("repositoryCodeScopes")),
    budgetUsd: v.number(),
    maxCorrectiveIterations: v.number(),
    maxMissionsPerHour: v.number(),
    authorizedBy: v.id("operators"),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_repository", ["repositoryId"])
    .index("by_product_connection", ["productConnectionKey"])
    .index("by_project", ["projectId"]),

  factoryIntakeDeliveries: defineTable({
    tenantId: v.id("tenants"),
    projectId: v.id("projects"),
    repositoryId: v.id("workspaceRepositories"),
    policyId: v.id("factoryIntakePolicies"),
    receivedPolicyVersion: v.number(),
    processedPolicyVersion: v.optional(v.number()),
    deliveryKey: v.string(),
    payloadDigest: v.string(),
    source: intakeSourceValidator,
    sourceKey: v.string(),
    githubDeliveryId: v.optional(v.id("githubWebhookDeliveries")),
    status: v.union(v.literal("RECEIVED"), v.literal("PROCESSED"), v.literal("IGNORED"), v.literal("FAILED")),
    outcome: v.optional(v.union(v.literal("CREATED"), v.literal("CORRELATED"), v.literal("RECURRENCE"), v.literal("REGRESSION"), v.literal("IGNORED"))),
    reason: v.optional(v.string()),
    attempts: v.number(),
    failures: v.array(v.object({ attempt: v.number(), code: v.string(), at: v.number() })),
    receivedAt: v.number(),
    processedAt: v.optional(v.number()),
    lastScheduledAt: v.optional(v.number()),
    missionId: v.optional(v.id("missions")),
    incidentId: v.optional(v.id("factoryIncidents")),
    previousDeliveryId: v.optional(v.id("factoryIntakeDeliveries")),
    restoredReleaseId: v.optional(v.id("factoryReleases")),
    restorationReceiptId: v.optional(v.id("verificationReceipts")),
    restorationObservedAt: v.optional(v.number()),
    restorationRecordedBy: v.optional(v.id("operators")),
  })
    .index("by_policy_delivery", ["policyId", "deliveryKey"])
    .index("by_policy_source", ["policyId", "sourceKey", "receivedAt"])
    .index("by_policy_received", ["policyId", "receivedAt"])
    .index("by_policy_outcome_processed", ["policyId", "outcome", "processedAt"])
    .index("by_project_received", ["projectId", "receivedAt"])
    .index("by_status", ["status", "receivedAt"]),

  factoryProviderPrices: defineTable({
    projectId: v.id("projects"), snapshot: providerPriceValidator, digest: v.string(),
    registrationKey: v.string(), createdBy: v.string(), createdAt: v.number(),
  }).index("by_project_key", ["projectId", "registrationKey"]).index("by_project_digest", ["projectId", "digest"]),
  factoryProviderReservations: defineTable({
    projectId: v.id("projects"), workOrderId: v.id("workOrders"), executionProfileId: v.id("factoryExecutionProfiles"), priceId: v.id("factoryProviderPrices"),
    snapshot: providerReservationValidator, creationDigest: v.string(), idempotencyKey: v.string(), createdBy: v.string(), createdAt: v.number(), updatedAt: v.number(),
  }).index("by_project_key", ["projectId", "idempotencyKey"]).index("by_work_order", ["workOrderId"]),
  factoryProviderUsageEvents: defineTable({
    projectId: v.id("projects"), reservationId: v.id("factoryProviderReservations"), usage: providerUsageValidator, digest: v.string(),
    corrected: v.boolean(), evidenceReference: v.optional(v.string()), actorId: v.string(), createdAt: v.number(), incident: v.boolean(),
  }).index("by_reservation", ["reservationId"]).index("by_reservation_digest", ["reservationId", "digest"]) .index("by_provider_usage", ["usage.provider", "usage.usageId"])
    .index("by_provider_request", [
      "usage.provider",
      "usage.providerRequestId",
    ]) ,

  factoryDelegationTrials: defineTable({
    tenantId: v.id("tenants"), projectId: v.id("projects"), missionId: v.id("missions"),
    factoryDefinitionId: v.id("factoryDefinitions"), delegationId: v.string(),
    partnerRequestId: v.string(), partnerWorkId: v.string(),
    binding: v.any(), bindingDigest: v.string(), registrationDigest: v.string(),
    resultInputDigest: v.optional(v.string()), qualityGateDecisionId: v.optional(v.id("qualityGateDecisions")),
    state: trialState, observationRevision: v.number(), observationDigest: v.optional(v.string()),
    partnerWorkOrderId: v.optional(v.string()), partnerRunId: v.optional(v.string()),
    cancelRequested: v.boolean(), closed: v.boolean(), createdAt: v.number(), updatedAt: v.number(),
  }).index("by_project_delegation", ["projectId", "delegationId"])
    .index("by_factory", ["factoryDefinitionId"])
    .index("by_project_request", ["projectId", "partnerRequestId"])
    .index("by_project_work", ["projectId", "partnerWorkId"]),

  factoryDefinitions: defineTable({
    enterpriseRegistration: v.optional(fixtureRegistration),
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    repositoryId: v.id("workspaceRepositories"),
    purpose: v.optional(factoryPurposeValidator),
    name: v.string(),
    status: v.union(v.literal("DRAFT"), v.literal("ACTIVE"), v.literal("ARCHIVED")),
    activeVersionId: v.optional(v.id("factoryDefinitionVersions")),
    qualificationActivation: v.optional(v.object({
      schema: v.literal("factory-qualification-activation/v1"), target: v.literal("QUALIFICATION"),
      environmentId: v.id("environments"), environmentDigest: v.string(),
      factoryDefinitionVersionId: v.id("factoryDefinitionVersions"), configurationDigest: v.string(),
      executionProfileDigest: v.string(), actorId: v.string(), assessmentId: v.id("factoryReadinessAssessments"),
      evidenceReference: v.string(), activatedAt: v.number(), expiresAt: v.number(),
    })),
    latestVersion: v.number(),
    createdBy: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_repository", ["repositoryId"])
    .index("by_repository_purpose_status", ["repositoryId", "purpose", "status"])
    .index("by_project_status", ["projectId", "status"]),

  factorySandboxProfiles: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    profileKey: v.string(),
    version: v.number(),
    profileDigest: v.string(),
    provider: v.union(v.literal("EXE_DEV"), v.literal("FAKE"), v.literal("DOCKER"), v.literal("LOCAL_CONTAINER")),
    providerProfile: v.string(),
    providerProfileVersion: v.string(),
    machineImage: v.string(),
    cpu: v.number(),
    memoryMb: v.number(),
    diskGb: v.number(),
    supervisorVersion: v.string(),
    executorTransport: v.union(v.literal("SSH"), v.literal("DOCKER_STDIN"), v.literal("STDIO")),
    maxRuntimeMs: v.number(),
    resultPollIntervalMs: v.number(),
    resultRetentionMs: v.number(),
    networkEgress: v.union(v.literal("UNRESTRICTED"), v.literal("RESTRICTED_ALLOWLIST"), v.literal("DENY_ALL")),
    egressAllowlist: v.array(v.string()),
    publicIngress: v.literal(false),
    exposedPorts: v.array(v.number()),
    inferenceCredentialMode: v.union(v.literal("ATTEMPT_SCOPED_OPENROUTER"), v.literal("NONE")),
    repositoryAccessMode: v.union(v.literal("CONTROL_PLANE_SNAPSHOT"), v.literal("NONE")),
    spendLimitUsd: v.number(),
    spendEnforcement: v.union(v.literal("PROVIDER_KEY_LIMIT"), v.literal("OBSERVATION_ONLY"), v.literal("NO_PROVIDER_EXECUTION")),
    previewMode: v.union(v.literal("DISABLED"), v.literal("PRIVATE_PROXY")),
    previewPort: v.optional(v.number()),
    readinessState: v.union(v.literal("READY"), v.literal("DEGRADED"), v.literal("BLOCKED")),
    readinessReason: v.string(),
    readinessCheckedAt: v.number(),
    readinessExpiresAt: v.number(),
    egressEnforcementProven: v.boolean(),
    providerEgressEnforcementProven: v.optional(v.boolean()),
    guestEgressEnforcementProven: v.optional(v.boolean()),
    immutableSnapshot: v.any(),
    admissionState: v.optional(v.union(
      v.literal("QUALIFICATION_ONLY"),
      v.literal("PRODUCTION_PILOT_ELIGIBLE"), v.literal("OFFLINE_ELIGIBLE")
    )),
    admissionSnapshot: v.optional(v.any()),
    admissionDigest: v.optional(v.string()),
    promotedBy: v.optional(v.string()),
    promotedAt: v.optional(v.number()),
    status: v.union(v.literal("ACTIVE"), v.literal("ARCHIVED")),
    createdBy: v.string(),
    createdAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_status", ["projectId", "status"])
    .index("by_profile_version", ["projectId", "profileKey", "version"])
    .index("by_digest", ["profileDigest"]),

  // Immutable, subordinate execution compositions. These rows have no active
  // pointer and cannot be routed or dispatched independently of a Factory
  // Definition Version.
  factoryExecutionProfiles: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    profileKey: v.string(),
    version: v.number(),
    profileDigest: v.string(),
    immutableSnapshot: v.any(),
    executor: v.object({ adapter: v.string(), version: v.string() }),
    harnessCapabilityManifest: v.any(),
    harnessCapabilityManifestDigest: v.string(),
    harnessEffectiveConfigSha256: v.string(),
    harnessRuntimeArtifact: v.any(),
    harnessRuntimeArtifactDigest: v.string(),
    executionBackend: v.union(v.literal("persistent-worker"), v.literal("remote-sandbox"), v.literal("isolated-container")),
    sandboxProfileId: v.optional(v.id("factorySandboxProfiles")),
    sandboxProfileDigest: v.optional(v.string()),
    modelCatalogId: v.optional(v.id("modelCatalog")),
    modelRouteDigest: v.optional(v.string()),
    modelQualificationDigest: v.optional(v.string()),
    isolationModes: v.array(v.union(v.literal("READ_ONLY"), v.literal("WORKSPACE_WRITE"))),
    requiredHarnessCapabilities: v.array(v.object({
      capability: v.string(),
      minimumSupport: v.union(v.literal("PARTIAL"), v.literal("SUPPORTED")),
    })),
    requiredSandboxCapabilities: v.array(v.string()),
    toolGrantId: v.optional(v.id("mcpToolGrants")),
    toolGrantDigest: v.optional(v.string()),
    registrationIdempotencyKey: v.string(),
    enabled: v.boolean(),
    qualificationStatus: v.union(v.literal("UNQUALIFIED"), v.literal("EVIDENCE_QUALIFIED")),
    admissionStatus: v.union(
      v.literal("DISABLED"),
      v.literal("OFFLINE_ELIGIBLE"),
      v.literal("PRODUCTION_PILOT_ELIGIBLE"),
      v.literal("REVOKED"),
    ),
    qualificationSnapshot: v.optional(v.any()),
    qualificationDigest: v.optional(v.string()),
    qualificationExpiresAt: v.optional(v.number()),
    qualificationIdempotencyKey: v.optional(v.string()),
    promotedBy: v.optional(v.string()),
    promotedAt: v.optional(v.number()),
    revokedBy: v.optional(v.string()),
    revokedAt: v.optional(v.number()),
    revocationReason: v.optional(v.string()),
    createdBy: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_admission", ["projectId", "admissionStatus"])
    .index("by_profile_version", ["projectId", "profileKey", "version"])
    .index("by_digest", ["profileDigest"])
    .index("by_registration_idempotency", ["projectId", "registrationIdempotencyKey"])
    .index("by_qualification_idempotency", ["projectId", "qualificationIdempotencyKey"]),

  // Phase 3 exact Tool Versions. Registration is descriptive and disabled;
  // qualification is the only path to admission.
  mcpToolVersions: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    serverKey: v.string(),
    serverVersion: v.string(),
    toolVersionDigest: v.string(),
    immutableSnapshot: v.any(),
    registrationIdempotencyKey: v.string(),
    enabled: v.boolean(),
    qualificationStatus: v.union(v.literal("UNQUALIFIED"), v.literal("EVIDENCE_QUALIFIED")),
    qualificationEvidence: v.optional(v.any()),
    qualificationDigest: v.optional(v.string()),
    qualificationExpiresAt: v.optional(v.number()),
    qualifiedBy: v.optional(v.string()),
    qualifiedAt: v.optional(v.number()),
    revokedAt: v.optional(v.number()),
    createdBy: v.string(),
    createdAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_digest", ["toolVersionDigest"])
    .index("by_registration", ["projectId", "registrationIdempotencyKey"]),

  // Workspace-scoped, immutable, expiring authority for exactly one operation.
  mcpToolGrants: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    grantKey: v.string(),
    version: v.number(),
    grantDigest: v.string(),
    immutableSnapshot: v.any(),
    toolVersionId: v.id("mcpToolVersions"),
    toolVersionDigest: v.string(),
    state: v.union(v.literal("ACTIVE"), v.literal("REVOKED")),
    issuedAt: v.number(),
    expiresAt: v.number(),
    registrationIdempotencyKey: v.string(),
    revokedBy: v.optional(v.string()),
    revokedAt: v.optional(v.number()),
    revocationReason: v.optional(v.string()),
    createdBy: v.string(),
    createdAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_state", ["projectId", "state"])
    .index("by_grant_version", ["projectId", "grantKey", "version"])
    .index("by_digest", ["grantDigest"])
    .index("by_registration", ["projectId", "registrationIdempotencyKey"]),

  // Immutable authorization/completion pairs. Payloads and credentials are
  // excluded; run events/artifacts remain the evidence warehouse.
  mcpToolCallReceipts: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    workOrderId: v.id("workOrders"),
    workflowRunId: v.id("workflowRuns"),
    attemptLeaseId: v.string(),
    workerId: v.string(),
    workerSessionId: v.string(),
    workerGeneration: v.number(),
    executionProfileId: v.id("factoryExecutionProfiles"),
    executionProfileDigest: v.string(),
    toolGrantId: v.id("mcpToolGrants"),
    toolGrantDigest: v.string(),
    toolVersionId: v.id("mcpToolVersions"),
    toolVersionDigest: v.string(),
    callId: v.string(),
    phase: v.union(v.literal("AUTHORIZATION"), v.literal("COMPLETION")),
    sequence: v.number(),
    operation: v.string(),
    status: v.union(v.literal("ALLOWED"), v.literal("DENIED"), v.literal("SUCCEEDED"), v.literal("FAILED"), v.literal("CANCELED"), v.literal("TIMED_OUT")),
    reason: v.string(),
    requestDigest: v.string(),
    requestBytes: v.number(),
    retryCount: v.number(),
    costStatus: v.literal("UNKNOWN"),
    outputDigest: v.optional(v.string()),
    outputBytes: v.optional(v.number()),
    poisoningDetected: v.optional(v.boolean()),
    redactionApplied: v.optional(v.boolean()),
    serverImplementationDigest: v.string(),
    expectedServerVersion: v.optional(v.string()),
    observedServerVersion: v.optional(v.string()),
    expectedInputSchemaDigest: v.optional(v.string()),
    observedInputSchemaDigest: v.optional(v.string()),
    receiptDigest: v.string(),
    occurredAt: v.number(),
    durationMs: v.optional(v.number()),
    lateOrStale: v.optional(v.boolean()),
    evidenceEventId: v.optional(v.id("runEvents")),
    evidenceArtifactId: v.optional(v.id("runArtifacts")),
  })
    .index("by_attempt", ["workflowRunId"])
    .index("by_attempt_grant_phase", ["workflowRunId", "toolGrantId", "phase"])
    .index("by_call_phase", ["callId", "phase"])
    .index("by_project", ["projectId"])
    .index("by_digest", ["receiptDigest"]),

  factoryDefinitionVersions: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    factoryDefinitionId: v.id("factoryDefinitions"),
    version: v.number(),
    configurationDigest: v.string(),
    qualificationEnvironmentDigest: v.optional(v.string()),
    repositoryMode: v.optional(v.literal("LOCAL_SYNTHETIC_QUALIFICATION")),
    repositoryAdmissionDigest: v.optional(v.string()),
    repositoryId: v.id("workspaceRepositories"),
    repositoryDataClassification: v.optional(v.union(
      v.literal("PUBLIC"),
      v.literal("INTERNAL"),
      v.literal("CONFIDENTIAL"),
      v.literal("RESTRICTED")
    )),
    purpose: v.optional(factoryPurposeValidator),
    workflowId: v.id("workflows"),
    executor: v.object({ adapter: v.string(), version: v.string() }),
    harnessCapabilityManifest: v.optional(v.any()),
    harnessCapabilityManifestDigest: v.optional(v.string()),
    harnessEffectiveConfigSha256: v.optional(v.string()),
    harnessRuntimeArtifact: v.optional(v.any()),
    harnessRuntimeArtifactDigest: v.optional(v.string()),
    executionProfileId: v.optional(v.id("factoryExecutionProfiles")),
    executionProfileKey: v.optional(v.string()),
    executionProfileVersion: v.optional(v.number()),
    executionProfileDigest: v.optional(v.string()),
    executionProfileSnapshot: v.optional(v.any()),
    executionProfileQualificationDigest: v.optional(v.string()),
    executionProfileQualificationSnapshot: v.optional(v.any()),
    modelCatalogId: v.optional(v.id("modelCatalog")),
    modelRouteDigest: v.optional(v.string()),
    modelRouteSnapshot: v.optional(v.any()),
    modelQualificationDigest: v.optional(v.string()),
    modelQualificationSnapshot: v.optional(v.any()),
    // Storage is not admission: validFactoryExecutionBinding continues to deny
    // this backend until canonical dispatch and completion are integrated.
    inferenceConstraint: v.optional(v.object({ schema: v.literal("factory-inference-constraint/v1"), mode: v.literal("DENIED") })),
    deterministicOperation: v.optional(v.union(
      v.object({
        reference: v.literal("render-markdown/v1"),
        digest: v.string(),
        input: v.object({ title: v.string(), paragraphs: v.array(v.string()), outputPath: v.string() }),
      }),
      v.object({
        reference: v.literal("verify-document-bytes/v1"),
        digest: v.string(),
        input: v.object({ path: v.string(), expectedContentSha256: v.string() }),
      }),
    )),
    executionBackend: v.optional(v.union(v.literal("persistent-worker"), v.literal("remote-sandbox"), v.literal("isolated-container"))),
    sandboxProfileId: v.optional(v.id("factorySandboxProfiles")),
    sandboxProfileDigest: v.optional(v.string()),
    sandboxProfileSnapshot: v.optional(v.any()),
    codeScopeIds: v.optional(v.array(v.id("repositoryCodeScopes"))),
    agentBindings: v.optional(v.array(v.object({
      workflowAgentId: v.string(),
      agentVersionId: v.id("agentVersions"),
    }))),
    policyEnvelopeId: v.optional(v.id("policyEnvelopes")),
    environmentId: v.optional(v.id("environments")),
    budget: v.object({ maxCostUsd: v.number(), maxRuntimeMinutes: v.number(), maxAttempts: v.number() }),
    verifierIds: v.array(v.id("contextVerifiers")),
    riskBoundary: v.union(v.literal("GREEN"), v.literal("YELLOW"), v.literal("RED")),
    recovery: v.object({ pause: v.boolean(), cancel: v.boolean(), retry: v.boolean(), resume: v.boolean() }),
    createdBy: v.string(),
    createdAt: v.number(),
  })
    .index("by_factory", ["factoryDefinitionId"])
    .index("by_factory_version", ["factoryDefinitionId", "version"])
    .index("by_digest", ["configurationDigest"]),

  factoryReadinessAssessments: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    factoryDefinitionId: v.id("factoryDefinitions"),
    factoryDefinitionVersionId: v.id("factoryDefinitionVersions"),
    configurationDigest: v.string(),
    status: v.union(v.literal("PASS"), v.literal("BLOCKED")),
    checks: v.array(v.object({
      id: v.string(),
      label: v.string(),
      status: v.union(
        v.literal("VERIFIED"),
        v.literal("MISSING"),
        v.literal("STALE"),
        v.literal("WAIVED"),
        v.literal("NOT_APPLICABLE")
      ),
      evidence: v.optional(v.any()),
      checkedAt: v.number(),
      expiresAt: v.optional(v.number()),
      remediation: v.optional(v.string()),
      rootBlocker: v.optional(v.string()),
    })),
    assessedBy: v.string(),
    assessedAt: v.number(),
    expiresAt: v.number(),
  })
    .index("by_version", ["factoryDefinitionVersionId"])
    .index("by_factory", ["factoryDefinitionId"])
    .index("by_assessed", ["assessedAt"]),

  sandboxAllocations: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    workOrderId: v.id("workOrders"),
    workflowRunId: v.id("workflowRuns"),
    factoryDefinitionVersionId: v.id("factoryDefinitionVersions"),
    attemptId: v.string(),
    attemptLeaseId: v.string(),
    manifestDigest: v.string(),
    profileId: v.id("factorySandboxProfiles"),
    profileDigest: v.string(),
    profileSnapshot: v.any(),
    sourceSha: v.string(),
    provider: v.union(v.literal("EXE_DEV"), v.literal("FAKE" ),
      v.literal("DOCKER" )),
    providerResourceId: v.optional(v.string()),
    resourceName: v.string(),
    state: v.union(
      v.literal("REQUESTED"), v.literal("ALLOCATING"), v.literal("READY"),
      v.literal("RUNNING"), v.literal("RESULT_READY"), v.literal("CANCELING"),
      v.literal("TERMINATING"), v.literal("TERMINATED"), v.literal("FAILED"),
      v.literal("ORPHANED")
    ),
    requestedAt: v.number(),
    createdAt: v.optional(v.number()),
    readyAt: v.optional(v.number()),
    startedAt: v.optional(v.number()),
    lastHeartbeatAt: v.optional(v.number()),
    resultDigest: v.optional(v.string()),
    resultStatus: v.optional(v.string()),
    providerCostUsd: v.optional(v.number()),
    inferenceCostUsd: v.optional(v.number()),
    privatePreviewUrl: v.optional(v.string()),
    terminationRequestedAt: v.optional(v.number()),
    terminatedAt: v.optional(v.number()),
    resourceAbsentAt: v.optional(v.number()),
    teardownReceipt: v.optional(v.any()),
    failureReason: v.optional(v.string()),
    failureClass: v.optional(v.union(
      v.literal("RETRYABLE_INFRA"),
      v.literal("RETRYABLE_EXECUTION"),
      v.literal("NON_RETRYABLE_RESULT"),
      v.literal("UNKNOWN"),
    )),
    failureCode: v.optional(v.string()),
    retryable: v.optional(v.boolean()),
    providerMetadata: v.optional(v.any()),
    updatedAt: v.number(),
  })
    .index("by_run", ["workflowRunId"])
    .index("by_attempt", ["attemptId"])
    .index("by_resource", ["provider", "resourceName"])
    .index("by_project_state", ["projectId", "state"])
    .index("by_state", ["state"])
    .index("by_attempt_lease", ["attemptLeaseId"]),

  sandboxCredentialGrants: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    workflowRunId: v.id("workflowRuns"),
    sandboxAllocationId: v.id("sandboxAllocations"),
    attemptId: v.string(),
    attemptLeaseId: v.string(),
    grantKey: v.string(),
    provider: v.union(v.literal("OPENROUTER"), v.literal("FAKE")),
    externalCredentialId: v.string(),
    environmentVariable: v.literal("OPENAI_API_KEY"),
    secretFingerprint: v.string(),
    maxCostUsd: v.number(),
    issuedAt: v.number(),
    expiresAt: v.number(),
    state: v.union(v.literal("ISSUED"), v.literal("REVOCATION_PENDING"), v.literal("REVOKED"), v.literal("EXPIRED")),
    revocationRequestedAt: v.optional(v.number()),
    revokedAt: v.optional(v.number()),
    observedCostUsd: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_run", ["workflowRunId"])
    .index("by_allocation", ["sandboxAllocationId"])
    .index("by_grant_key", ["grantKey"])
    .index("by_state", ["state"]),

  // Replay-resistant service command ledger. Credentials and command payloads
  // are deliberately excluded; the digest and scoped identity are sufficient
  // for audit, idempotency, and incident investigation.
  serviceCommandReceipts: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    missionId: v.optional(v.id("missions")),
    workOrderId: v.optional(v.id("workOrders")),
    workflowRunId: v.optional(v.id("workflowRuns")),
    serviceId: v.string(),
    capability: v.string(),
    commandId: v.string(),
    claimedProjectId: v.string(),
    claimedRepositoryId: v.string(),
    payloadDigest: v.string(),
    signatureStatus: v.union(
      v.literal("VALID"),
      v.literal("INVALID"),
      v.literal("MISSING")
    ),
    status: v.union(
      v.literal("RECEIVED"),
      v.literal("SUCCEEDED"),
      v.literal("FAILED"),
      v.literal("DENIED")
    ),
    issuedAt: v.number(),
    expiresAt: v.number(),
    receivedAt: v.number(),
    completedAt: v.optional(v.number()),
    attemptCount: v.number(),
    replayDetectedAt: v.optional(v.number()),
    reason: v.optional(v.string()),
    resultReference: v.optional(v.string()),
  })
    .index("by_command", ["commandId"])
    .index("by_service_received", ["serviceId", "receivedAt"])
    .index("by_claimed_project", ["claimedProjectId", "receivedAt"]),

  // Governed paths/components inside a repository. This is the execution and
  // review boundary for monorepos; it deliberately does not store local paths.
  repositoryCodeScopes: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    repositoryId: v.id("workspaceRepositories"),
    name: v.string(),
    slug: v.string(),
    description: v.optional(v.string()),
    includePaths: v.array(v.string()),
    excludePaths: v.array(v.string()),
    owningTeam: v.optional(v.string()),
    owningTeamId: v.optional(v.id("scrumTeams")),
    overlapPriority: v.optional(v.number()),
    requiredReviewers: v.array(v.string()),
    allowedEnvironments: v.array(
      v.union(v.literal("LOCAL"), v.literal("CLOUD"))
    ),
    verificationPolicy: v.optional(v.string()),
    approvalPolicy: v.optional(v.string()),
    approvalPolicyDescription: v.optional(v.string()),
    migrationVersion: v.optional(v.number()),
    fixtureKey: v.optional(v.string()),
    createdBy: v.optional(v.id("operators")),
    updatedBy: v.optional(v.id("operators")),
    active: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_repository", ["repositoryId"])
    .index("by_repository_slug", ["repositoryId", "slug"]),

  // Executor-local checkout reports for a project repository. A checkout path
  // belongs to one host and is never treated as a portable project property.
  workspaceHostBindings: defineTable({
    localQualificationObservation: v.optional(v.object({
      schema: v.literal("local-qualification-root-observation/v1"), admissionDigest: v.string(), root: v.string(),
      baselineCommit: v.string(), baselineTree: v.string(), fixtureContentDigest: v.string(),
      noRemotes: v.literal(true), ownerUid: v.number(), observedAt: v.number(),
    })),
    projectId: v.id("projects"),
    hostId: v.string(),
    repositoryId: v.optional(v.id("workspaceRepositories")),
    repository: v.string(),
    checkoutRoot: v.string(),
    observedBranch: v.optional(v.string()),
    observedCommit: v.optional(v.string()),
    baseBranch: v.optional(v.string()),
    baseCommit: v.optional(v.string()),
    dirty: v.boolean(),
    runtime: v.optional(v.string()),
    approvedModelIds: v.optional(v.array(v.string())),
    networkPolicyStatus: v.optional(v.union(v.literal("READY"), v.literal("BLOCKED"), v.literal("UNKNOWN"))),
    secretPolicyStatus: v.optional(v.union(v.literal("READY"), v.literal("BLOCKED"), v.literal("UNKNOWN"))),
    capacity: v.optional(v.object({
      maxConcurrentRuns: v.number(),
      currentRuns: v.number(),
    })),
    workerRuntime: v.optional(v.object({
      sessionId: v.string(),
      generation: v.number(),
      hostRuntimeType: v.string(),
      executionBackends: v.array(v.string()),
      supportedExecutors: v.array(v.object({
        adapter: v.string(),
        version: v.string(),
        capabilityManifestSha256: v.optional(v.string()),
        effectiveConfigSha256: v.optional(v.string()),
        runtimeArtifact: v.optional(v.any()),
        runtimeArtifactSha256: v.optional(v.string()),
        capabilityManifest: v.optional(v.any()),
        supportsCancel: v.boolean(),
        supportsResume: v.boolean(),
        isolationModes: v.array(v.union(v.literal("READ_ONLY"), v.literal("WORKSPACE_WRITE"))),
      })),
      sandboxCapabilities: v.array(v.string()),
      repositoryAccess: v.array(v.object({
        repositoryId: v.id("workspaceRepositories"),
        access: v.union(v.literal("READ"), v.literal("READ_WRITE")),
      })),
      factoryVersionBindings: v.optional(v.array(factoryWorkerVersionBindingValidator)),
      readiness: v.union(
        v.literal("STARTING"),
        v.literal("READY"),
        v.literal("DRAINING"),
        v.literal("BLOCKED")
      ),
      draining: v.boolean(),
      lastHeartbeatAt: v.number(),
    })),
    attestedAt: v.optional(v.number()),
    status: v.union(
      v.literal("READY"),
      v.literal("MISSING"),
      v.literal("STALE"),
      v.literal("DIRTY"),
      v.literal("ERROR")
    ),
    error: v.optional(v.string()),
    checkedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_host", ["projectId", "hostId"])
    .index("by_host", ["hostId"]),

  // -------------------------------------------------------------------------
  // MODEL ROUTING CONTROL PLANE
  // -------------------------------------------------------------------------
  modelCatalog: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    provider: v.string(),
    modelId: v.string(),
    displayName: v.string(),
    tier: v.union(
      v.literal("FAST"),
      v.literal("BALANCED"),
      v.literal("POWERFUL")
    ),
    capabilities: v.array(v.string()),
    supportsTools: v.boolean(),
    riskApproved: v.boolean(),
    contextWindow: v.number(),
    availability: v.union(
      v.literal("HEALTHY"),
      v.literal("DEGRADED"),
      v.literal("RATE_LIMITED"),
      v.literal("UNAVAILABLE")
    ),
    estimatedCostPerRunUsd: v.optional(v.number()),
    deprecated: v.boolean(),
    // Additive exact-route lifecycle. Historical catalog aliases intentionally
    // omit these fields and cannot satisfy new production admission.
    providerRoute: v.optional(v.string()),
    routeSnapshot: v.optional(v.any()),
    routeDigest: v.optional(v.string()),
    capabilityManifestDigest: v.optional(v.string()),
    effectiveConfigSha256: v.optional(v.string()),
    runtimeIdentity: v.optional(v.any()),
    enabled: v.optional(v.boolean()),
    qualificationStatus: v.optional(v.union(
      v.literal("UNQUALIFIED"),
      v.literal("EVIDENCE_QUALIFIED")
    )),
    admissionStatus: v.optional(v.union(
      v.literal("DISABLED"),
      v.literal("PRODUCTION_PILOT_ELIGIBLE")
    )),
    qualificationSnapshot: v.optional(v.any()),
    qualificationDigest: v.optional(v.string()),
    costPolicySnapshot: v.optional(v.any()),
    costPolicyDigest: v.optional(v.string()),
    registeredBy: v.optional(v.string()),
    registeredAt: v.optional(v.number()),
    promotedBy: v.optional(v.string()),
    promotedAt: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_model_id", ["modelId"])
    .index("by_project", ["projectId"])
    .index("by_project_model", ["projectId", "modelId"])
    .index("by_provider", ["provider"])
    .index("by_availability", ["availability"]),

  modelRoutingPolicies: defineTable({
    projectId: v.id("projects"),
    name: v.string(),
    status: v.union(
      v.literal("ACTIVE"),
      v.literal("DRAFT"),
      v.literal("ARCHIVED")
    ),
    defaultModelId: v.optional(v.string()),
    safeFallbackModelId: v.optional(v.string()),
    rules: v.array(v.object({
      id: v.string(),
      order: v.number(),
      taskType: v.optional(v.string()),
      operatingLane: v.optional(v.union(
        v.literal("PLAN"),
        v.literal("EXECUTE"),
        v.literal("REVIEW"),
        v.literal("LOCAL"),
        v.literal("LONG_RUNNING")
      )),
      riskLevel: v.optional(workOrderRiskLevel),
      complexity: v.optional(v.union(
        v.literal("SMALL"),
        v.literal("STANDARD"),
        v.literal("LARGE")
      )),
      requiredCapabilities: v.optional(v.array(v.string())),
      modelId: v.string(),
    })),
    lanePools: v.optional(v.array(v.object({
      lane: v.union(
        v.literal("PLAN"),
        v.literal("EXECUTE"),
        v.literal("REVIEW"),
        v.literal("LOCAL"),
        v.literal("LONG_RUNNING")
      ),
      modelIds: v.array(v.string()),
      canaryModelIds: v.optional(v.array(v.string())),
      dailyBudgetUsd: v.optional(v.number()),
      monthlyBudgetUsd: v.optional(v.number()),
      minProviderCount: v.optional(v.number()),
      canaryPercent: v.optional(v.number()),
    }))),
    fallbackChain: v.array(v.string()),
    budgetLimitUsd: v.optional(v.number()),
    latencyTargetMs: v.optional(v.number()),
    executionRouting: v.optional(v.object({
      mode: v.union(v.literal("ADVISORY"), v.literal("GUARDED_AUTO")),
      evidenceWindowDays: v.number(),
      minimumVerifiedAttempts: v.number(),
      minimumEvidenceCoverage: v.number(),
      minimumScoreMargin: v.number(),
      minimumContextWindow: v.optional(v.number()),
      guardedAutoPromotedAt: v.optional(v.number()),
      guardedAutoPromotedBy: v.optional(v.string()),
      guardedAutoPromotionReason: v.optional(v.string()),
      guardedAutoEvidenceDecisionIds: v.optional(v.array(v.id("modelRoutingDecisions"))),
    })),
    canaryPercent: v.number(),
    killSwitch: v.boolean(),
    version: v.number(),
    createdBy: v.optional(v.string()),
    updatedBy: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_status", ["projectId", "status"]),

  agentModelOverrides: defineTable({
    projectId: v.id("projects"),
    agentId: v.id("agents"),
    modelId: v.string(),
    reason: v.string(),
    expiresAt: v.optional(v.number()),
    createdBy: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_agent", ["agentId"])
    .index("by_project_agent", ["projectId", "agentId"]),

  modelRoutingDecisions: defineTable({
    projectId: v.id("projects"),
    policyId: v.optional(v.id("modelRoutingPolicies")),
    policyVersion: v.number(),
    workOrderId: v.optional(v.id("workOrders")),
    taskId: v.optional(v.id("tasks")),
    workflowRunId: v.optional(v.id("workflowRuns")),
    agentId: v.optional(v.id("agents")),
    taskType: v.optional(v.string()),
    operatingLane: v.optional(v.union(
      v.literal("PLAN"),
      v.literal("EXECUTE"),
      v.literal("REVIEW"),
      v.literal("LOCAL"),
      v.literal("LONG_RUNNING")
    )),
    riskLevel: workOrderRiskLevel,
    complexity: v.optional(v.union(
      v.literal("SMALL"),
      v.literal("STANDARD"),
      v.literal("LARGE")
    )),
    requestedTier: v.optional(v.union(
      v.literal("FAST"),
      v.literal("BALANCED"),
      v.literal("POWERFUL")
    )),
    requiredCapabilities: v.array(v.string()),
    selectedProvider: v.optional(v.string()),
    selectedModelId: v.optional(v.string()),
    source: v.union(
      v.literal("RUN_OVERRIDE"),
      v.literal("LANE_POOL"),
      v.literal("WORKFLOW_TIER"),
      v.literal("AGENT_OVERRIDE"),
      v.literal("POLICY_RULE"),
      v.literal("WORKSPACE_DEFAULT"),
      v.literal("SYSTEM_DEFAULT")
    ),
    ruleId: v.optional(v.string()),
    explanation: v.string(),
    alternativesConsidered: v.array(v.object({
      modelId: v.string(),
      eligible: v.boolean(),
      reason: v.string(),
    })),
    mode: v.union(
      v.literal("SHADOW"),
      v.literal("ENFORCED"),
      v.literal("KILLED"),
      v.literal("EXHAUSTED")
    ),
    algorithmVersion: v.optional(v.string()),
    decisionDigest: v.optional(v.string()),
    executionRoutingSnapshot: v.optional(v.any()),
    createdAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_created", ["projectId", "createdAt"])
    .index("by_work_order", ["workOrderId"])
    .index("by_workflow_run", ["workflowRunId"]),

  // -------------------------------------------------------------------------
  // SOFTWARE FACTORY: WORK ORDERS
  // -------------------------------------------------------------------------
  enterprisePermitRequests: defineTable({
    connectionId:v.id("enterpriseAppConnections"),projectId:v.id("projects"),tenantId:v.id("tenants"),ownerId:v.id("operators"),
    missionId:v.id("missions"),workOrderId:v.id("workOrders"),proposalId:v.id("enterpriseMissionProposals"),intentKey:v.string(),
    requestDigest:v.string(),request:v.any(),createdAt:v.number(),
  }).index("by_connection_intent",["connectionId","intentKey"]),
  // Hosted Sofie confirmations: single-use claim (APPLIED rows only) + audit receipts (REFUSED rows consume nothing) per (confirmation, step, Work). Written only by convex/lib/sofieConfirmationBridge.ts.
  sofieConfirmationReceipts: defineTable({
    installationId:v.string(), nonce:v.string(), confirmationDigest:v.string(),
    step:v.union(v.literal("PLAN"),v.literal("PERMIT")), workId:v.string(),
    status:v.union(v.literal("CLAIMED"),v.literal("APPLIED"),v.literal("REFUSED")),
    subject:v.string(), keyId:v.string(), signature:v.string(), connectionId:v.string(),
    // The complete signed bytes and the signer public key: every receipt can be re-verified independently of later configuration.
    signedBinding:v.string(), signerPublicKey:v.string(),
    ownerId:v.optional(v.id("operators")), result:v.optional(v.any()), reason:v.optional(v.string()),
    createdAt:v.number(), updatedAt:v.number(),
  }).index("by_installation_nonce",["installationId","nonce"]).index("by_digest_step_work",["confirmationDigest","step","workId"]),
  enterpriseExecutionPermits: defineTable({
    connectionId:v.id("enterpriseAppConnections"), proposalId:v.id("enterpriseMissionProposals"),
    tenantId:v.id("tenants"), projectId:v.id("projects"), ownerId:v.id("operators"), missionId:v.id("missions"),
    workOrderId:v.id("workOrders"), approvalId:v.id("approvalDecisions"), intentKey:v.string(), requestDigest:v.string(),
    control:v.optional(v.object({sequence:v.number(),operation:v.union(v.literal("revoke"),v.literal("disable_new")),reason:v.string(),requestedAt:v.number(),delivery:v.optional(v.object({attemptedAt:v.number(),outcome:v.union(v.literal("DELIVERED"),v.literal("PENDING_BACKEND"))})),acknowledgment:v.optional(v.object({controlDigest:v.string(),authority:v.union(v.literal("FENCED"),v.literal("NEW_ADMISSIONS_DENIED")),cleanup:v.union(v.literal("PENDING_BACKEND"),v.literal("CONFIRMED")),acknowledgedAt:v.number()}))})),
    factoryResultObservation:v.optional(v.any()),
    binding:v.string(), workKey:v.string(), document:v.any(), permitSha256:v.string(), createdAt:v.number(), revokedAt:v.optional(v.number()),
  }).index("by_connection_intent",["connectionId","intentKey"]).index("by_binding",["binding"]).index("by_connection_work",["connectionId","workKey"]).index("by_mission",["missionId"]),
  enterprisePermitAdmissionReceipts: defineTable({
    kind:v.union(v.literal("CHALLENGE"),v.literal("ADMISSION")),
    connectionId:v.id("enterpriseAppConnections"), permitId:v.id("enterpriseExecutionPermits"), commandId:v.string(),
    payloadDigest:v.string(), document:v.any(), createdAt:v.number(),
  }).index("by_connection_command",["connectionId","commandId"]).index("by_permit_kind",["permitId","kind"]),
  // MyEve -> MissionControl permit cancellation, correlated by the caller-supplied id so retries with new command ids replay.
  enterprisePermitCancelRequests: defineTable({
    connectionId:v.id("enterpriseAppConnections"), permitId:v.id("enterpriseExecutionPermits"), correlationId:v.string(),
    requestDigest:v.string(), reason:v.union(v.literal("OWNER_CANCELED_WORK"),v.literal("WORK_ABANDONED")), commandId:v.string(), createdAt:v.number(),
  }).index("by_connection_correlation",["connectionId","correlationId"]),
  enterpriseAppConnections: defineTable({
    installedEnrollment:v.optional(v.any()),
    resultScope: v.optional(v.object({ missionId:v.id("missions"), planId:v.id("missionPlans"), planRevision:v.number(), planDigest:v.string() })),
    tenantId: v.id("tenants"), projectId: v.id("projects"), ownerId: v.id("operators"),
    ownerMemberId: v.id("orgMembers"), owningTeamId: v.id("scrumTeams"),
    applicationId: v.literal("myeve-sofie-readiness-v1"), keyId: v.string(),
    expiresAt: v.number(), revokedAt: v.optional(v.number()), createdAt: v.number(),
  }).index("by_owner", ["ownerId"]),

  enterpriseMissionProposals: defineTable({
    connectionId: v.id("enterpriseAppConnections"), tenantId: v.id("tenants"), projectId: v.id("projects"),
    ownerId: v.id("operators"), intentKey: v.string(), digest: v.string(),
    proposal: v.object({ title: v.string(), objective: v.string(), workstreams: v.array(v.string()),
      milestones: v.array(v.string()), stopCondition: v.string(), budgetMicrousd: v.literal(0) }),
    createdAt: v.number(), expiresAt: v.number(), authorizedAt: v.optional(v.number()),
    authorizedDigest: v.optional(v.string()), revokedAt: v.optional(v.number()), missionId: v.optional(v.id("missions")),
  }).index("by_connection_intent", ["connectionId", "intentKey"]),

  missions: defineTable({
    capabilityAuthorities: v.optional(v.array(v.object({
      scope: v.string(), version: v.number(), policyId: v.string(), capabilityId: v.string(),
    }))),
    ownerOperatorId: v.optional(v.id("operators")),    enterpriseFixtureBudget: v.optional(fixtureBudget),
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    idempotencyKey: v.optional(v.string()),
    title: v.string(),
    objective: v.string(),
    context: v.optional(v.string()),
    constraints: v.optional(v.array(v.string())),
    sourceOfTruthRefs: v.optional(v.array(v.object({
      kind: v.union(v.literal("REPO"), v.literal("DOC"), v.literal("PRD"), v.literal("ISSUE"), v.literal("URL")),
      label: v.string(),
      location: v.string(),
    }))),
    owner: v.optional(v.string()),
    // Compatibility fields already present on governed factory Mission records.
    // Keep them optional until the Mission editor adopts the repository registry
    // and organization membership records as canonical inputs.
    ownerMemberId: v.optional(v.id("orgMembers")),
    owningTeamId: v.optional(v.id("scrumTeams")),
    repositoryId: v.optional(v.id("workspaceRepositories")),
    codeScopeIds: v.optional(v.array(v.id("repositoryCodeScopes"))),
    requestedByOperatorId: v.optional(v.id("operators")),
    executionEnvironment: v.optional(v.union(
      v.literal("LOCAL"),
      v.literal("CLOUD"),
      v.literal("REMOTE"),
      v.literal("POLICY_SELECTED"),
    )),
    modelRoutingDecisionId: v.optional(v.id("modelRoutingDecisions")),
    state: v.union(
      v.literal("DRAFT"), v.literal("PLANNING"), v.literal("AWAITING_PLAN_APPROVAL"),
      v.literal("READY"), v.literal("IN_PROGRESS"), v.literal("BLOCKED"),
      v.literal("AWAITING_VALIDATION"), v.literal("AWAITING_ACCEPTANCE"),
      v.literal("DONE"), v.literal("CANCELED"), v.literal("SUPERSEDED")
    ),
    executionPolicy: v.literal("SERIAL_MUTATIONS"),
    maxReadOnlyConcurrency: v.number(),
    maxCorrectiveIterations: v.number(),
    correctiveIterations: v.number(),
    stopCondition: v.string(),
    budgetUsd: v.optional(v.number()),
    spentUsd: v.number(),
    currentPlanId: v.optional(v.id("missionPlans")),
    currentSpecRevisionId: v.optional(v.id("missionSpecRevisions")),
    activeWorkOrderId: v.optional(v.id("workOrders")),
    blockingReason: v.optional(v.string()),
    requiredHumanAction: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    acceptedAt: v.optional(v.number()),
    metadata: v.optional(v.any()),
  })
    .index("by_project", ["projectId"])
    .index("by_project_state", ["projectId", "state"])
    .index("by_owner_state", ["owner", "state"])
    .index("by_owner_member", ["ownerMemberId"])
    .index("by_team_state", ["owningTeamId", "state"])
    .index("by_repository", ["repositoryId"])
    .index("by_idempotency", ["idempotencyKey"]),

  missionPlans: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    missionId: v.id("missions"),
    basePlanId: v.optional(v.id("missionPlans")),
    idempotencyKey: v.optional(v.string()),
    revisionNumber: v.number(),
    draftVersion: v.optional(v.number()),
    status: v.union(v.literal("DRAFT"), v.literal("PROPOSED"), v.literal("APPROVED"), v.literal("REJECTED"), v.literal("SUPERSEDED")),
    summary: v.string(),
    rollbackApproach: v.optional(v.string()),
    estimatedCostUsd: v.optional(v.number()),
    repository: v.optional(v.string()),
    repositoryBranch: v.optional(v.string()),
    planningRunId: v.optional(v.id("missionPlanningRuns")),
    planningRepositorySha: v.optional(v.string()),
    planningResearchPacketDigest: v.optional(v.string()),
    planningCandidateDigest: v.optional(v.string()),
    planningProvenance: v.optional(v.any()),
    createdBy: v.string(),
    submittedBy: v.optional(v.string()),
    submittedAt: v.optional(v.number()),
    submittedActorSource: v.optional(v.union(v.literal("AUTHENTICATED"), v.literal("DEVELOPMENT_FALLBACK"))),
    approvedBy: v.optional(v.string()),
    approvedAt: v.optional(v.number()),
    decisionReason: v.optional(v.string()),
    decidedBy: v.optional(v.string()),
    decidedAt: v.optional(v.number()),
    decidedActorSource: v.optional(v.union(v.literal("AUTHENTICATED"), v.literal("DEVELOPMENT_FALLBACK"))),
    releaseIdempotencyKey: v.optional(v.string()),
    releasedAt: v.optional(v.number()),
    releasedWorkOrderIds: v.optional(v.array(v.id("workOrders"))),
    materializationVersion: v.optional(v.number()),
    qualityContractProjection: v.optional(v.any()),
    qualityContractDigest: v.optional(v.string()),
    missionSpecRevisionId: v.optional(v.id("missionSpecRevisions")),
    missionSpecDigest: v.optional(v.string()),
    missionSpecQualityEvaluationId: v.optional(v.id("missionSpecQualityEvaluations")),
    projectConstitutionRevisionId: v.optional(v.id("projectConstitutionRevisions")),
    projectConstitutionDigest: v.optional(v.string()),
    requirementsCoverageProjection: v.optional(requirementsCoverageProjectionValidator),
    specConsistencyFindings: v.optional(v.array(missionSpecFindingValidator)),
    specConsistencyDigest: v.optional(v.string()),
    specConsistencyEvaluatedAt: v.optional(v.number()),
    assertions: v.optional(v.array(v.object({
      assertionId: v.string(),
      title: v.string(),
      outcome: v.string(),
      verificationMethod: v.union(v.literal("COMMAND"), v.literal("TEST"), v.literal("BROWSER"), v.literal("MANUAL"), v.literal("CHECKLIST")),
      passCondition: v.string(),
      requiredEvidence: v.string(),
      requiresIndependentValidation: v.boolean(),
      waiverAllowed: v.boolean(),
      sourceRequirementIds: v.optional(v.array(v.string())),
      sourceAcceptanceExpectationIds: v.optional(v.array(v.string())),
      sourceVerificationExpectationIds: v.optional(v.array(v.string())),
    }))),
    workOrderBlueprints: v.array(v.object({
      id: v.string(),
      title: v.string(),
      desiredOutcome: v.string(),
      workflowId: v.optional(v.string()),
      workflowVersion: v.optional(v.number()),
      sequence: v.number(),
      role: v.union(v.literal("WORKER"), v.literal("VALIDATOR")),
      isMutating: v.boolean(),
      priority: v.optional(v.union(v.literal(1), v.literal(2), v.literal(3), v.literal(4))),
      riskLevel: v.optional(workOrderRiskLevel),
      modelComplexity: v.optional(v.union(v.literal("SMALL"), v.literal("STANDARD"), v.literal("LARGE"))),
      branchStrategy: v.optional(v.string()),
      constraints: v.optional(v.array(v.string())),
      requiredApprovals: v.optional(v.array(v.string())),
      estimatedCostUsd: v.optional(v.number()),
      implementationPolicy: v.optional(v.object({
        allowedCommands: v.array(v.string()),
        independentVerification: v.optional(v.object({
          executable: v.string(),
          args: v.array(v.string()),
          category: v.union(
            v.literal("BUILD"), v.literal("TYPECHECK"), v.literal("UNIT_TEST"),
            v.literal("INTEGRATION_TEST"), v.literal("CONTRACT_TEST"), v.literal("SECURITY"),
          ),
          commandClass: v.union(
            v.literal("BUILD"), v.literal("TYPECHECK"), v.literal("TEST"),
            v.literal("LINT"), v.literal("SECURITY_SCAN"), v.literal("DEPENDENCY_SCAN"),
          ),
          evidenceCategory: v.union(
            v.literal("TEST_RESULT"), v.literal("BUILD_RESULT"), v.literal("STATIC_ANALYSIS"),
            v.literal("SECURITY_SCAN"), v.literal("COMMAND_LOG"), v.literal("BROWSER_RESULT"),
          ),
          timeoutMs: v.number(),
        })),
        maxFilesChanged: v.optional(v.number()),
        maxLinesChanged: v.optional(v.number()),
        maxCostUsd: v.optional(v.number()),
        maxAttempts: v.number(),
        timeoutMinutes: v.number(),
        stopCondition: v.string(),
      })),
      dependsOnBlueprintIds: v.array(v.string()),
      assertionIds: v.array(v.string()),
    })),
    createdAt: v.number(),
    metadata: v.optional(v.any()),
  })
    .index("by_mission", ["missionId"])
    .index("by_mission_status", ["missionId", "status"])
    .index("by_mission_revision", ["missionId", "revisionNumber"])
    .index("by_idempotency", ["idempotencyKey"]),

  // Receipt for an authenticated Factory Engineer package import. The source
  // package remains immutable upstream; Mission Control persists only the
  // authenticated identity, approval lineage, local mapping, and draft refs.
  factoryPackageImports: defineTable({
    tenantId: v.id("tenants"),
    projectId: v.id("projects"),
    repositoryId: v.id("workspaceRepositories"),
    ownerMemberId: v.id("orgMembers"),
    owningTeamId: v.id("scrumTeams"),
    codeScopeIds: v.array(v.id("repositoryCodeScopes")),
    issuerId: v.string(),
    packageId: v.string(),
    packageVersion: v.number(),
    packageDigest: v.string(),
    schemaVersion: v.literal("fdlc.factory-deployment-package/v1"),
    idempotencyKey: v.string(),
    targetFingerprint: v.string(),
    mappingDigest: v.string(),
    mappingRevision: v.number(),
    status: v.literal("DRAFT_CREATED"),
    missionId: v.id("missions"),
    missionPlanId: v.id("missionPlans"),
    requestedByOperatorId: v.id("operators"),
    requestedBySubject: v.string(),
    upstreamCorrelationId: v.string(),
    upstreamPublishedAt: v.number(),
    upstreamRetrievedAt: v.number(),
    approval: v.object({
      decisionRef: v.string(),
      decisionVersion: v.number(),
      decisionDigest: v.string(),
      approvedBy: v.string(),
      authorizedByRef: v.string(),
      authorityBasisRef: v.string(),
      authorityBasisVersion: v.number(),
      authorityBasisDigest: v.string(),
      approvedAt: v.number(),
    }),
    requestedTarget: v.object({
      workspaceRef: v.string(),
      repositoryRef: v.string(),
      codeScopeRefs: v.array(v.string()),
      semanticWorkflowRef: v.string(),
      environmentClass: v.string(),
    }),
    workflowId: v.string(),
    workflowVersion: v.number(),
    warnings: v.array(v.string()),
    importedAt: v.number(),
  })
    .index("by_external_identity", ["issuerId", "packageId", "packageVersion"])
    .index("by_idempotency", ["idempotencyKey"])
    .index("by_project_imported", ["projectId", "importedAt"])
    .index("by_mission", ["missionId"]),

  // Durable, non-authoritative planning intelligence. A successful row may
  // supply an editable candidate to the Mission Plan Workspace, but cannot
  // submit, approve, dispatch, publish, verify, or accept delivery work.
  missionPlanningRuns: missionPlanningRunsTable,

  missionPlanningRunEvents: missionPlanningRunEventsTable,

  validationAssertions: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    missionId: v.id("missions"),
    missionPlanId: v.id("missionPlans"),
    assertionId: v.string(),
    title: v.string(),
    outcome: v.string(),
    verificationMethod: v.union(v.literal("COMMAND"), v.literal("TEST"), v.literal("BROWSER"), v.literal("MANUAL"), v.literal("CHECKLIST")),
    passCondition: v.string(),
    requiredEvidence: v.string(),
    requiresIndependentValidation: v.boolean(),
    waiverAllowed: v.boolean(),
    linkedWorkOrderIds: v.array(v.id("workOrders")),
    status: v.union(v.literal("PENDING"), v.literal("PASS"), v.literal("FAIL"), v.literal("WAIVED"), v.literal("STALE"), v.literal("UNKNOWN")),
    validatorWorkflowRunId: v.optional(v.id("workflowRuns")),
    verificationReceiptId: v.optional(v.id("verificationReceipts")),
    waiverApprovalDecisionId: v.optional(v.id("approvalDecisions")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_mission", ["missionId"])
    .index("by_plan", ["missionPlanId"])
    .index("by_mission_assertion", ["missionId", "assertionId"]),

  missionHandoffs: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    missionId: v.id("missions"),
    workOrderId: v.id("workOrders"),
    workflowRunId: v.id("workflowRuns"),
    producingRole: v.union(v.literal("WORKER"), v.literal("VALIDATOR")),
    consumingRole: v.union(v.literal("WORKER"), v.literal("VALIDATOR"), v.literal("ORCHESTRATOR"), v.literal("OPERATOR")),
    outcome: v.union(v.literal("COMPLETE"), v.literal("INCOMPLETE"), v.literal("NEEDS_HUMAN_INPUT")),
    completedAssertionIds: v.array(v.string()),
    incompleteAssertionIds: v.array(v.string()),
    unknownAssertionIds: v.array(v.string()),
    commands: v.array(v.object({ command: v.string(), exitCode: v.number() })),
    artifactIds: v.array(v.id("runArtifacts")),
    knownRisks: v.array(v.string()),
    nextAction: v.string(),
    nextOwner: v.optional(v.string()),
    idempotencyKey: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_mission", ["missionId"])
    .index("by_work_order", ["workOrderId"])
    .index("by_run", ["workflowRunId"])
    .index("by_idempotency", ["idempotencyKey"]),

  missionEvents: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    missionId: v.id("missions"),
    workOrderId: v.optional(v.id("workOrders")),
    workflowRunId: v.optional(v.id("workflowRuns")),
    eventType: v.string(),
    actorType: actorType,
    actorId: v.optional(v.string()),
    summary: v.string(),
    idempotencyKey: v.optional(v.string()),
    timestamp: v.number(),
    metadata: v.optional(v.any()),
  })
    .index("by_mission", ["missionId"])
    .index("by_mission_timestamp", ["missionId", "timestamp"])
    .index("by_idempotency", ["idempotencyKey"]),

  // Immutable, attributable planning principles. These records reference the
  // existing runtime-policy system without becoming a second policy engine.
  projectConstitutionRevisions: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    baseRevisionId: v.optional(v.id("projectConstitutionRevisions")),
    idempotencyKey: v.string(),
    revisionNumber: v.number(),
    title: v.string(),
    content: projectConstitutionContentValidator,
    governancePolicyId: v.optional(v.id("governancePolicies")),
    policyEnvelopeId: v.optional(v.id("policyEnvelopes")),
    digest: v.string(),
    createdBy: v.string(),
    createdActorSource: v.union(v.literal("AUTHENTICATED"), v.literal("DEVELOPMENT_FALLBACK")),
    createdAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_revision", ["projectId", "revisionNumber"])
    .index("by_idempotency", ["idempotencyKey"]),

  // Content is insert-only. Revising creates a new row and retains exact base,
  // Constitution, author, and digest lineage.
  missionSpecRevisions: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    missionId: v.id("missions"),
    baseRevisionId: v.optional(v.id("missionSpecRevisions")),
    idempotencyKey: v.string(),
    revisionNumber: v.number(),
    projectConstitutionRevisionId: v.id("projectConstitutionRevisions"),
    projectConstitutionDigest: v.string(),
    content: missionSpecContentValidator,
    digest: v.string(),
    createdBy: v.string(),
    createdActorSource: v.union(v.literal("AUTHENTICATED"), v.literal("DEVELOPMENT_FALLBACK")),
    createdAt: v.number(),
  })
    .index("by_mission", ["missionId"])
    .index("by_mission_revision", ["missionId", "revisionNumber"])
    .index("by_idempotency", ["idempotencyKey"]),

  missionSpecQualityEvaluations: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    missionId: v.id("missions"),
    missionSpecRevisionId: v.id("missionSpecRevisions"),
    missionSpecDigest: v.string(),
    projectConstitutionRevisionId: v.id("projectConstitutionRevisions"),
    projectConstitutionDigest: v.string(),
    idempotencyKey: v.string(),
    rulesetVersion: v.number(),
    result: v.union(v.literal("PASS"), v.literal("FAIL")),
    findings: v.array(missionSpecFindingValidator),
    evaluatedBy: v.string(),
    evaluatedActorSource: v.union(v.literal("AUTHENTICATED"), v.literal("DEVELOPMENT_FALLBACK")),
    evaluatedAt: v.number(),
  })
    .index("by_mission", ["missionId"])
    .index("by_project_evaluated", ["projectId", "evaluatedAt"])
    .index("by_spec", ["missionSpecRevisionId"])
    .index("by_spec_time", ["missionSpecRevisionId", "evaluatedAt"])
    .index("by_idempotency", ["idempotencyKey"]),

  // FINALIZED means planning-ready only. It is intentionally not APPROVED and
  // carries no execution, verification, publication, or acceptance authority.
  missionSpecDecisions: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    missionId: v.id("missions"),
    missionSpecRevisionId: v.id("missionSpecRevisions"),
    missionSpecQualityEvaluationId: v.id("missionSpecQualityEvaluations"),
    idempotencyKey: v.string(),
    decisionType: v.literal("FINALIZED"),
    rationale: v.string(),
    decidedBy: v.string(),
    decidedActorSource: v.union(v.literal("AUTHENTICATED"), v.literal("DEVELOPMENT_FALLBACK")),
    decidedAt: v.number(),
  })
    .index("by_mission", ["missionId"])
    .index("by_spec", ["missionSpecRevisionId"])
    .index("by_idempotency", ["idempotencyKey"]),

  // Immutable, attributable proposal records in the existing Mission Spec
  // lineage. These records never mutate or finalize a Spec themselves.
  missionIntentContributions: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    missionId: v.id("missions"),
    missionSpecRevisionId: v.id("missionSpecRevisions"),
    missionSpecDigest: v.string(),
    idempotencyKey: v.string(),
    contributionKey: v.string(),
    revisionNumber: v.number(),
    supersedesContributionId: v.optional(v.id("missionIntentContributions")),
    contributorRole: v.union(
      v.literal("PRODUCT"),
      v.literal("QA"),
      v.literal("DESIGN"),
      v.literal("ENGINEERING"),
      v.literal("SECURITY_OPERATIONS"),
    ),
    targetSection: v.union(
      v.literal("OUTCOME"),
      v.literal("REQUIREMENTS"),
      v.literal("NON_FUNCTIONAL_REQUIREMENTS"),
      v.literal("ACCEPTANCE_EXPECTATIONS"),
      v.literal("VERIFICATION_EXPECTATIONS"),
      v.literal("NON_GOALS"),
      v.literal("CONSTRAINTS"),
      v.literal("RISKS"),
      v.literal("REPOSITORY_SCOPE"),
    ),
    targetItemId: v.optional(v.string()),
    title: v.string(),
    body: v.string(),
    evidenceExpectation: v.string(),
    digest: v.string(),
    proposedBy: v.string(),
    proposedActorType: v.union(v.literal("HUMAN"), v.literal("AGENT")),
    proposedActorSource: v.union(
      v.literal("AUTHENTICATED"),
      v.literal("DEVELOPMENT_FALLBACK"),
      v.literal("SERVICE_COMMAND"),
    ),
    proposedAt: v.number(),
  })
    .index("by_mission", ["missionId"])
    .index("by_mission_role", ["missionId", "contributorRole"])
    .index("by_mission_key_revision", ["missionId", "contributionKey", "revisionNumber"])
    .index("by_idempotency", ["idempotencyKey"]),

  // Decisions are append-only and human-only. ACCEPTED means proposal input to
  // a future Spec revision; it is not Plan approval or delivery acceptance.
  missionIntentContributionDecisions: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    missionId: v.id("missions"),
    contributionId: v.id("missionIntentContributions"),
    contributionDigest: v.string(),
    missionSpecRevisionId: v.id("missionSpecRevisions"),
    missionSpecDigest: v.string(),
    idempotencyKey: v.string(),
    decision: v.union(v.literal("ACCEPTED"), v.literal("REJECTED")),
    reason: v.string(),
    decidedBy: v.string(),
    decidedActorSource: v.union(v.literal("AUTHENTICATED"), v.literal("DEVELOPMENT_FALLBACK")),
    decidedAt: v.number(),
  })
    .index("by_mission", ["missionId"])
    .index("by_contribution", ["contributionId"])
    .index("by_idempotency", ["idempotencyKey"]),

  workOrders: defineTable({
    inferenceSpendingFence: v.optional(v.object({
      fencedAt: v.number(), sourceDigest: v.string(), violationCodes: v.array(v.string()),
      receiptId: v.optional(v.id("inferencePhysicalReceipts")),
    })),
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    missionId: v.optional(v.id("missions")),
    missionPlanId: v.optional(v.id("missionPlans")),
    missionPlanRevision: v.optional(v.number()),
    planningRunId: v.optional(v.id("missionPlanningRuns")),
    planningRepositorySha: v.optional(v.string()),
    qualityContractDigest: v.optional(v.string()),
    missionSpecLineage: v.optional(missionSpecLineageValidator),
    missionSequence: v.optional(v.number()),
    missionRole: v.optional(v.union(v.literal("WORKER"), v.literal("VALIDATOR"))),
    isMutating: v.optional(v.boolean()),
    releasedAt: v.optional(v.number()),
    legacyTaskId: v.optional(v.id("tasks")),
    idempotencyKey: v.optional(v.string()),

    title: v.string(),
    kind: v.optional(workOrderKindValidator),
    desiredOutcome: v.string(),
    context: v.optional(v.string()),
    workflowId: v.optional(v.string()),
    repository: v.optional(v.string()),
    repositoryId: v.optional(v.id("workspaceRepositories")),
    codeScopeIds: v.optional(v.array(v.id("repositoryCodeScopes"))),
    requestingOperatorId: v.optional(v.id("operators")),
    ownerMemberId: v.optional(v.id("orgMembers")),
    owningTeamId: v.optional(v.id("scrumTeams")),
    executionEnvironment: v.optional(v.union(
      v.literal("LOCAL"),
      v.literal("CLOUD"),
      v.literal("REMOTE"),
      v.literal("POLICY_SELECTED"),
    )),
    scopeEnforcementVersion: v.optional(v.number()),
    branchStrategy: v.optional(v.string()),
    priority: taskPriority,
    riskLevel: workOrderRiskLevel,
    modelComplexity: v.optional(v.union(
      v.literal("SMALL"),
      v.literal("STANDARD"),
      v.literal("LARGE")
    )),
    authorizedModelOverride: v.optional(v.string()),
    authorizedModelOverrideReason: v.optional(v.string()),
    authorizedModelOverrideUpdatedAt: v.optional(v.number()),
    executionRoutingPin: v.optional(v.object({
      factoryDefinitionVersionId: v.id("factoryDefinitionVersions"),
      factoryConfigurationDigest: v.string(),
      reason: v.string(),
      pinnedBy: v.string(),
      pinnedAt: v.number(),
    })),
    modelRoutingDecisionId: v.optional(v.id("modelRoutingDecisions")),
    requestedBy: v.optional(v.string()),
    assignedAgent: v.optional(v.string()),
    assignedSquad: v.optional(v.string()),

    requirements: v.optional(v.array(requirementValidator)),
    acceptanceCriteria: v.array(acceptanceCriterionValidator),

    constraints: v.optional(v.array(v.string())),
    positiveConstraints: v.optional(v.array(v.string())),
    negativeConstraints: v.optional(v.array(negativeConstraintValidator)),
    dataBoundaries: v.optional(v.array(dataBoundaryValidator)),
    changeBudget: v.optional(changeBudgetValidator),
    verificationContract: v.optional(verificationContractValidator),
    verificationContractDigest: v.optional(v.string()),
    autonomyLevel: v.optional(v.union(
      v.literal("LEVEL_0"), v.literal("LEVEL_1"), v.literal("LEVEL_2"),
      v.literal("LEVEL_3"), v.literal("LEVEL_4"), v.literal("LEVEL_5"),
    )),
    riskReasons: v.optional(v.array(v.string())),
    specificationVersion: v.optional(v.number()),
    specificationValidatedAt: v.optional(v.number()),
    dependencies: v.optional(v.array(v.string())),
    sourceOfTruthRefs: v.optional(v.array(v.object({
      kind: v.union(
        v.literal("REPO"),
        v.literal("DOC"),
        v.literal("PRD"),
        v.literal("ISSUE"),
        v.literal("URL")
      ),
      label: v.string(),
      location: v.string(),
    }))),
    requiredApprovals: v.optional(v.array(v.string())),

    state: workOrderState,
    verificationStatus,
    approvalStatus: approvalDecisionStatus,
    blockingIssue: v.optional(v.string()),
    requiredHumanAction: v.optional(v.string()),
    currentExecutionRunId: v.optional(v.id("workflowRuns")),
    currentRevisionNumber: v.optional(v.number()),
    currentRevisionId: v.optional(v.id("workOrderRevisions")),
    acceptedRevisionNumber: v.optional(v.number()),
    supersededByWorkOrderId: v.optional(v.id("workOrders")),
    supersedesWorkOrderId: v.optional(v.id("workOrders")),
    governancePolicyId: v.optional(v.id("governancePolicies")),

    createdAt: v.number(),
    updatedAt: v.number(),
    metadata: v.optional(v.any()),
  })
    .index("by_project", ["projectId"])
    .index("by_mission", ["missionId"])
    .index("by_project_state", ["projectId", "state"])
    .index("by_project_risk", ["projectId", "riskLevel"])
    .index("by_owner_member", ["ownerMemberId"])
    .index("by_team_state", ["owningTeamId", "state"])
    .index("by_repository", ["repositoryId"])
    .index("by_idempotency", ["idempotencyKey"]),

  workOrderEvents: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    workOrderId: v.id("workOrders"),
    workflowRunId: v.optional(v.id("workflowRuns")),
    idempotencyKey: v.optional(v.string()),
    eventType: v.union(
      v.literal("WORK_ORDER_CREATED"),
      v.literal("DISPATCH_REQUESTED"),
      v.literal("DISPATCHED"),
      v.literal("RUN_COMPLETED"),
      v.literal("RUN_FAILED"),
      v.literal("RUN_CANCELED"),
      v.literal("RUN_RETRIED"),
      v.literal("STATE_SYNCED"),
      v.literal("APPROVAL_REQUESTED"),
      v.literal("APPROVAL_APPROVED"),
      v.literal("APPROVAL_CONDITIONAL"),
      v.literal("APPROVAL_REJECTED"),
      v.literal("APPROVAL_REVISION_REQUESTED"),
      v.literal("APPROVAL_EXPIRED"),
      v.literal("APPROVAL_SUPERSEDED"),
      v.literal("APPROVAL_REVOKED"),
      v.literal("REVISION_REQUESTED"),
      v.literal("REVISION_APPROVED"),
      v.literal("REVISION_REJECTED"),
      v.literal("REVISION_APPLIED"),
      v.literal("WORK_ORDER_REOPENED"),
      v.literal("WORK_ORDER_SUPERSEDED"),
      v.literal("VERIFICATION_RECORDED"),
      v.literal("VERIFICATION_FAILED"),
      v.literal("VERIFICATION_WAIVED"),
      v.literal("VERIFICATION_STALE"),
      v.literal("CANDIDATE_READY"),
      v.literal("VERIFICATION_ATTEMPT_DISPATCHED"),
      v.literal("WORK_ORDER_ACCEPTANCE_ELIGIBLE"),
      v.literal("WORK_ORDER_ACCEPTANCE_INELIGIBLE"),
      v.literal("WORK_ORDER_ACCEPTANCE_REJECTED"),
      v.literal("GOVERNANCE_RECORDS_EXPIRED"),
      v.literal("WORK_ORDER_ACCEPTED")
    ),
    fromState: v.optional(workOrderState),
    toState: v.optional(workOrderState),
    actorType: actorType,
    actorId: v.optional(v.string()),
    summary: v.string(),
    timestamp: v.number(),
    traceContext: v.optional(traceContextValidator),
    metadata: v.optional(v.any()),
  })
    .index("by_work_order", ["workOrderId"])
    .index("by_project", ["projectId"])
    .index("by_idempotency", ["idempotencyKey"]),

  governancePolicies: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    name: v.string(),
    scope: v.union(v.literal("GLOBAL"), v.literal("PROJECT")),
    active: v.boolean(),
    approvalValidityHoursByRisk: v.object({
      LOW: v.number(),
      MEDIUM: v.number(),
      HIGH: v.number(),
      CRITICAL: v.number(),
    }),
    verificationValidityHours: v.number(),
    approvalExpiringSoonHours: v.number(),
    evidenceExpiringSoonHours: v.number(),
    requireReapprovalAfterMaterialChange: v.boolean(),
    requireReverificationAfterCodeChange: v.boolean(),
    requireReverificationAfterWorkflowChange: v.boolean(),
    requireReverificationAfterEnvironmentChange: v.boolean(),
    fullReopenOnAcceptedWorkOrderChange: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
    metadata: v.optional(v.any()),
  })
    .index("by_project_active", ["projectId", "active"])
    .index("by_scope_active", ["scope", "active"]),

  workOrderRevisions: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    workOrderId: v.id("workOrders"),
    idempotencyKey: v.optional(v.string()),
    revisionNumber: v.number(),
    verificationContractDigest: v.optional(v.string()),
    previousRevisionId: v.optional(v.id("workOrderRevisions")),
    status: workOrderRevisionStatus,
    changedFields: v.array(v.string()),
    changeSummary: v.string(),
    reason: v.string(),
    requestedBy: v.optional(v.string()),
    approvedBy: v.optional(v.string()),
    createdAt: v.number(),
    effectiveAt: v.optional(v.number()),
    riskReassessment: riskReassessment,
    materiality: revisionMateriality,
    requiresReapproval: v.boolean(),
    requiresReverification: v.boolean(),
    requiresFullReopen: v.boolean(),
    impactedAcceptanceCriteria: v.array(v.string()),
    impactedApprovals: v.array(v.string()),
    impactedVerificationReceiptIds: v.array(v.id("verificationReceipts")),
    requestedChanges: v.any(),
    previousSnapshot: v.any(),
    nextSnapshot: v.any(),
    metadata: v.optional(v.any()),
  })
    .index("by_work_order", ["workOrderId"])
    .index("by_work_order_revision", ["workOrderId", "revisionNumber"])
    .index("by_idempotency", ["idempotencyKey"]),

  reopenDecisions: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    workOrderId: v.id("workOrders"),
    idempotencyKey: v.optional(v.string()),
    reason: v.string(),
    sourceIssueOrDefect: v.optional(v.string()),
    requestedBy: v.optional(v.string()),
    approvedBy: v.optional(v.string()),
    reopenScope: v.string(),
    acceptanceCriteriaImpacted: v.array(v.string()),
    invalidatedReceiptIds: v.array(v.id("verificationReceipts")),
    invalidatedApprovalIds: v.array(v.id("approvalDecisions")),
    newRequiredActions: v.array(v.string()),
    createdAt: v.number(),
    effectiveAt: v.number(),
    metadata: v.optional(v.any()),
  })
    .index("by_work_order", ["workOrderId"])
    .index("by_idempotency", ["idempotencyKey"]),

  workOrderSupersessions: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    originalWorkOrderId: v.id("workOrders"),
    replacementWorkOrderId: v.id("workOrders"),
    idempotencyKey: v.optional(v.string()),
    reason: v.string(),
    actorType: actorType,
    actorId: v.optional(v.string()),
    unresolvedAcceptanceCriteria: v.array(v.string()),
    unresolvedApprovalTypes: v.array(v.string()),
    unresolvedVerificationReceiptIds: v.array(v.id("verificationReceipts")),
    createdAt: v.number(),
    metadata: v.optional(v.any()),
  })
    .index("by_original", ["originalWorkOrderId"])
    .index("by_replacement", ["replacementWorkOrderId"])
    .index("by_idempotency", ["idempotencyKey"]),

  approvalDecisions: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    workOrderId: v.id("workOrders"),
    workflowRunId: v.optional(v.id("workflowRuns")),
    idempotencyKey: v.optional(v.string()),
    approvalType: v.string(),
    requestedAction: v.string(),
    riskLevel: workOrderRiskLevel,
    requestedBy: v.optional(v.string()),
    approver: v.optional(v.string()),
    status: workOrderApprovalDecisionStatus,
    decision: v.optional(workOrderApprovalDecisionAction),
    conditions: v.optional(v.array(v.string())),
    reason: v.optional(v.string()),
    supersededByApprovalDecisionId: v.optional(v.id("approvalDecisions")),
    workOrderRevisionNumber: v.optional(v.number()),
    expiresAt: v.optional(v.number()),
    expiredAt: v.optional(v.number()),
    revokedAt: v.optional(v.number()),
    invalidatedByRevisionId: v.optional(v.id("workOrderRevisions")),
    createdAt: v.number(),
    decidedAt: v.optional(v.number()),
    metadata: v.optional(v.any()),
  })
    .index("by_work_order", ["workOrderId"])
    .index("by_work_order_revision", ["workOrderId", "workOrderRevisionNumber"])
    .index("by_work_order_status", ["workOrderId", "status"])
    .index("by_project_status", ["projectId", "status"])
    .index("by_run", ["workflowRunId"])
    .index("by_idempotency", ["idempotencyKey"]),

  verificationReceipts: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    missionId: v.optional(v.id("missions")),
    validationAssertionId: v.optional(v.id("validationAssertions")),
    workOrderId: v.id("workOrders"),
    receiptScope: v.optional(v.union(v.literal("ACCEPTANCE_CRITERION"), v.literal("WORK_ORDER"))),
    acceptanceCriterionId: v.optional(v.string()),
    workflowRunId: v.id("workflowRuns"),
    verificationRunId: v.optional(v.id("verificationRuns")),
    sourceAttemptId: v.optional(v.id("workflowRuns")),
    verificationAttemptId: v.optional(v.id("workflowRuns")),
    verificationSubjectId: v.optional(v.string()),
    verificationSubjectDigest: v.optional(v.string()),
    verificationContractDigest: v.optional(v.string()),
    verificationPlanId: v.optional(v.string()),
    verificationPlanDigest: v.optional(v.string()),
    workOrderRevisionNumber: v.optional(v.number()),
    idempotencyKey: v.optional(v.string()),
    verificationMethod: v.optional(v.union(
      v.literal("MANUAL"),
      v.literal("COMMAND"),
      v.literal("TEST"),
      v.literal("CHECKLIST"),
      v.literal("BROWSER")
    )),
    commandOrCheck: v.optional(v.string()),
    result: v.optional(v.string()),
    evidenceLocation: v.optional(v.string()),
    artifactReference: v.optional(v.string()),
    verifier: v.optional(v.string()),
    status: verificationReceiptStatus,
    exceptionOrWaiver: v.optional(v.string()),
    waiverApprovalDecisionId: v.optional(v.id("approvalDecisions")),
    linkedRunArtifactIds: v.optional(v.array(v.id("runArtifacts"))),
    evidenceEnvelopeIds: v.optional(v.array(v.id("evidenceEnvelopes"))),
    verdict: v.optional(verificationVerdictValidator),
    independenceValid: v.optional(v.boolean()),
    decisionInputDigest: v.optional(v.string()),
    verdictReasons: v.optional(v.array(v.string())),
    checks: v.optional(v.array(verificationCheckResultValidator)),
    criterionCoverage: v.optional(v.array(criterionCoverageValidator)),
    requirementsPassed: v.optional(v.number()),
    requirementsFailed: v.optional(v.number()),
    violations: v.optional(v.array(v.string())),
    approvalRequirements: v.optional(v.array(v.string())),
    riskLevel: v.optional(workOrderRiskLevel),
    riskReasons: v.optional(v.array(v.string())),
    sourceRevision: v.optional(v.string()),
    candidateRevision: v.optional(v.string()),
    validUntil: v.optional(v.number()),
    invalidatedAt: v.optional(v.number()),
    invalidatedByRevisionId: v.optional(v.id("workOrderRevisions")),
    invalidatedByReopenDecisionId: v.optional(v.id("reopenDecisions")),
    invalidationReason: v.optional(v.string()),
    recordedAt: v.number(),
    metadata: v.optional(v.any()),
  })
    .index("by_work_order", ["workOrderId"])
    .index("by_project", ["projectId"])
    .index("by_mission", ["missionId"])
    .index("by_work_order_criterion", ["workOrderId", "acceptanceCriterionId"])
    .index("by_run", ["workflowRunId"])
    .index("by_verification_run", ["verificationRunId"])
    .index("by_work_order_scope", ["workOrderId", "receiptScope"])
    .index("by_idempotency", ["idempotencyKey"]),

  verificationRuns: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    missionId: v.optional(v.id("missions")),
    workOrderId: v.id("workOrders"),
    workflowRunId: v.id("workflowRuns"),
    sourceAttemptId: v.optional(v.id("workflowRuns")),
    idempotencyKey: v.string(),
    engineVersion: v.string(),
    workOrderRevisionNumber: v.number(),
    verificationContractDigest: v.optional(v.string()),
    verificationSubject: v.optional(verificationSubjectValidator),
    verificationSubjectId: v.optional(v.string()),
    verificationSubjectDigest: v.optional(v.string()),
    verificationPlan: v.optional(verificationPlanValidator),
    verificationPlanId: v.optional(v.string()),
    verificationPlanDigest: v.optional(v.string()),
    sourceRevision: v.optional(v.string()),
    candidateRevision: v.optional(v.string()),
    status: v.union(
      v.literal("PLANNED"), v.literal("RUNNING"), v.literal("COMPLETED"),
      v.literal("FAILED"), v.literal("CANCELED"),
    ),
    checks: v.array(verificationCheckResultValidator),
    criterionCoverage: v.array(criterionCoverageValidator),
    coverage: v.optional(verificationCoverageV2Validator),
    requiredRisks: v.optional(v.array(requiredVerificationRiskValidator)),
    discoveredRisks: v.optional(v.array(discoveredVerificationRiskValidator)),
    requirementsPassed: v.number(),
    requirementsFailed: v.number(),
    violations: v.array(v.string()),
    approvalRequirements: v.array(v.string()),
    riskLevel: workOrderRiskLevel,
    riskReasons: v.array(v.string()),
    verdict: v.optional(verificationVerdictValidator),
    verdictReasons: v.array(v.string()),
    independence: v.optional(verificationIndependenceValidator),
    independenceValid: v.optional(v.boolean()),
    decisionInputDigest: v.optional(v.string()),
    isolationAttestation: v.optional(verificationIsolationAttestationValidator),
    startedAt: v.number(),
    completedAt: v.optional(v.number()),
    durationMs: v.optional(v.number()),
    failedAt: v.optional(v.number()),
    canceledAt: v.optional(v.number()),
    invalidatedAt: v.optional(v.number()),
    evaluatedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_work_order", ["workOrderId"])
    .index("by_run", ["workflowRunId"])
    .index("by_source_attempt", ["sourceAttemptId"])
    .index("by_work_order_subject", ["workOrderId", "verificationSubjectDigest"])
    .index("by_work_order_created", ["workOrderId", "createdAt"])
    .index("by_idempotency", ["idempotencyKey"]),

  evidenceEnvelopes: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    missionId: v.optional(v.id("missions")),
    workOrderId: v.id("workOrders"),
    workflowRunId: v.id("workflowRuns"),
    verificationRunId: v.id("verificationRuns"),
    sourceAttemptId: v.optional(v.id("workflowRuns")),
    verificationAttemptId: v.optional(v.id("workflowRuns")),
    verificationSubjectId: v.optional(v.string()),
    verificationSubjectDigest: v.optional(v.string()),
    verificationContractDigest: v.optional(v.string()),
    verificationPlanId: v.optional(v.string()),
    verificationPlanDigest: v.optional(v.string()),
    workOrderRevisionNumber: v.optional(v.number()),
    idempotencyKey: v.string(),
    evidenceKey: v.string(),
    checkId: v.string(),
    category: evidenceCategoryValidator,
    result: persistedVerificationCheckStatusValidator,
    summary: v.string(),
    acceptanceCriterionIds: v.array(v.string()),
    primaryCriterionId: v.optional(v.string()),
    requirementIds: v.optional(v.array(v.string())),
    requiredRiskIds: v.optional(v.array(v.string())),
    discoveredRiskIds: v.optional(v.array(v.string())),
    requiredEvidenceIds: v.optional(v.array(v.string())),
    producer: v.object({
      actorType: v.union(v.literal("SYSTEM"), v.literal("SERVICE"), v.literal("AGENT"), v.literal("HUMAN")),
      actorId: v.string(),
      role: v.string(),
      independent: v.boolean(),
      factoryPurpose: v.optional(factoryPurposeValidator),
      factoryDefinitionId: v.optional(v.id("factoryDefinitions")),
      factoryDefinitionVersionId: v.optional(v.id("factoryDefinitionVersions")),
      attemptId: v.optional(v.id("workflowRuns")),
      executorInvocationId: v.optional(v.string()),
      executorAdapter: v.optional(v.string()),
    }),
    tool: v.optional(v.object({
      name: v.string(),
      version: v.optional(v.string()),
      command: v.optional(v.array(v.string())),
      exitCode: v.optional(v.number()),
      durationMs: v.optional(v.number()),
    })),
    independence: v.optional(verificationIndependenceValidator),
    artifactIds: v.array(v.id("runArtifacts")),
    artifactReferences: v.array(v.string()),
    sourceRevision: v.string(),
    candidateRevision: v.string(),
    contentHash: v.optional(v.string()),
    provenance: v.union(v.literal("LIVE"), v.literal("SYNTHETIC"), v.literal("DEMO"), v.literal("IMPORTED"), v.literal("LEGACY")),
    recordedAt: v.number(),
    metadata: v.optional(v.any()),
  })
    .index("by_verification_run", ["verificationRunId"])
    .index("by_work_order", ["workOrderId"])
    .index("by_run", ["workflowRunId"])
    .index("by_work_order_criterion", ["workOrderId", "primaryCriterionId"])
    .index("by_idempotency", ["idempotencyKey"]),

  qualityGateDecisions: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    missionId: v.optional(v.id("missions")),
    workOrderId: v.id("workOrders"),
    workflowRunId: v.optional(v.id("workflowRuns")),
    verificationRunId: v.optional(v.id("verificationRuns")),
    verificationReceiptId: v.optional(v.id("verificationReceipts")),
    idempotencyKey: v.string(),
    workOrderRevisionNumber: v.number(),
    candidateRevision: v.optional(v.string()),
    subjectDigest: v.optional(v.string()),
    verificationContractDigest: v.optional(v.string()),
    verificationSubjectDigest: v.optional(v.string()),
    sourceAttemptId: v.optional(v.id("workflowRuns")),
    verificationAttemptId: v.optional(v.id("workflowRuns")),
    verificationPlanDigest: v.optional(v.string()),
    qualityContractDigest: v.optional(v.string()),
    executionManifestDigest: v.optional(v.string()),
    evidenceSetDigest: v.optional(v.string()),
    decisionInputDigest: v.optional(v.string()),
    governancePolicyId: v.optional(v.id("governancePolicies")),
    state: v.union(
      v.literal("ELIGIBLE"),
      v.literal("INELIGIBLE"),
      v.literal("UNKNOWN"),
      v.literal("STALE"),
      v.literal("WAIVER_REQUIRED"),
      v.literal("AWAITING_HUMAN"),
    ),
    mode: v.union(
      v.literal("OBSERVE_ONLY"),
      v.literal("SHADOW"),
      v.literal("ENFORCED"),
      v.literal("EMERGENCY_BYPASS"),
    ),
    reasons: v.array(v.string()),
    blockingFindingIds: v.array(v.string()),
    requiredApprovalIds: v.array(v.id("approvalDecisions")),
    evaluatedAt: v.number(),
    metadata: v.optional(v.any()),
  })
    .index("by_project_evaluated", ["projectId", "evaluatedAt"])
    .index("by_work_order", ["workOrderId"])
    .index("by_work_order_evaluated", ["workOrderId", "evaluatedAt"])
    .index("by_run", ["workflowRunId"])
    .index("by_verification_run", ["verificationRunId"])
    .index("by_idempotency", ["idempotencyKey"]),

  // Advisory review context over canonical delivery and verification records.
  // None of these tables can verify, publish, merge, or accept work.
  decisionCandidates: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    repositoryId: v.optional(v.id("workspaceRepositories")),
    missionId: v.optional(v.id("missions")),
    missionSpecRevisionId: v.optional(v.id("missionSpecRevisions")),
    missionPlanId: v.optional(v.id("missionPlans")),
    workOrderId: v.id("workOrders"),
    workOrderRevisionNumber: v.number(),
    workflowRunId: v.id("workflowRuns"),
    sourceSessionId: v.optional(v.string()),
    candidateRevision: v.optional(v.string()),
    pullRequestUrl: v.optional(v.string()),
    category: decisionCandidateCategoryValidator,
    proposedTarget: decisionCandidateTargetValidator,
    origin: v.union(v.literal("HUMAN"), v.literal("AGENT")),
    originActorId: v.string(),
    capturedBy: v.string(),
    trustedSource: v.boolean(),
    summary: v.string(),
    sourceReference: v.string(),
    contentDigest: v.string(),
    status: decisionCandidateStatusValidator,
    rationale: v.optional(v.string()),
    decisionReason: v.optional(v.string()),
    decidedBy: v.optional(v.string()),
    decidedAt: v.optional(v.number()),
    resultingArtifactType: v.optional(v.union(
      v.literal("SPEC_REVISION"), v.literal("PLAN_REVISION"),
      v.literal("WORK_ORDER_REVISION"), v.literal("ADR_DOCUMENTATION"),
    )),
    resultingArtifactId: v.optional(v.string()),
    idempotencyKey: v.string(),
    createdAt: v.number(),
    acceptanceAuthority: v.literal(false),
  })
    .index("by_idempotency", ["idempotencyKey"])
    .index("by_work_order_created", ["workOrderId", "createdAt"])
    .index("by_attempt_created", ["workflowRunId", "createdAt"])
    .index("by_project_status", ["projectId", "status"]),

  reviewJudgments: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    repositoryId: v.optional(v.id("workspaceRepositories")),
    missionId: v.optional(v.id("missions")),
    missionSpecRevisionId: v.optional(v.id("missionSpecRevisions")),
    missionPlanId: v.optional(v.id("missionPlans")),
    workOrderId: v.id("workOrders"),
    workOrderRevisionNumber: v.number(),
    workflowRunId: v.id("workflowRuns"),
    candidateRevision: v.optional(v.string()),
    pullRequestUrl: v.optional(v.string()),
    reviewPackageDigest: v.string(),
    action: reviewActionValidator,
    correctionCategory: v.optional(reviewCorrectionCategoryValidator),
    summary: v.string(),
    sourceReference: v.optional(v.string()),
    normalizedCorrection: v.optional(v.string()),
    actorId: v.string(),
    actorSource: v.union(v.literal("AUTHENTICATED"), v.literal("DEVELOPMENT_FALLBACK")),
    idempotencyKey: v.string(),
    recordedAt: v.number(),
    acceptanceAuthority: v.literal(false),
  })
    .index("by_idempotency", ["idempotencyKey"])
    .index("by_work_order_recorded", ["workOrderId", "recordedAt"])
    .index("by_attempt_recorded", ["workflowRunId", "recordedAt"])
    .index("by_project_action", ["projectId", "action"]),

  residualReviewAnalyses: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    repositoryId: v.optional(v.id("workspaceRepositories")),
    missionId: v.optional(v.id("missions")),
    workOrderId: v.id("workOrders"),
    workOrderRevisionNumber: v.number(),
    workflowRunId: v.id("workflowRuns"),
    verificationRunId: v.id("verificationRuns"),
    verificationSubjectId: v.string(),
    verificationSubjectDigest: v.string(),
    verificationPlanId: v.string(),
    verificationPlanDigest: v.string(),
    evidenceSetDigest: v.string(),
    sourceRevision: v.string(),
    candidateRevision: v.string(),
    contextDigest: v.string(),
    reviewerId: v.string(),
    executionActorId: v.string(),
    provider: v.string(),
    model: v.string(),
    promptVersion: v.string(),
    tokenUsage: v.optional(v.object({
      input: v.optional(v.number()), output: v.optional(v.number()),
      cached: v.optional(v.number()), total: v.optional(v.number()),
    })),
    estimatedCostUsd: v.optional(v.number()),
    findings: v.array(residualFindingValidator),
    idempotencyKey: v.string(),
    createdAt: v.number(),
    authority: v.literal("ADVISORY"),
    acceptanceAuthority: v.literal(false),
  })
    .index("by_idempotency", ["idempotencyKey"])
    .index("by_work_order_created", ["workOrderId", "createdAt"])
    .index("by_attempt_created", ["workflowRunId", "createdAt"]),

  runEvents: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    workOrderId: v.optional(v.id("workOrders")),
    workflowRunId: v.id("workflowRuns"),
    idempotencyKey: v.optional(v.string()),
    eventType: runEventType,
    workflowStep: v.optional(v.string()),
    sequenceNumber: v.number(),
    actor: v.optional(v.string()),
    agentId: v.optional(v.id("agents")),
    toolName: v.optional(v.string()),
    commandSummary: v.optional(v.string()),
    status: v.optional(v.string()),
    startedAt: v.optional(v.number()),
    endedAt: v.optional(v.number()),
    durationMs: v.optional(v.number()),
    retryNumber: v.optional(v.number()),
    verificationReceiptId: v.optional(v.id("verificationReceipts")),
    verificationRunId: v.optional(v.id("verificationRuns")),
    evidenceEnvelopeIds: v.optional(v.array(v.id("evidenceEnvelopes"))),
    evidenceArtifactIds: v.optional(v.array(v.id("runArtifacts"))),
    errorCategory: v.optional(v.string()),
    errorSummary: v.optional(v.string()),
    traceContext: v.optional(traceContextValidator),
    metadata: v.optional(v.any()),
  })
    .index("by_project", ["projectId"])
    .index("by_run", ["workflowRunId"])
    .index("by_run_sequence", ["workflowRunId", "sequenceNumber"])
    .index("by_work_order", ["workOrderId"])
    .index("by_receipt", ["verificationReceiptId"])
    .index("by_verification_run", ["verificationRunId"])
    .index("by_idempotency", ["idempotencyKey"]),

  runArtifacts: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    missionId: v.optional(v.id("missions")),
    workOrderId: v.optional(v.id("workOrders")),
    workflowRunId: v.id("workflowRuns"),
    idempotencyKey: v.optional(v.string()),
    artifactType: runArtifactType,
    name: v.string(),
    description: v.optional(v.string()),
    repositoryPath: v.optional(v.string()),
    externalLocation: v.optional(v.string()),
    contentHash: v.optional(v.string()),
    producer: v.optional(v.string()),
    verificationReceiptId: v.optional(v.id("verificationReceipts")),
    acceptanceCriterionId: v.optional(v.string()),
    producingEventId: v.optional(v.id("runEvents")),
    retentionPolicy: v.optional(v.string()),
    sensitivity: v.optional(v.string()),
    automationDesign: v.optional(automationDesignValidator),
    automationOutputSnapshot: v.optional(automationOutputSnapshotValidator),
    createdAt: v.number(),
    metadata: v.optional(v.any()),
  })
    .index("by_run", ["workflowRunId"])
    .index("by_mission", ["missionId"])
    .index("by_run_type", ["workflowRunId", "artifactType"])
    .index("by_receipt", ["verificationReceiptId"])
    .index("by_event", ["producingEventId"])
    .index("by_idempotency", ["idempotencyKey"]),

  // -------------------------------------------------------------------------
  // AGENTS
  // -------------------------------------------------------------------------
  agents: defineTable({
    // ARM: Tenant scope (optional, backfill later)
    tenantId: v.optional(v.id("tenants")),
    // Project scope
    projectId: v.optional(v.id("projects")),
    // Identity
    name: v.string(),
    emoji: v.optional(v.string()),
    role: agentRole,
    status: agentStatus,
    
    // Workspace
    workspacePath: v.string(),
    soulVersionHash: v.optional(v.string()),
    
    // Config
    allowedTaskTypes: v.array(v.string()),
    allowedTools: v.optional(v.array(v.string())),
    
    // Budgets (flat, not nested)
    budgetDaily: v.number(),
    budgetPerRun: v.number(),
    spendToday: v.number(),
    spendResetAt: v.optional(v.number()),
    
    // Spawn config
    canSpawn: v.boolean(),
    maxSubAgents: v.number(),
    parentAgentId: v.optional(v.id("agents")),
    configVersion: v.optional(v.number()),
    
    // State
    currentTaskId: v.optional(v.id("tasks")),
    lastHeartbeatAt: v.optional(v.number()),
    lastError: v.optional(v.string()),
    errorStreak: v.number(),
    
    // Metadata
    metadata: v.optional(v.any()),
  })
    .index("by_status", ["status"])
    .index("by_role", ["role"])
    .index("by_name", ["name"])
    .index("by_project", ["projectId"])
    .index("by_project_name", ["projectId", "name"])
    .index("by_project_status", ["projectId", "status"]),

  // -------------------------------------------------------------------------
  // TASKS
  // -------------------------------------------------------------------------
  tasks: defineTable({
    // ARM: Tenant scope (optional, backfill later)
    tenantId: v.optional(v.id("tenants")),
    // Project scope
    projectId: v.optional(v.id("projects")),
    
    // Idempotency
    idempotencyKey: v.optional(v.string()),
    
    // Human-readable identifier (e.g., "MC-042")
    identifier: v.optional(v.string()),
    
    // Goal alignment — traces this task back to a mission-level objective
    goalId: v.optional(v.id("goals")),
    
    // Core
    title: v.string(),
    description: v.optional(v.string()),
    type: taskType,
    status: taskStatus,
    // Canonical state age anchor. Optional until legacy records are classified.
    stateEnteredAt: v.optional(v.number()),
    priority: taskPriority,
    
    // Telegram thread reference
    threadRef: v.optional(v.object({
      chatId: v.string(),
      threadId: v.string(),
    })),
    
    // Assignment
    creatorAgentId: v.optional(v.id("agents")),
    assigneeIds: v.array(v.id("agents")),
    assigneeInstanceIds: v.optional(v.array(v.id("agentInstances"))),
    reviewerId: v.optional(v.id("agents")),
    
    // Hierarchy
    parentTaskId: v.optional(v.id("tasks")),
    // Canonical governed-delivery parent. Mission is derived through Work Order.
    workOrderId: v.optional(v.id("workOrders")),
    planningRepositorySha: v.optional(v.string()),
    
    // Work artifacts
    workPlan: v.optional(v.object({
      bullets: v.array(v.string()),
      estimatedCost: v.optional(v.number()),
      estimatedDuration: v.optional(v.string()),
    })),
    // AI planning Q&A (clarifying questions and answers before work plan)
    planningQa: v.optional(v.array(v.object({
      question: v.string(),
      answer: v.string(),
    }))),
    
    // Deliverable
    deliverable: v.optional(v.object({
      summary: v.optional(v.string()),
      content: v.optional(v.string()),
      artifactIds: v.optional(v.array(v.string())),
    })),
    
    // Review
    reviewChecklist: v.optional(v.object({
      type: v.string(),
      items: v.array(v.object({
        label: v.string(),
        checked: v.boolean(),
        note: v.optional(v.string()),
      })),
    })),
    reviewCycles: v.number(),
    review: v.optional(v.object({
      ownerId: v.optional(v.id("agents")),
      enteredAt: v.optional(v.number()),
      completedAt: v.optional(v.number()),
      result: v.optional(v.union(
        v.literal("APPROVED"),
        v.literal("CHANGES_REQUESTED"),
        v.literal("ESCALATED")
      )),
      reason: v.optional(v.string()),
      findings: v.optional(v.array(v.string())),
      findingsCount: v.optional(v.number()),
      resubmissionCount: v.number(),
      decidedBy: v.optional(v.string()),
      history: v.optional(v.array(v.object({
        result: v.union(
          v.literal("APPROVED"),
          v.literal("CHANGES_REQUESTED"),
          v.literal("ESCALATED")
        ),
        reason: v.optional(v.string()),
        findings: v.optional(v.array(v.string())),
        completedAt: v.number(),
        decidedBy: v.optional(v.string()),
      }))),
    })),
    
    // Cost tracking
    estimatedCost: v.optional(v.number()),
    actualCost: v.number(),
    budgetAllocated: v.optional(v.number()),
    budgetRemaining: v.optional(v.number()),
    
    // Timestamps
    dueAt: v.optional(v.number()),
    startedAt: v.optional(v.number()),
    submittedAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    
    // Scheduling (for calendar view)
    scheduledFor: v.optional(v.number()),
    recurrence: v.optional(v.object({
      frequency: v.union(
        v.literal("DAILY"),
        v.literal("WEEKLY"),
        v.literal("MONTHLY")
      ),
      interval: v.number(),
      daysOfWeek: v.optional(v.array(v.number())), // 0=Sun, 6=Sat
      endDate: v.optional(v.number()),
    })),
    
    // Labels
    labels: v.optional(v.array(v.string())),
    
    // Block reason
    blockedReason: v.optional(v.string()),
    blocker: v.optional(v.object({
      type: v.union(
        v.literal("TASK"),
        v.literal("EXTERNAL"),
        v.literal("POLICY"),
        v.literal("APPROVAL"),
        v.literal("CAPACITY"),
        v.literal("UNKNOWN")
      ),
      reason: v.string(),
      blockingTaskId: v.optional(v.id("tasks")),
      ownerRef: v.optional(v.string()),
      requiredAction: v.optional(v.string()),
      blockedSince: v.number(),
      escalationAt: v.optional(v.number()),
      resolvedAt: v.optional(v.number()),
      resolution: v.optional(v.union(
        v.literal("RESOLVED"),
        v.literal("WAIVED"),
        v.literal("REPLACED")
      )),
      resolutionReason: v.optional(v.string()),
      resolvedBy: v.optional(v.string()),
    })),

    // Redaction tracking
    redactedFields: v.optional(v.array(v.string())),
    
    // Provenance — where the task came from
    source: v.optional(v.union(
      v.literal("DASHBOARD"),
      v.literal("TELEGRAM"),
      v.literal("GITHUB"),
      v.literal("AGENT"),
      v.literal("API"),
      v.literal("TRELLO"),
      v.literal("SEED"),
      v.literal("MISSION_PROMPT"),
      v.literal("PRD_IMPORT")
    )),
    sourceRef: v.optional(v.string()),     // e.g. "jaydubya818/repo#42", telegram msg id
    createdBy: v.optional(v.union(
      v.literal("HUMAN"),
      v.literal("AGENT"),
      v.literal("SYSTEM")
    )),
    createdByRef: v.optional(v.string()),  // agent id or user email
    
    // Metadata
    metadata: v.optional(v.any()),
  })
    .index("by_status", ["status"])
    .index("by_type", ["type"])
    .index("by_priority", ["priority"])
    .index("by_idempotency", ["idempotencyKey"])
    .index("by_identifier", ["identifier"])
    .index("by_goal", ["goalId"])
    .index("by_source", ["source"])
    .index("by_project", ["projectId"])
    .index("by_project_status", ["projectId", "status"])
    .index("by_project_status_state_entered", ["projectId", "status", "stateEnteredAt"])
    .index("by_work_order", ["workOrderId"])
    .index("by_project_work_order", ["projectId", "workOrderId"])
    .index("by_project_work_order_status", ["projectId", "workOrderId", "status"]),

  // -------------------------------------------------------------------------
  // PRD DOCUMENTS (PRD Import Pipeline)
  // -------------------------------------------------------------------------
  prdDocuments: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    title: v.string(),
    content: v.string(),
    contentHash: v.optional(v.string()),
    taskCount: v.number(),
    parsedAt: v.number(),
    createdBy: v.optional(v.string()),
    metadata: v.optional(v.any()),
  })
    .index("by_project", ["projectId"])
    .index("by_content_hash", ["contentHash"])
    .index("by_tenant", ["tenantId"]),

  // -------------------------------------------------------------------------
  // TASK TRANSITIONS (Immutable Audit Log)
  // -------------------------------------------------------------------------
  taskTransitions: defineTable({
    // ARM: Tenant scope (optional, backfill later)
    tenantId: v.optional(v.id("tenants")),
    // Project scope (denormalized for efficient queries)
    projectId: v.optional(v.id("projects")),
    
    // Idempotency
    idempotencyKey: v.string(),
    
    // Reference
    taskId: v.id("tasks"),
    
    // Transition
    fromStatus: v.string(),
    toStatus: v.string(),
    
    // Actor (one of these should be set)
    actorType: actorType,
    actorAgentId: v.optional(v.id("agents")),
    actorUserId: v.optional(v.string()),
    
    // Validation
    validationResult: v.optional(v.object({
      valid: v.boolean(),
      errors: v.optional(v.array(v.object({
        field: v.string(),
        message: v.string(),
      }))),
    })),
    
    // Snapshot of artifacts at transition time
    artifactsSnapshot: v.optional(v.any()),
    
    // Context
    reason: v.optional(v.string()),
    sessionKey: v.optional(v.string()),
  })
    .index("by_task", ["taskId"])
    .index("by_idempotency", ["idempotencyKey"])
    .index("by_project", ["projectId"]),

  // -------------------------------------------------------------------------
  // TASK EVENTS (Canonical timeline stream)
  // -------------------------------------------------------------------------
  taskEvents: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    taskId: v.id("tasks"),
    eventType: v.union(
      v.literal("TASK_CREATED"),
      v.literal("TASK_LINKED_TO_WORK_ORDER"),
      v.literal("TASK_TRANSITION"),
      v.literal("POLICY_DECISION"),
      v.literal("APPROVAL_REQUESTED"),
      v.literal("APPROVAL_ESCALATED"),
      v.literal("APPROVAL_APPROVED"),
      v.literal("APPROVAL_DENIED"),
      v.literal("APPROVAL_EXPIRED"),
      v.literal("RUN_STARTED"),
      v.literal("RUN_COMPLETED"),
      v.literal("RUN_FAILED"),
      v.literal("TOOL_CALL"),
      v.literal("OPERATOR_CONTROL")
    ),
    actorType: actorType,
    actorId: v.optional(v.string()),
    relatedId: v.optional(v.string()),
    timestamp: v.number(),
    beforeState: v.optional(v.any()),
    afterState: v.optional(v.any()),
    metadata: v.optional(v.any()),
  })
    .index("by_task", ["taskId"])
    .index("by_project", ["projectId"])
    .index("by_project_task", ["projectId", "taskId"])
    .index("by_task_type", ["taskId", "eventType"]),

  // -------------------------------------------------------------------------
  // MESSAGES (Task Thread)
  // -------------------------------------------------------------------------
  messages: defineTable({
    // ARM: Tenant scope (optional, backfill later)
    tenantId: v.optional(v.id("tenants")),
    // Project scope (denormalized for efficient queries)
    projectId: v.optional(v.id("projects")),
    
    // Idempotency
    idempotencyKey: v.optional(v.string()),
    
    // Reference
    taskId: v.id("tasks"),
    
    // Author
    authorType: actorType,
    authorAgentId: v.optional(v.id("agents")),
    authorInstanceId: v.optional(v.id("agentInstances")),
    operatorId: v.optional(v.id("operators")),
    authorUserId: v.optional(v.string()),
    
    // Content
    type: messageType,
    content: v.string(),
    contentRedacted: v.optional(v.string()),
    
    // Attachments
    artifacts: v.optional(v.array(v.object({
      name: v.string(),
      type: v.string(),
      url: v.optional(v.string()),
      content: v.optional(v.string()),
    }))),
    
    // Mentions
    mentions: v.optional(v.array(v.string())),
    
    // Threading
    replyToId: v.optional(v.id("messages")),
    
    // Telegram thread reference
    threadRef: v.optional(v.string()),
    
    // Redaction
    redactedFields: v.optional(v.array(v.string())),
    
    // Metadata
    metadata: v.optional(v.any()),
  })
    .index("by_task", ["taskId"])
    .index("by_author_agent", ["authorAgentId"])
    .index("by_author_instance", ["authorInstanceId"])
    .index("by_idempotency", ["idempotencyKey"])
    .index("by_project", ["projectId"]),

  // -------------------------------------------------------------------------
  // RUNS (Agent Execution Turns)
  // -------------------------------------------------------------------------
  runs: defineTable({
    // ARM: Tenant scope (optional, backfill later)
    tenantId: v.optional(v.id("tenants")),
    // Project scope (denormalized for efficient queries)
    projectId: v.optional(v.id("projects")),
    
    // Idempotency
    idempotencyKey: v.string(),
    requestDigest: v.optional(v.string()),
    
    // References
    agentId: v.id("agents"),
    instanceId: v.optional(v.id("agentInstances")),
    versionId: v.optional(v.id("agentVersions")),
    templateId: v.optional(v.id("agentTemplates")),
    taskId: v.optional(v.id("tasks")),
    workflowRunId: v.optional(v.id("workflowRuns")),
    sessionKey: v.string(),
    
    // Timing
    startedAt: v.number(),
    endedAt: v.optional(v.number()),
    durationMs: v.optional(v.number()),
    
    // Model usage
    model: v.string(),
    inputTokens: v.number(),
    outputTokens: v.number(),
    cacheReadTokens: v.optional(v.number()),
    cacheWriteTokens: v.optional(v.number()),
    
    // Cost
    costUsd: v.number(),
    budgetAllocated: v.optional(v.number()),
    
    // Status
    status: v.union(
      v.literal("RUNNING"),
      v.literal("COMPLETED"),
      v.literal("FAILED"),
      v.literal("TIMEOUT")
    ),
    error: v.optional(v.string()),
    
    // Metadata
    metadata: v.optional(v.any()),
  })
    .index("by_agent", ["agentId"])
    .index("by_instance", ["instanceId"])
    .index("by_version", ["versionId"])
    .index("by_task", ["taskId"])
    .index("by_workflow_run", ["workflowRunId"])
    .index("by_session", ["sessionKey"])
    .index("by_idempotency", ["idempotencyKey"])
    .index("by_project", ["projectId"]),

  // -------------------------------------------------------------------------
  // TOOL CALLS
  // -------------------------------------------------------------------------
  toolCalls: defineTable({
    // ARM: Tenant scope (optional, backfill later)
    tenantId: v.optional(v.id("tenants")),
    // Project scope (denormalized for efficient queries)
    projectId: v.optional(v.id("projects")),
    
    // References
    runId: v.id("runs"),
    agentId: v.id("agents"),
    instanceId: v.optional(v.id("agentInstances")),
    versionId: v.optional(v.id("agentVersions")),
    taskId: v.optional(v.id("tasks")),
    
    // Tool info
    toolName: v.string(),
    toolVersion: v.optional(v.string()),
    
    // Risk
    riskLevel: riskLevel,
    policyResult: v.optional(v.object({
      decision: v.string(),
      reason: v.string(),
      approvalId: v.optional(v.string()),
    })),
    
    // I/O (redacted)
    inputPreview: v.optional(v.string()),
    outputPreview: v.optional(v.string()),
    inputHash: v.optional(v.string()),
    outputHash: v.optional(v.string()),
    
    // Execution
    startedAt: v.number(),
    endedAt: v.optional(v.number()),
    durationMs: v.optional(v.number()),
    
    // Status
    status: v.union(
      v.literal("PENDING"),
      v.literal("RUNNING"),
      v.literal("SUCCESS"),
      v.literal("FAILED"),
      v.literal("DENIED")
    ),
    error: v.optional(v.string()),
    retryCount: v.number(),
  })
    .index("by_run", ["runId"])
    .index("by_agent", ["agentId"])
    .index("by_instance", ["instanceId"])
    .index("by_task", ["taskId"])
    .index("by_risk", ["riskLevel"])
    .index("by_project", ["projectId"]),

  // -------------------------------------------------------------------------
  // APPROVALS
  // -------------------------------------------------------------------------
  approvals: defineTable({
    // ARM: Tenant scope (optional, backfill later)
    tenantId: v.optional(v.id("tenants")),
    // Project scope
    projectId: v.optional(v.id("projects")),
    
    // Idempotency
    idempotencyKey: v.optional(v.string()),
    
    // References
    taskId: v.optional(v.id("tasks")),
    toolCallId: v.optional(v.id("toolCalls")),
    requestorAgentId: v.id("agents"),
    
    // Request
    actionType: v.string(),
    actionSummary: v.string(),
    riskLevel: v.union(v.literal("YELLOW"), v.literal("RED")),
    actionPayload: v.optional(v.any()),
    estimatedCost: v.optional(v.number()),
    rollbackPlan: v.optional(v.string()),
    justification: v.string(),
    
    // Status
    status: v.union(
      v.literal("PENDING"),
      v.literal("ESCALATED"),
      v.literal("APPROVED"),
      v.literal("DENIED"),
      v.literal("EXPIRED"),
      v.literal("CANCELED")
    ),
    
    // Server-owned authenticated decision identity; legacy display IDs do not qualify.
    requestorOperatorId: v.optional(v.id("operators")),
    decidedByOperatorId: v.optional(v.id("operators")),
    firstDecisionOperatorId: v.optional(v.id("operators")),
    decisionIdentityVersion: v.optional(v.literal("authenticated-operator/v1")),
    // Decision
    decidedByAgentId: v.optional(v.id("agents")),
    decidedByUserId: v.optional(v.string()),
    decidedAt: v.optional(v.number()),
    decisionReason: v.optional(v.string()),
    firstDecisionByUserId: v.optional(v.string()),
    firstDecisionAt: v.optional(v.number()),
    firstDecisionReason: v.optional(v.string()),
    escalationLevel: v.optional(v.number()),
    escalatedAt: v.optional(v.number()),
    escalatedBy: v.optional(v.string()),
    escalationReason: v.optional(v.string()),
    requiredDecisionCount: v.optional(v.number()),
    decisionCount: v.optional(v.number()),
    
    // Expiration
    expiresAt: v.number(),
  })
    .index("by_status", ["status"])
    .index("by_task", ["taskId"])
    .index("by_requestor", ["requestorAgentId"])
    .index("by_project", ["projectId"])
    .index("by_project_status", ["projectId", "status"]),

  // -------------------------------------------------------------------------
  // ACTIVITIES (Audit Log)
  // -------------------------------------------------------------------------
  activities: defineTable({
    // ARM: Tenant scope (optional, backfill later)
    tenantId: v.optional(v.id("tenants")),
    // Project scope
    projectId: v.optional(v.id("projects")),
    
    // Actor
    actorType: actorType,
    actorId: v.optional(v.string()),
    
    // Action
    action: v.string(),
    description: v.string(),
    
    // Target
    targetType: v.optional(v.string()),
    targetId: v.optional(v.string()),
    
    // Context
    taskId: v.optional(v.id("tasks")),
    agentId: v.optional(v.id("agents")),
    
    // Data
    beforeState: v.optional(v.any()),
    afterState: v.optional(v.any()),
    metadata: v.optional(v.any()),
  })
    .index("by_task", ["taskId"])
    .index("by_agent", ["agentId"])
    .index("by_action", ["action"])
    .index("by_project", ["projectId"]),

  // -------------------------------------------------------------------------
  // ALERTS
  // -------------------------------------------------------------------------
  alerts: defineTable({
    // ARM: Tenant scope (optional, backfill later)
    tenantId: v.optional(v.id("tenants")),
    // Project scope
    projectId: v.optional(v.id("projects")),
    
    // Alert info
    severity: v.union(
      v.literal("INFO"),
      v.literal("WARNING"),
      v.literal("ERROR"),
      v.literal("CRITICAL")
    ),
    type: v.string(),
    title: v.string(),
    description: v.string(),
    
    // Context
    agentId: v.optional(v.id("agents")),
    taskId: v.optional(v.id("tasks")),
    runId: v.optional(v.id("runs")),
    qcRunId: v.optional(v.id("qcRuns")),
    
    // Status
    status: v.union(
      v.literal("OPEN"),
      v.literal("ACKNOWLEDGED"),
      v.literal("RESOLVED"),
      v.literal("IGNORED")
    ),
    acknowledgedBy: v.optional(v.string()),
    acknowledgedAt: v.optional(v.number()),
    resolvedAt: v.optional(v.number()),
    resolutionNote: v.optional(v.string()),
    
    // Metadata
    metadata: v.optional(v.any()),
  })
    .index("by_status", ["status"])
    .index("by_severity", ["severity"])
    .index("by_agent", ["agentId"])
    .index("by_task", ["taskId"])
    .index("by_project", ["projectId"]),

  // -------------------------------------------------------------------------
  // NOTIFICATIONS (@mentions, assignments — delivered to agents via heartbeat)
  // -------------------------------------------------------------------------
  notifications: defineTable({
    // ARM: Tenant scope (optional, backfill later)
    tenantId: v.optional(v.id("tenants")),
    // Project scope
    projectId: v.optional(v.id("projects")),
    
    agentId: v.id("agents"),
    type: v.union(
      v.literal("MENTION"),
      v.literal("TASK_ASSIGNED"),
      v.literal("TASK_TRANSITION"),
      v.literal("APPROVAL_REQUESTED"),
      v.literal("APPROVAL_DECIDED"),
      v.literal("SYSTEM")
    ),
    title: v.string(),
    body: v.optional(v.string()),
    taskId: v.optional(v.id("tasks")),
    messageId: v.optional(v.id("messages")),
    approvalId: v.optional(v.id("approvals")),
    fromAgentId: v.optional(v.id("agents")),
    fromUserId: v.optional(v.string()),
    readAt: v.optional(v.number()),
    metadata: v.optional(v.any()),
  })
    .index("by_agent", ["agentId"])
    .index("by_task", ["taskId"])
    .index("by_project", ["projectId"]),

  // -------------------------------------------------------------------------
  // THREAD SUBSCRIPTIONS (agents subscribed to task threads)
  // -------------------------------------------------------------------------
  threadSubscriptions: defineTable({
    // ARM: Tenant scope (optional, backfill later)
    tenantId: v.optional(v.id("tenants")),
    // Project scope
    projectId: v.optional(v.id("projects")),
    
    agentId: v.id("agents"),
    taskId: v.id("tasks"),
    subscribedAt: v.number(),
    metadata: v.optional(v.any()),
  })
    .index("by_agent", ["agentId"])
    .index("by_task", ["taskId"])
    .index("by_agent_task", ["agentId", "taskId"])
    .index("by_project", ["projectId"]),

  // -------------------------------------------------------------------------
  // SAVED VIEWS (operator filters/presets)
  // -------------------------------------------------------------------------
  savedViews: defineTable({
    projectId: v.id("projects"),
    ownerUserId: v.string(),
    name: v.string(),
    description: v.optional(v.string()),
    scope: v.union(
      v.literal("KANBAN"),
      v.literal("APPROVALS"),
      v.literal("AGENTS"),
      v.literal("SEARCH")
    ),
    filters: v.any(),
    isShared: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_owner", ["ownerUserId"])
    .index("by_project_owner", ["projectId", "ownerUserId"])
    .index("by_project_scope", ["projectId", "scope"]),

  // -------------------------------------------------------------------------
  // WATCH SUBSCRIPTIONS (user watchlist for entities)
  // -------------------------------------------------------------------------
  watchSubscriptions: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    userId: v.string(),
    entityType: v.union(
      v.literal("TASK"),
      v.literal("APPROVAL"),
      v.literal("AGENT"),
      v.literal("PROJECT")
    ),
    entityId: v.string(),
    createdAt: v.number(),
    metadata: v.optional(v.any()),
  })
    .index("by_user", ["userId"])
    .index("by_entity", ["entityType", "entityId"])
    .index("by_user_entity", ["userId", "entityType", "entityId"])
    .index("by_project", ["projectId"]),

  // -------------------------------------------------------------------------
  // OPERATOR CONTROLS (global/project execution mode)
  // -------------------------------------------------------------------------
  operatorControls: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    mode: v.union(
      v.literal("NORMAL"),
      v.literal("PAUSED"),
      v.literal("DRAINING"),
      v.literal("KILLED"),
      v.literal("QUARANTINED")
    ),
    continuousSchedulingEnabled: v.optional(v.boolean()),
    dailyBudgetUsd: v.optional(v.number()),
    perRunBudgetUsd: v.optional(v.number()),
    maxConcurrentRuns: v.optional(v.number()),
    leaseDurationMs: v.optional(v.number()),
    staleRecoveryLimit: v.optional(v.number()),
    reason: v.optional(v.string()),
    updatedBy: v.string(),
    updatedAt: v.number(),
    metadata: v.optional(v.any()),
  })
    .index("by_project", ["projectId"])
    .index("by_project_mode", ["projectId", "mode"])
    .index("by_updated_at", ["updatedAt"]),

  // -------------------------------------------------------------------------
  // AGENT DOCUMENTS (WORKING.md, daily notes, session memory)
  // -------------------------------------------------------------------------
  agentDocuments: defineTable({
    // ARM: Tenant scope (optional, backfill later)
    tenantId: v.optional(v.id("tenants")),
    // Project scope
    projectId: v.optional(v.id("projects")),
    
    agentId: v.id("agents"),
    type: v.union(
      v.literal("WORKING_MD"),
      v.literal("DAILY_NOTE"),
      v.literal("SESSION_MEMORY")
    ),
    content: v.string(),
    updatedAt: v.number(),
    metadata: v.optional(v.any()),
  })
    .index("by_agent", ["agentId"])
    .index("by_agent_type", ["agentId", "type"])
    .index("by_project", ["projectId"]),

  // -------------------------------------------------------------------------
  // EXECUTION REQUESTS (Multi-Executor Routing)
  // -------------------------------------------------------------------------
  executionRequests: defineTable({
    // ARM: Tenant scope (optional, backfill later)
    tenantId: v.optional(v.id("tenants")),
    // Project scope
    projectId: v.optional(v.id("projects")),
    
    // References
    taskId: v.optional(v.id("tasks")),
    requestedBy: v.id("agents"),
    assignedTo: v.optional(v.string()), // Executor identifier
    
    // Request details
    type: v.union(
      v.literal("CODE_CHANGE"),
      v.literal("RESEARCH"),
      v.literal("CONTENT"),
      v.literal("EMAIL"),
      v.literal("SOCIAL"),
      v.literal("OPS")
    ),
    executor: v.union(
      v.literal("CURSOR"),
      v.literal("CLAUDE_CODE"),
      v.literal("OPENCLAW_AGENT")
    ),
    
    // Status
    status: v.union(
      v.literal("PENDING"),
      v.literal("ASSIGNED"),
      v.literal("IN_PROGRESS"),
      v.literal("COMPLETED"),
      v.literal("FAILED")
    ),
    
    // Payload and result
    payload: v.any(),
    result: v.optional(v.any()),
    
    // Timestamps
    requestedAt: v.number(),
    assignedAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    
    // Metadata
    metadata: v.optional(v.any()),
  })
    .index("by_status", ["status"])
    .index("by_project", ["projectId"])
    .index("by_task", ["taskId"])
    .index("by_executor", ["executor"])
    .index("by_project_status", ["projectId", "status"]),

  // -------------------------------------------------------------------------
  // POLICIES
  // -------------------------------------------------------------------------
  policies: defineTable({
    // ARM: Tenant scope (optional, backfill later)
    tenantId: v.optional(v.id("tenants")),
    // Project scope (optional: null = global policy)
    projectId: v.optional(v.id("projects")),
    
    version: v.number(),
    name: v.string(),
    scopeType: v.union(
      v.literal("GLOBAL"),
      v.literal("AGENT"),
      v.literal("TASK_TYPE")
    ),
    scopeId: v.optional(v.string()),
    
    // Rules
    rules: v.any(),
    toolRiskMap: v.optional(v.any()),
    shellAllowlist: v.optional(v.array(v.string())),
    shellBlocklist: v.optional(v.array(v.string())),
    fileReadPaths: v.optional(v.array(v.string())),
    fileWritePaths: v.optional(v.array(v.string())),
    networkAllowlist: v.optional(v.array(v.string())),
    budgetDefaults: v.optional(v.any()),
    spawnLimits: v.optional(v.any()),
    loopThresholds: v.optional(v.any()),
    
    // Status
    active: v.boolean(),
    createdBy: v.optional(v.string()),
    notes: v.optional(v.string()),
  })
    .index("by_active", ["active"])
    .index("by_name", ["name"])
    .index("by_project", ["projectId"])
    .index("by_project_active", ["projectId", "active"]),
  
  // ============================================================================
  // WEBHOOKS
  // ============================================================================
  
  webhooks: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    
    name: v.string(),
    url: v.string(),
    secret: v.string(), // For HMAC signature
    
    // Events to subscribe to
    events: v.array(v.string()),
    
    // Filters
    filters: v.optional(v.object({
      taskTypes: v.optional(v.array(v.string())),
      agentIds: v.optional(v.array(v.id("agents"))),
      statuses: v.optional(v.array(v.string())),
    })),
    
    // Status
    active: v.boolean(),
    
    // Stats
    deliveryCount: v.number(),
    failureCount: v.number(),
    lastDeliveryAt: v.optional(v.number()),
    lastFailureAt: v.optional(v.number()),
    
    createdBy: v.optional(v.string()),
  })
    .index("by_project", ["projectId"])
    .index("by_active", ["active"])
    .index("by_project_active", ["projectId", "active"]),
  
  webhookDeliveries: defineTable({
    webhookId: v.id("webhooks"),
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    
    event: v.string(),
    payload: v.any(),
    
    // Delivery
    url: v.string(),
    status: v.union(
      v.literal("PENDING"),
      v.literal("DELIVERED"),
      v.literal("FAILED"),
      v.literal("RETRYING")
    ),
    
    attempts: v.number(),
    maxAttempts: v.number(),
    nextRetryAt: v.optional(v.number()),
    
    // Response
    responseStatus: v.optional(v.number()),
    responseBody: v.optional(v.string()),
    error: v.optional(v.string()),
    
    deliveredAt: v.optional(v.number()),
  })
    .index("by_webhook", ["webhookId"])
    .index("by_status", ["status"])
    .index("by_next_retry", ["nextRetryAt"]),
  
  // ============================================================================
  // PEER REVIEWS
  // ============================================================================
  
  reviews: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    taskId: v.id("tasks"),
    
    // Review metadata
    type: reviewType,
    status: reviewStatus,
    
    // Reviewer
    reviewerAgentId: v.optional(v.id("agents")),
    reviewerUserId: v.optional(v.string()),
    
    // Target (what's being reviewed)
    targetType: v.union(
      v.literal("TASK"),
      v.literal("DELIVERABLE"),
      v.literal("ARTIFACT"),
      v.literal("CODE_CHANGE")
    ),
    targetId: v.optional(v.string()),
    
    // Review content
    summary: v.string(),
    details: v.optional(v.string()),
    score: v.optional(v.number()), // 1-10 for PRAISE
    severity: v.optional(v.union(
      v.literal("MINOR"),
      v.literal("MAJOR"),
      v.literal("CRITICAL")
    )), // For REFUTE
    
    // For CHANGESET type
    changeset: v.optional(v.object({
      files: v.array(v.object({
        path: v.string(),
        action: v.union(v.literal("ADD"), v.literal("MODIFY"), v.literal("DELETE")),
        diff: v.optional(v.string()),
      })),
      description: v.string(),
    })),
    
    // Response/resolution
    responseBy: v.optional(v.id("agents")),
    responseText: v.optional(v.string()),
    resolvedAt: v.optional(v.number()),
    
    // Metadata
    metadata: v.optional(v.any()),
  })
    .index("by_project", ["projectId"])
    .index("by_task", ["taskId"])
    .index("by_status", ["status"])
    .index("by_type", ["type"])
    .index("by_reviewer", ["reviewerAgentId"])
    .index("by_task_status", ["taskId", "status"]),

  // -------------------------------------------------------------------------
  // TASK DEPENDENCIES (DAG edges for coordinator decomposition)
  // -------------------------------------------------------------------------
  taskDependencies: defineTable({
    parentTaskId: v.id("tasks"),
    taskId: v.id("tasks"),        // The task that has the dependency
    dependsOnTaskId: v.id("tasks"), // The task it depends on
  })
    .index("by_parent", ["parentTaskId"])
    .index("by_task", ["taskId"])
    .index("by_depends_on", ["dependsOnTaskId"]),

  // -------------------------------------------------------------------------
  // TASK RELATIONS (blocks, blocked_by, related, duplicate)
  // Richer than taskDependencies — captures semantic relationship types.
  // -------------------------------------------------------------------------
  taskRelations: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    sourceTaskId: v.id("tasks"),
    targetTaskId: v.id("tasks"),
    relationType: v.union(
      v.literal("BLOCKS"),
      v.literal("BLOCKED_BY"),
      v.literal("RELATED"),
      v.literal("DUPLICATE")
    ),
    createdBy: v.optional(v.string()),
    createdAt: v.number(),
    metadata: v.optional(v.any()),
  })
    .index("by_source", ["sourceTaskId"])
    .index("by_target", ["targetTaskId"])
    .index("by_source_type", ["sourceTaskId", "relationType"])
    .index("by_project", ["projectId"]),

  // -------------------------------------------------------------------------
  // GOALS (Hierarchical Goal Alignment — company > team > agent > task)
  // Every task should trace back to a goal. Goals form a tree.
  // -------------------------------------------------------------------------
  goals: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    
    // Identity
    title: v.string(),
    description: v.optional(v.string()),
    
    // Hierarchy
    level: v.union(
      v.literal("COMPANY"),
      v.literal("TEAM"),
      v.literal("AGENT"),
      v.literal("TASK")
    ),
    parentGoalId: v.optional(v.id("goals")),
    
    // Ownership
    ownerAgentId: v.optional(v.id("agents")),
    ownerUserId: v.optional(v.string()),
    
    // Status
    status: v.union(
      v.literal("PLANNED"),
      v.literal("ACTIVE"),
      v.literal("ACHIEVED"),
      v.literal("CANCELLED")
    ),
    
    // Progress
    progressPct: v.optional(v.number()),
    
    // Timing
    targetDate: v.optional(v.number()),
    achievedAt: v.optional(v.number()),
    
    // Metadata
    metadata: v.optional(v.any()),
  })
    .index("by_project", ["projectId"])
    .index("by_project_level", ["projectId", "level"])
    .index("by_parent", ["parentGoalId"])
    .index("by_status", ["status"])
    .index("by_owner_agent", ["ownerAgentId"]),

  // -------------------------------------------------------------------------
  // COST EVENTS (Granular per-LLM-call cost tracking)
  // Each event is one API call. Rollups are computed at read time.
  // -------------------------------------------------------------------------
  costEvents: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    
    // Attribution
    agentId: v.id("agents"),
    taskId: v.optional(v.id("tasks")),
    goalId: v.optional(v.id("goals")),
    runId: v.optional(v.id("runs")),
    
    // Provider details
    provider: v.string(),   // "anthropic", "openai", "google", etc.
    model: v.string(),      // "claude-sonnet-4-20250514", "gpt-4o", etc.
    
    // Token usage
    inputTokens: v.number(),
    outputTokens: v.number(),
    cacheReadTokens: v.optional(v.number()),
    cacheWriteTokens: v.optional(v.number()),
    
    // Cost
    costCents: v.number(),  // Integer cents for precision
    
    // Timing
    occurredAt: v.number(),
    
    // Optional billing code for cost attribution
    billingCode: v.optional(v.string()),
    
    // Metadata
    metadata: v.optional(v.any()),
  })
    .index("by_project", ["projectId"])
    .index("by_agent", ["agentId"])
    .index("by_task", ["taskId"])
    .index("by_goal", ["goalId"])
    .index("by_run", ["runId"])
    .index("by_project_occurred", ["projectId", "occurredAt"])
    .index("by_agent_occurred", ["agentId", "occurredAt"]),

  // Durable accounting for the bounded Fab conversational provider route.
  fabChatBudgets: defineTable({
    tenantId: v.optional(v.id("tenants")),
    scopeKey: v.string(),
    hardLimitNanoUsd: v.number(),
    reservedNanoUsd: v.number(),
    spentNanoUsd: v.number(),
    updatedAt: v.number(),
  }).index("by_scope", ["scopeKey"]),

  // Private, per-operator Fab preferences and durable personal context.
  fabOperatorProfiles: defineTable({
    tenantId: v.id("tenants"),
    actorId: v.string(),
    communicationStyle: v.union(v.literal("CONCISE"), v.literal("DETAILED"), v.literal("EXECUTIVE")),
    proactiveEnabled: v.boolean(),
    notifyCritical: v.boolean(),
    notifyFailures: v.boolean(),
    costThresholdUsd: v.number(),
    preferences: v.string(),
    memory: v.string(),
    lastReviewedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_tenant_actor", ["tenantId", "actorId"]),

  fabChatUsageReceipts: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    threadId: v.optional(v.id("telegraphThreads")),
    idempotencyKey: v.string(),
    provider: v.literal("openrouter"),
    routeClass: v.union(v.literal("ROUTINE"), v.literal("ARCHITECT")),
    model: v.string(),
    routeDigest: v.string(),
    endpoint: v.string(),
    responseId: v.optional(v.string()),
    upstreamProvider: v.optional(v.string()),
    inputTokens: v.number(),
    outputTokens: v.number(),
    costNanoUsd: v.number(),
    costClassification: v.union(v.literal("ACTUAL"), v.literal("ZERO"), v.literal("UNCONFIRMED")),
    latencyMs: v.number(),
    status: v.union(v.literal("PENDING"), v.literal("SUCCEEDED"), v.literal("FAILED")),
    errorCode: v.optional(v.string()),
    contextDigest: v.optional(v.string()),
    contextClasses: v.optional(v.array(v.string())),
    createdAt: v.number(),
  })
    .index("by_project_created", ["projectId", "createdAt"])
    .index("by_project_idempotency", ["projectId", "idempotencyKey"])
    .index("by_idempotency", ["idempotencyKey"]),

  // -------------------------------------------------------------------------
  // GOVERNED INFERENCE + OUTCOME ECONOMICS
  // Append-only accounting records. Legacy costEvents remain readable but do
  // not satisfy the governed inference contract.
  // -------------------------------------------------------------------------
  inferencePriceBooks: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    priceBookKey: v.string(),
    version: v.number(),
    currency: v.literal("USD"),
    sourceKind: v.union(v.literal("PROVIDER_PUBLISHED"), v.literal("OPERATOR_APPROVED")),
    sourceReference: v.string(),
    sourceDigest: v.string(),
    effectiveFrom: v.number(),
    effectiveUntil: v.optional(v.number()),
    rates: v.array(v.object({
      routeDigest: v.string(),
      inputMicrousdPerMillionTokens: v.number(),
      outputMicrousdPerMillionTokens: v.number(),
      cacheReadMicrousdPerMillionTokens: v.optional(v.number()),
      cacheWriteMicrousdPerMillionTokens: v.optional(v.number()),
      reasoningMicrousdPerMillionTokens: v.optional(v.number()),
      batchMultiplierBps: v.optional(v.number()),
      serviceTier: v.optional(v.string()),
    })),
    immutableSnapshot: v.any(),
    priceBookDigest: v.string(),
    state: v.union(v.literal("DRAFT"), v.literal("ACTIVE"), v.literal("RETIRED")),
    registrationIdempotencyKey: v.string(),
    createdBy: v.string(),
    createdAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_key_version", ["projectId", "priceBookKey", "version"])
    .index("by_registration", ["projectId", "registrationIdempotencyKey"]),

  inferenceReservations: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    workOrderId: v.id("workOrders"),
    taskId: v.id("tasks"),
    workflowRunId: v.id("workflowRuns"),
    logicalRequestKey: v.string(),
    executionProfileId: v.id("factoryExecutionProfiles"),
    executionProfileDigest: v.string(),
    primaryRoute: inferenceRouteValidator,
    allowedFallbacks: v.array(inferenceRouteValidator),
    maxPhysicalCalls: v.number(),
    maxInputTokens: v.number(),
    maxOutputTokens: v.number(),
    maxCacheReadTokens: v.number(),
    maxCacheWriteTokens: v.number(),
    maxReasoningTokens: v.number(),
    maxCostMicrousd: v.number(),
    currency: v.literal("USD"),
    deadlineAt: v.number(),
    priceBookId: v.id("inferencePriceBooks"),
    priceBookDigest: v.string(),
    policyDigest: v.string(),
    leaseId: v.string(),
    leaseExpiresAt: v.number(),
    immutableSnapshot: v.any(),
    reservationDigest: v.string(),
    state: v.union(v.literal("ACTIVE"), v.literal("EXHAUSTED"), v.literal("EXPIRED"), v.literal("CANCELLED")),
    registrationIdempotencyKey: v.string(),
    createdBy: v.string(),
    createdAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_attempt", ["workflowRunId"])
    .index("by_logical_request", ["projectId", "logicalRequestKey"])
    .index("by_work_order", ["workOrderId"])
    .index("by_registration", ["projectId", "registrationIdempotencyKey"]),

  inferencePhysicalIntents: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    workflowRunId: v.id("workflowRuns"),
    reservationId: v.id("inferenceReservations"),
    logicalRequestKey: v.string(),
    physicalOrdinal: v.number(),
    retryOfIntentId: v.optional(v.id("inferencePhysicalIntents")),
    route: inferenceRouteValidator,
    requestDigest: v.string(),
    intentDigest: v.string(),
    immutableSnapshot: v.optional(v.any()),
    state: v.union(v.literal("PERSISTED"), v.literal("CLAIMED"), v.literal("CANCELLED"), v.literal("RECEIPTED"), v.literal("AMBIGUOUS")),
    claimId: v.optional(v.string()),
    claimedAt: v.optional(v.number()),
    dispatchAllowance: v.optional(v.any()),
    createdAt: v.number(),
  })
    .index("by_reservation", ["reservationId"])
    .index("by_logical_request", ["projectId", "logicalRequestKey"])
    .index("by_attempt", ["workflowRunId"])
    .index("by_claim", ["claimId"]),

  inferencePhysicalReceipts: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    workflowRunId: v.id("workflowRuns"),
    reservationId: v.id("inferenceReservations"),
    reservationDigest: v.string(),
    executionProfileId: v.id("factoryExecutionProfiles"),
    executionProfileDigest: v.string(),
    policyDigest: v.string(),
    intentId: v.id("inferencePhysicalIntents"),
    logicalRequestKey: v.string(),
    physicalOrdinal: v.number(),
    route: inferenceRouteValidator,
    resolvedProvider: v.optional(v.string()),
    resolvedModelId: v.optional(v.string()),
    providerRequestId: v.optional(v.string()),
    providerBillingId: v.optional(v.string()),
    delivery: v.union(v.literal("DELIVERED"), v.literal("NOT_DELIVERED"), v.literal("UNKNOWN")),
    status: v.union(v.literal("SUCCEEDED"), v.literal("FAILED"), v.literal("CANCELLED"), v.literal("TIMED_OUT"), v.literal("UNKNOWN")),
    usage: v.object({
      inputTokens: v.optional(v.number()),
      outputTokens: v.optional(v.number()),
      cacheReadTokens: v.optional(v.number()),
      cacheWriteTokens: v.optional(v.number()),
      reasoningTokens: v.optional(v.number()),
    }),
    usageCompleteness: inferenceCompletenessValidator,
    costMicrousd: v.optional(v.number()),
    costCompleteness: inferenceCompletenessValidator,
    costClassification: v.optional(v.union(v.literal("ESTIMATED"), v.literal("UNKNOWN"))),
    violationCodes: v.optional(v.array(v.string())),
    priceBookId: v.id("inferencePriceBooks"),
    priceBookDigest: v.string(),
    responseDigest: v.optional(v.string()),
    failureCode: v.optional(v.string()),
    startedAt: v.number(),
    completedAt: v.number(),
    receiptDigest: v.string(),
    immutableSnapshot: v.optional(v.any()),
  })
    .index("by_intent", ["intentId"])
    .index("by_reservation", ["reservationId"])
    .index("by_attempt", ["workflowRunId"])
    .index("by_provider_request", ["projectId", "providerRequestId"]),

  inferenceReconciliations: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    workflowRunId: v.id("workflowRuns"),
    receiptId: v.id("inferencePhysicalReceipts"),
    providerEventId: v.string(),
    providerRequestId: v.string(),
    providerBillingId: v.optional(v.string()),
    observedUsage: v.optional(v.any()),
    observedCostMicrousd: v.optional(v.number()),
    completeness: inferenceCompletenessValidator,
    sourceDigest: v.string(),
    reconciliationDigest: v.string(),
    reconciledBy: v.string(),
    reconciledAt: v.number(),
  })
    .index("by_receipt", ["receiptId"])
    .index("by_attempt", ["workflowRunId"])
    .index("by_provider_event", ["projectId", "providerEventId"])
    .index("by_provider_request", ["projectId", "providerRequestId"]),

  factoryOutcomeEvents: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    workOrderId: v.id("workOrders"),
    workflowRunId: v.id("workflowRuns"),
    stage: factoryOutcomeStageValidator,
    sourceType: v.string(),
    sourceId: v.string(),
    sourceDigest: v.string(),
    occurredAt: v.number(),
    recordedAt: v.number(),
    eventDigest: v.string(),
    recordedBy: v.string(),
  })
    .index("by_attempt", ["workflowRunId"])
    .index("by_work_order", ["workOrderId"])
    .index("by_source", ["projectId", "sourceType", "sourceId"]),

  factoryOutcomeProjections: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    workOrderId: v.id("workOrders"),
    workflowRunId: v.id("workflowRuns"),
    routeDigest: v.string(),
    formulaVersion: v.union(v.literal("accepted-outcome-economics/v1"), v.literal("accepted-outcome-economics/v2")),
    cohortDigest: v.string(),
    outcome: v.union(v.literal("ACCEPTED"), v.literal("REJECTED"), v.literal("ABANDONED"), v.literal("IN_PROGRESS")),
    stages: v.any(),
    receiptIds: v.array(v.id("inferencePhysicalReceipts")),
    reconciliationIds: v.array(v.id("inferenceReconciliations")),
    physicalCallCount: v.number(),
    knownCostMicrousd: v.optional(v.number()),
    totalCostMicrousd: v.optional(v.number()),
    costCoverage: v.number(),
    costCompleteness: inferenceCompletenessValidator,
    freshnessAt: v.number(),
    confidence: v.union(v.literal("HIGH"), v.literal("LOW"), v.literal("NONE")),
    lineageDigest: v.string(),
    projectionDigest: v.string(),
    immutableSnapshot: v.optional(v.any()),
    createdBy: v.string(),
    createdAt: v.number(),
  })
    .index("by_attempt", ["workflowRunId"])
    .index("by_route", ["projectId", "routeDigest"])
    .index("by_work_order", ["workOrderId"]),

  inferenceRouteComparisons: defineTable({
    missionIds: v.optional(v.array(v.id("missions"))),
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    leftRouteDigest: v.string(),
    rightRouteDigest: v.string(),
    cohortDigest: v.string(),
    formulaVersion: v.union(v.literal("accepted-outcome-economics/v1"), v.literal("accepted-outcome-economics/v2")),
    minimumSampleSize: v.number(),
    maximumAgeMs: v.number(),
    leftSummary: v.any(),
    rightSummary: v.any(),
    status: v.union(v.literal("NO_GO"), v.literal("ADVISORY_ONLY")),
    advisoryWinnerRouteDigest: v.optional(v.string()),
    blockers: v.array(v.string()),
    automaticPromotionAuthorized: v.literal(false),
    comparisonDigest: v.string(),
    createdBy: v.string(),
    createdAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_cohort", ["projectId", "cohortDigest"]),

  // -------------------------------------------------------------------------
  // AGENT PERFORMANCE (Learning System — Aggregated Metrics)
  // -------------------------------------------------------------------------
  agentPerformance: defineTable({
    sourceTaskIds: v.optional(v.array(v.id("tasks"))),
    tenantId: v.optional(v.id("tenants")),
    agentId: v.id("agents"),
    projectId: v.optional(v.id("projects")),
    taskType: v.string(),
    successCount: v.number(),
    failureCount: v.number(),
    avgCompletionTimeMs: v.number(),
    avgCostUsd: v.number(),
    totalTasksCompleted: v.number(),
    lastUpdatedAt: v.number(),
  })
    .index("by_agent", ["agentId"])
    .index("by_agent_type", ["agentId", "taskType"])
    .index("by_project", ["projectId"]),

  // -------------------------------------------------------------------------
  // AGENT PATTERNS (Learning System — Discovered Strengths/Weaknesses)
  // -------------------------------------------------------------------------
  agentPatterns: defineTable({
    tenantId: v.optional(v.id("tenants")),
    agentId: v.id("agents"),
    projectId: v.optional(v.id("projects")),
    pattern: v.string(),
    confidence: v.number(),
    evidence: v.array(v.string()),
    discoveredAt: v.number(),
    lastSeenAt: v.number(),
    metadata: v.optional(v.any()),
  })
    .index("by_agent", ["agentId"])
    .index("by_agent_pattern", ["agentId", "pattern"])
    .index("by_project", ["projectId"]),

  // -------------------------------------------------------------------------
  // ORG MEMBERS (Human Team Members + Org Chart + RBAC)
  // -------------------------------------------------------------------------
  orgMembers: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    operatorId: v.optional(v.id("operators")),
    
    // Identity
    name: v.string(),
    email: v.optional(v.string()),
    role: v.string(), // e.g., "CEO", "CSO", "Engineer"
    title: v.optional(v.string()),
    avatar: v.optional(v.string()),
    
    // Org hierarchy
    parentMemberId: v.optional(v.id("orgMembers")),
    level: v.number(), // 0 = top level (CEO), 1 = reports to CEO, etc.
    
    // Responsibilities
    responsibilities: v.optional(v.array(v.string())),
    
    // ---- RBAC (Role-Based Access Control) ----
    
    // System-wide role: determines base permissions
    systemRole: v.optional(v.union(
      v.literal("OWNER"),       // Full access to everything
      v.literal("ADMIN"),       // Manage users, all projects
      v.literal("MANAGER"),     // Manage assigned projects
      v.literal("MEMBER"),      // Edit access to assigned projects
      v.literal("VIEWER")       // Read-only access
    )),
    
    // Per-project access: overrides systemRole for specific projects
    // Array of { projectId, accessLevel } pairs
    projectAccess: v.optional(v.array(v.object({
      projectId: v.id("projects"),
      accessLevel: v.union(
        v.literal("ADMIN"),     // Full control of this project
        v.literal("EDIT"),      // Can create/edit tasks, manage agents
        v.literal("VIEW")       // Read-only access to this project
      ),
    }))),
    
    // Granular permissions (override systemRole for fine-tuning)
    permissions: v.optional(v.array(v.string())),
    // Available permissions:
    // "tasks.create", "tasks.edit", "tasks.delete", "tasks.assign"
    // "agents.view", "agents.manage", "agents.configure"
    // "approvals.view", "approvals.decide"
    // "budget.view", "budget.manage"
    // "people.view", "people.manage", "people.invite"
    // "projects.create", "projects.edit", "projects.delete"
    // "policies.view", "policies.manage"
    // "settings.manage"
    
    // Status
    active: v.boolean(),
    
    // Invite tracking
    invitedAt: v.optional(v.number()),
    invitedBy: v.optional(v.id("orgMembers")),
    lastLoginAt: v.optional(v.number()),
    
    // Metadata
    metadata: v.optional(v.any()),
  })
    .index("by_project", ["projectId"])
    .index("by_parent", ["parentMemberId"])
    .index("by_level", ["level"])
    .index("by_email", ["email"])
    .index("by_operator", ["operatorId"])
    .index("by_tenant_operator", ["tenantId", "operatorId"])
    // NOTE: systemRole is optional — queries using this index should filter
    // for defined values (e.g., .filter(q => q.neq(q.field("systemRole"), undefined)))
    // to exclude records where systemRole is not set.
    .index("by_system_role", ["systemRole"]),
};

export const schemaTablesPartTwo = {

  // -------------------------------------------------------------------------
  // SOFTWARE FACTORY OPERATING STRUCTURE
  // -------------------------------------------------------------------------
  scrumTeams: defineTable({
    tenantId: v.id("tenants"),
    projectId: v.id("projects"),
    name: v.string(),
    slug: v.string(),
    purpose: v.optional(v.string()),
    leadMemberId: v.optional(v.id("orgMembers")),
    capacityPolicy: v.optional(v.object({
      maxActiveMissionsPerMember: v.number(),
      maxConcurrentRuns: v.number(),
      reviewReservePct: v.number(),
    })),
    status: v.union(v.literal("ACTIVE"), v.literal("PAUSED"), v.literal("ARCHIVED")),
    fixtureKey: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    createdBy: v.optional(v.id("operators")),
    updatedBy: v.optional(v.id("operators")),
  })
    .index("by_tenant", ["tenantId"])
    .index("by_project", ["projectId"])
    .index("by_project_slug", ["projectId", "slug"])
    .index("by_project_status", ["projectId", "status"])
    .index("by_fixture", ["fixtureKey"]),

  teamMemberships: defineTable({
    tenantId: v.id("tenants"),
    projectId: v.id("projects"),
    teamId: v.id("scrumTeams"),
    memberId: v.id("orgMembers"),
    operatorId: v.optional(v.id("operators")),
    role: v.union(
      v.literal("LEAD"),
      v.literal("DEVELOPER"),
      v.literal("QA"),
      v.literal("PM"),
      v.literal("VIEWER"),
    ),
    activeFrom: v.number(),
    activeUntil: v.optional(v.number()),
    capacityAllocationPct: v.optional(v.number()),
    active: v.boolean(),
    fixtureKey: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    createdBy: v.optional(v.id("operators")),
    updatedBy: v.optional(v.id("operators")),
  })
    .index("by_team", ["teamId"])
    .index("by_member", ["memberId"])
    .index("by_operator", ["operatorId"])
    .index("by_project", ["projectId"])
    .index("by_team_member", ["teamId", "memberId"])
    .index("by_fixture", ["fixtureKey"]),

  missionAssignments: defineTable({
    operatorId: v.optional(v.id("operators")),
    tenantId: v.id("tenants"),
    projectId: v.id("projects"),
    missionId: v.id("missions"),
    memberId: v.id("orgMembers"),
    teamId: v.id("scrumTeams"),
    role: v.union(
      v.literal("OWNER"),
      v.literal("CONTRIBUTOR"),
      v.literal("REVIEWER"),
      v.literal("STAKEHOLDER"),
    ),
    capacityAllocationPct: v.optional(v.number()),
    activeFrom: v.number(),
    activeUntil: v.optional(v.number()),
    active: v.boolean(),
    fixtureKey: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    createdBy: v.optional(v.id("operators")),
    updatedBy: v.optional(v.id("operators")),
  })
    .index("by_mission", ["missionId"])
    .index("by_member", ["memberId"])
    .index("by_team", ["teamId"])
    .index("by_project", ["projectId"])
    .index("by_mission_role", ["missionId", "role"])
    .index("by_member_active", ["memberId", "active"])
    .index("by_fixture", ["fixtureKey"]),

  attentionStates: defineTable({
    tenantId: v.id("tenants"),
    projectId: v.id("projects"),
    correlationKey: v.string(),
    state: v.union(v.literal("OPEN"), v.literal("SNOOZED"), v.literal("RESOLVED")),
    snoozedUntil: v.optional(v.number()),
    resolutionNote: v.optional(v.string()),
    updatedAt: v.number(),
    updatedBy: v.optional(v.id("operators")),
  })
    .index("by_project", ["projectId"])
    .index("by_project_key", ["projectId", "correlationKey"])
    .index("by_project_state", ["projectId", "state"]),

  scopeEnforcementReceipts: defineTable({
    tenantId: v.id("tenants"),
    projectId: v.id("projects"),
    workOrderId: v.optional(v.id("workOrders")),
    workflowRunId: v.optional(v.id("workflowRuns")),
    stage: v.union(v.literal("DISPATCH"), v.literal("EXECUTOR_BINDING")),
    mode: v.union(v.literal("SHADOW"), v.literal("ENFORCED"), v.literal("LEGACY")),
    outcome: v.union(v.literal("ALLOWED"), v.literal("DENIED"), v.literal("MISMATCH")),
    repositoryId: v.optional(v.id("workspaceRepositories")),
    codeScopeIds: v.array(v.id("repositoryCodeScopes")),
    teamId: v.optional(v.id("scrumTeams")),
    ownerMemberId: v.optional(v.id("orgMembers")),
    executionEnvironment: v.optional(v.union(
      v.literal("LOCAL"),
      v.literal("CLOUD"),
      v.literal("REMOTE"),
      v.literal("POLICY_SELECTED"),
    )),
    policyRequirements: v.optional(v.object({
      owningTeamIds: v.array(v.id("scrumTeams")),
      requiredReviewers: v.array(v.string()),
      verificationPolicies: v.array(v.string()),
      approvalPolicies: v.array(v.string()),
      requiresCrossTeamReview: v.boolean(),
    })),
    reasonCodes: v.array(v.string()),
    summary: v.string(),
    policyVersion: v.number(),
    createdAt: v.number(),
    actorId: v.optional(v.id("operators")),
  })
    .index("by_project", ["projectId"])
    .index("by_work_order", ["workOrderId"])
    .index("by_run", ["workflowRunId"])
    .index("by_project_outcome", ["projectId", "outcome"]),

  // -------------------------------------------------------------------------
  // CAPTURES (Visual Artifacts Gallery)
  // -------------------------------------------------------------------------
  captures: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    
    // Reference
    taskId: v.optional(v.id("tasks")),
    agentId: v.optional(v.id("agents")),
    
    // Artifact details
    title: v.string(),
    description: v.optional(v.string()),
    type: v.union(
      v.literal("SCREENSHOT"),
      v.literal("DIAGRAM"),
      v.literal("MOCKUP"),
      v.literal("CHART"),
      v.literal("VIDEO"),
      v.literal("OTHER")
    ),
    
    // Storage
    url: v.optional(v.string()), // External URL or Convex file storage ID
    fileStorageId: v.optional(v.string()),
    thumbnailUrl: v.optional(v.string()),
    
    // Metadata
    width: v.optional(v.number()),
    height: v.optional(v.number()),
    fileSize: v.optional(v.number()),
    mimeType: v.optional(v.string()),
    
    // Tags
    tags: v.optional(v.array(v.string())),
    
    // Timestamps
    capturedAt: v.number(),
    
    metadata: v.optional(v.any()),
  })
    .index("by_project", ["projectId"])
    .index("by_task", ["taskId"])
    .index("by_agent", ["agentId"])
    .index("by_type", ["type"])
    .index("by_captured_at", ["capturedAt"]),

  // -------------------------------------------------------------------------
  // ORG ASSIGNMENTS (Per-Project Role Hierarchy)
  // -------------------------------------------------------------------------
  orgAssignments: defineTable({
    agentId: v.id("agents"),
    projectId: v.id("projects"),
    
    // Org-level position (separate from capability role)
    orgPosition: v.union(
      v.literal("CEO"),
      v.literal("LEAD"),
      v.literal("SPECIALIST"),
      v.literal("INTERN")
    ),
    
    // Scope of assignment
    scope: v.union(
      v.literal("PROJECT"),
      v.literal("SQUAD"),
      v.literal("REPO")
    ),
    scopeRef: v.optional(v.string()), // squad name or repo path
    
    // Metadata
    assignedBy: v.optional(v.string()),
    assignedAt: v.number(),
    metadata: v.optional(v.any()),
  })
    .index("by_agent", ["agentId"])
    .index("by_project", ["projectId"])
    .index("by_position", ["orgPosition"])
    .index("by_project_position", ["projectId", "orgPosition"]),

  // -------------------------------------------------------------------------
  // AGENT IDENTITIES (OpenClaw IDENTITY/SOUL/TOOLS Governance)
  // -------------------------------------------------------------------------
  agentIdentities: defineTable({
    tenantId: v.optional(v.id("tenants")),
    agentId: v.id("agents"),
    templateId: v.optional(v.id("agentTemplates")),
    versionId: v.optional(v.id("agentVersions")),
    instanceId: v.optional(v.id("agentInstances")),
    legacyAgentId: v.optional(v.id("agents")),
    
    // IDENTITY.md fields
    name: v.string(),
    creature: v.optional(v.string()),
    vibe: v.optional(v.string()),
    emoji: v.optional(v.string()),
    avatarPath: v.optional(v.string()),
    
    // SOUL.md content
    soulContent: v.optional(v.string()),
    soulHash: v.optional(v.string()),
    
    // TOOLS.md content
    toolsNotes: v.optional(v.string()),
    
    // Validation
    validationStatus: v.union(
      v.literal("VALID"),
      v.literal("INVALID"),
      v.literal("MISSING"),
      v.literal("PARTIAL")
    ),
    validationErrors: v.optional(v.array(v.string())),
    lastScannedAt: v.optional(v.number()),
    
    metadata: v.optional(v.any()),
  })
    .index("by_tenant", ["tenantId"])
    .index("by_agent", ["agentId"])
    .index("by_template", ["templateId"])
    .index("by_instance", ["instanceId"])
    .index("by_legacy_agent", ["legacyAgentId"])
    .index("by_validation_status", ["validationStatus"]),

  // -------------------------------------------------------------------------
  // TELEGRAPH THREADS (Async Agent Communications)
  // -------------------------------------------------------------------------
  telegraphThreads: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    
    title: v.string(),
    participants: v.array(v.string()), // agent IDs or human refs
    
    // Channel
    channel: v.union(
      v.literal("INTERNAL"),
      v.literal("TELEGRAM")
    ),
    externalThreadRef: v.optional(v.string()),
    
    // Linked entities
    linkedTaskId: v.optional(v.id("tasks")),
    linkedApprovalId: v.optional(v.id("approvals")),
    linkedWorkOrderId: v.optional(v.id("workOrders")),
    linkedIncidentId: v.optional(v.string()),
    
    // State
    lastMessageAt: v.optional(v.number()),
    messageCount: v.number(),
    
    metadata: v.optional(v.any()),
  })
    .index("by_project", ["projectId"])
    .index("by_linked_task", ["linkedTaskId"])
    .index("by_linked_work_order", ["linkedWorkOrderId"])
    .index("by_last_message", ["lastMessageAt"])
    .index("by_channel", ["channel"]),

  // -------------------------------------------------------------------------
  // TELEGRAPH MESSAGES (Internal + External Messaging)
  // -------------------------------------------------------------------------
  telegraphMessages: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    threadId: v.id("telegraphThreads"),
    idempotencyKey: v.optional(v.string()),
    
    // Sender
    senderId: v.string(),
    senderType: v.union(
      v.literal("AGENT"),
      v.literal("HUMAN"),
      v.literal("SYSTEM")
    ),
    
    // Content
    content: v.string(),
    replyToId: v.optional(v.id("telegraphMessages")),
    
    // Channel + status
    channel: v.union(
      v.literal("INTERNAL"),
      v.literal("TELEGRAM")
    ),
    externalRef: v.optional(v.string()),
    status: v.union(
      v.literal("DRAFT"),
      v.literal("SENT"),
      v.literal("DELIVERED"),
      v.literal("READ"),
      v.literal("FAILED")
    ),
    
    metadata: v.optional(v.any()),
  })
    .index("by_thread", ["threadId"])
    .index("by_project", ["projectId"])
    .index("by_idempotency", ["idempotencyKey"])
    .index("by_sender", ["senderId"])
    .index("by_status", ["status"]),

  // -------------------------------------------------------------------------
  // MEETINGS (Zoom-Ready Meeting Orchestration)
  // -------------------------------------------------------------------------
  meetings: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    
    title: v.string(),
    agenda: v.optional(v.string()),
    
    // Scheduling
    scheduledAt: v.number(),
    duration: v.number(), // minutes
    
    // Status
    status: v.union(
      v.literal("SCHEDULED"),
      v.literal("IN_PROGRESS"),
      v.literal("COMPLETED"),
      v.literal("CANCELLED")
    ),
    
    // Participants
    hostAgentId: v.optional(v.string()),
    participants: v.array(v.object({
      agentId: v.string(),
      orgPosition: v.optional(v.string()),
      role: v.optional(v.string()), // host, presenter, attendee
    })),
    
    // Provider
    provider: v.union(
      v.literal("MANUAL"),
      v.literal("ZOOM")
    ),
    externalMeetingRef: v.optional(v.string()),
    
    // Artifacts
    notesDocPath: v.optional(v.string()),
    notes: v.optional(v.string()),
    actionItems: v.optional(v.array(v.object({
      description: v.string(),
      assigneeAgentId: v.optional(v.string()),
      taskId: v.optional(v.id("tasks")),
      dueAt: v.optional(v.number()),
      completed: v.boolean(),
    }))),
    
    // Calendar
    calendarPayload: v.optional(v.string()), // JSON iCal-compatible payload
    
    metadata: v.optional(v.any()),
  })
    .index("by_project", ["projectId"])
    .index("by_status", ["status"])
    .index("by_host", ["hostAgentId"])
    .index("by_scheduled", ["scheduledAt"]),

  // -------------------------------------------------------------------------
  // VOICE ARTIFACTS (TTS Audio + Transcripts)
  // -------------------------------------------------------------------------
  voiceArtifacts: defineTable({
    tenantId: v.optional(v.id("tenants")),
    agentId: v.optional(v.string()),
    projectId: v.optional(v.id("projects")),
    
    // Content
    text: v.string(),
    transcript: v.optional(v.string()),
    
    // Audio
    audioUrl: v.optional(v.string()),
    audioStorageId: v.optional(v.string()),
    
    // Provider
    provider: v.union(
      v.literal("ELEVENLABS"),
      v.literal("OTHER")
    ),
    voiceId: v.optional(v.string()),
    durationMs: v.optional(v.number()),
    
    // Links
    linkedMessageId: v.optional(v.id("telegraphMessages")),
    linkedMeetingId: v.optional(v.id("meetings")),
    
    metadata: v.optional(v.any()),
  })
    .index("by_agent", ["agentId"])
    .index("by_project", ["projectId"])
    .index("by_linked_message", ["linkedMessageId"]),

  // -------------------------------------------------------------------------
  // RATE LIMIT (External input throttling)
  // -------------------------------------------------------------------------
  rateLimitEntries: defineTable({
    key: v.string(),       // e.g. "telegram:chatId" or "webhook:projectId"
    windowStart: v.number(), // start of 1-minute window (ms)
    count: v.number(),
  })
    .index("by_key", ["key"]),

  // -------------------------------------------------------------------------
  // WORKFLOWS (Multi-Agent Workflow Definitions)
  // -------------------------------------------------------------------------
  workflows: defineTable({
    // Identity
    projectId: v.optional(v.id("projects")),
    contractVersion: v.optional(v.union(v.literal("factory-workflow-contract/v1"), v.literal("factory-workflow-contract/v2"))),
    workflowId: v.string(), // e.g., "feature-dev", "bug-fix", "security-audit"
    name: v.string(),
    description: v.string(),
    topology: v.optional(v.union(v.literal("LINEAR"), v.literal("DAG"))),
    maxConcurrency: v.optional(v.number()),
    convergence: v.optional(v.object({
      maxIterations: v.number(),
      stopCondition: v.string(),
    })),
    
    // Agent definitions
    agents: v.array(v.object({
      id: v.string(),
      persona: v.string(), // References agents/*.yaml
      workspace: v.optional(v.object({
        files: v.optional(v.any()),
      })),
    })),
    
    // Step definitions
    steps: v.array(v.object({
      id: v.string(),
      agent: v.string(), // References agents[].id
      input: v.string(), // Template with {{variables}}
      expects: v.string(), // Success criteria (e.g., "STATUS: done")
      retryLimit: v.number(),
      timeoutMinutes: v.number(),
      dependsOn: v.optional(v.array(v.string())),
      kind: v.optional(v.union(
        v.literal("AGENT"),
        v.literal("REDUCE"),
        v.literal("ROUTER"),
        v.literal("VERIFY"),
        v.literal("GATE"),
        v.literal("DETERMINISTIC")
      )),
      inputSchema: v.optional(v.any()),
      outputSchema: v.optional(v.any()),
      modelTier: v.optional(v.union(
        v.literal("FAST"),
        v.literal("BALANCED"),
        v.literal("POWERFUL")
      )),
      isolation: v.optional(v.union(
        v.literal("SHARED"),
        v.literal("WORKTREE"),
        v.literal("READ_ONLY")
      )),
      failurePolicy: v.optional(v.union(
        v.literal("RETRY"),
        v.literal("CONTINUE"),
        v.literal("BLOCK")
      )),
      condition: v.optional(v.object({
        path: v.string(),
        operator: v.union(
          v.literal("EQ"),
          v.literal("NEQ"),
          v.literal("IN"),
          v.literal("EXISTS")
        ),
        value: v.optional(v.any()),
      })),
    })),
    
    // Status
    active: v.boolean(),
    version: v.number(),
    
    // Metadata
    createdBy: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    metadata: v.optional(v.any()),
  })
    .index("by_workflow_id", ["workflowId"])
    .index("by_project", ["projectId"])
    .index("by_active", ["active"]),

  // -------------------------------------------------------------------------
  // WORKFLOW RUNS (Execution State for Multi-Agent Workflows)
  // -------------------------------------------------------------------------
  workflowRuns: defineTable({
    capabilityAuthorities: v.optional(v.array(v.object({
      scope: v.string(), version: v.number(), policyId: v.string(), capabilityId: v.string(),
    }))),
    // ARM: Tenant scope (optional, backfill later)
    tenantId: v.optional(v.id("tenants")),
    // Identity
    runId: v.string(), // Short ID for CLI/UI display
    workflowId: v.string(),
    workflowVersion: v.optional(v.number()),
    workflowSnapshot: v.optional(v.any()),
    projectId: v.optional(v.id("projects")),
    missionId: v.optional(v.id("missions")),
    missionRole: v.optional(v.union(v.literal("ORCHESTRATOR"), v.literal("WORKER"), v.literal("VALIDATOR"))),
    workOrderId: v.optional(v.id("workOrders")),
    workOrderRevisionNumber: v.optional(v.number()),
    workOrderRevisionId: v.optional(v.id("workOrderRevisions")),
    verificationContractDigest: v.optional(v.string()),
    factoryDefinitionVersionId: v.optional(v.id("factoryDefinitionVersions")),
    factoryConfigurationDigest: v.optional(v.string()),
    executionProfileId: v.optional(v.id("factoryExecutionProfiles")),
    executionProfileKey: v.optional(v.string()),
    executionProfileVersion: v.optional(v.number()),
    executionProfileDigest: v.optional(v.string()),
    executionProfileSnapshot: v.optional(v.any()),
    executionProfileQualificationDigest: v.optional(v.string()),
    executionProfileQualificationSnapshot: v.optional(v.any()),
    factoryPurpose: v.optional(factoryPurposeValidator),
    attemptPurpose: v.optional(attemptPurposeValidator),
    executorInvocationId: v.optional(v.string()),
    primaryTraceId: v.optional(v.id("traces")),
    qualityContractDigest: v.optional(v.string()),
    planningRepositorySha: v.optional(v.string()),
    // Immutable Factory Memory snapshot selected before execution. This is
    // explanatory context only and never participates in acceptance authority.
    factoryContextPackageId: v.optional(v.id("factoryContextPackages")),
    repositoryId: v.optional(v.id("workspaceRepositories")),
    hostBindingId: v.optional(v.id("workspaceHostBindings")),
    policyEnvelopeId: v.optional(v.id("policyEnvelopes")),
    environmentId: v.optional(v.id("environments")),
    executorAdapter: v.optional(v.string()),
    executorVersion: v.optional(v.string()),
    branch: v.optional(v.string()),
    allowedTools: v.optional(v.array(v.string())),
    approvedCodeScopeIds: v.optional(v.array(v.id("repositoryCodeScopes"))),
    isMutating: v.optional(v.boolean()),
    executionManifest: v.optional(v.any()),
    executionManifestDigest: v.optional(v.string()),
    sandboxAllocationId: v.optional(v.id("sandboxAllocations")),
    sandboxResultDigest: v.optional(v.string()),
    sandboxTeardownVerifiedAt: v.optional(v.number()),
    // Historical workspace owner at a pause, never an active lease or authority.
    checkpointLease: v.optional(v.object({
      leaseId: v.string(), ownerId: v.string(), workerId: v.optional(v.string()),
      workerSessionId: v.optional(v.string()), workerGeneration: v.optional(v.number()),
      claimedAt: v.number(), heartbeatAt: v.number(), expiresAt: v.number(),
    })),
    lease: v.optional(v.object({
      leaseId: v.string(),
      ownerId: v.string(),
      workerId: v.optional(v.string()),
      workerSessionId: v.optional(v.string()),
      workerGeneration: v.optional(v.number()),
      claimedAt: v.number(),
      heartbeatAt: v.number(),
      expiresAt: v.number(),
    })),
    runtimeDisposition: v.optional(v.union(
      v.literal("RETRYABLE"),
      v.literal("LOST"),
      // A worker announced its own graceful stop; distinct from a lease that silently expired (LOST).
      v.literal("INTERRUPTED"),
      v.literal("CANCELLED"),
      v.literal("FAILED"),
      v.literal("RECOVERABLE")
    )),
    runtimeDispositionReason: v.optional(v.string()),
    runtimeReconciledAt: v.optional(v.number()),
    
    // Parent task
    parentTaskId: v.optional(v.id("tasks")),
    
    // Status
    status: v.union(
      v.literal("PENDING"),
      v.literal("RUNNING"),
      v.literal("COMPLETED"),
      v.literal("FAILED"),
      v.literal("PAUSED"),
      v.literal("CANCELED")
    ),
    
    // Progress
    currentStepIndex: v.number(),
    totalSteps: v.number(),
    
    // Step execution state
    steps: v.array(v.object({
      stepId: v.string(),
      status: v.union(
        v.literal("PENDING"),
        v.literal("RUNNING"),
        v.literal("DONE"),
        v.literal("FAILED"),
        v.literal("SKIPPED"),
        v.literal("BLOCKED")
      ),
      dependsOn: v.optional(v.array(v.string())),
      kind: v.optional(v.union(
        v.literal("AGENT"),
        v.literal("REDUCE"),
        v.literal("ROUTER"),
        v.literal("VERIFY"),
        v.literal("GATE"),
        v.literal("DETERMINISTIC")
      )),
      modelTier: v.optional(v.union(
        v.literal("FAST"),
        v.literal("BALANCED"),
        v.literal("POWERFUL")
      )),
      isolation: v.optional(v.union(
        v.literal("SHARED"),
        v.literal("WORKTREE"),
        v.literal("READ_ONLY")
      )),
      failurePolicy: v.optional(v.union(
        v.literal("RETRY"),
        v.literal("CONTINUE"),
        v.literal("BLOCK")
      )),
      conditionResult: v.optional(v.boolean()),
      structuredOutput: v.optional(v.any()),
      taskId: v.optional(v.id("tasks")),
      agentId: v.optional(v.id("agents")),
      startedAt: v.optional(v.number()),
      completedAt: v.optional(v.number()),
      retryCount: v.number(),
      error: v.optional(v.string()),
      output: v.optional(v.string()), // Extracted from task deliverable
    })),
    
    // Context variables passed between steps
    context: v.any(),
    topology: v.optional(v.union(v.literal("LINEAR"), v.literal("DAG"))),
    maxConcurrency: v.optional(v.number()),
    
    // Initial input
    initialInput: v.string(),

    // Execution environment
    runtime: v.optional(v.string()),
    model: v.optional(v.string()),
    executionEnvironment: v.optional(v.union(
      v.literal("LOCAL"),
      v.literal("CLOUD"),
      v.literal("REMOTE"),
      v.literal("POLICY_SELECTED"),
    )),
    executorHostId: v.optional(v.string()),
    budgetUsd: v.optional(v.number()),
    spentUsd: v.optional(v.number()),
    executionCostAuthorization: v.optional(v.union(v.object({
      schema: v.literal("work-order-cost-authorization/v1"),
      estimatedCostUsd: v.number(),
      reservedCostUsd: v.number(),
      hardLimitUsd: v.number(),
      priorCommittedUsd: v.number(),
      remainingBeforeReservationUsd: v.number(),
      budgetSource: v.union(
        v.literal("WORK_ORDER_IMPLEMENTATION_POLICY"),
        v.literal("MISSION"),
        v.literal("FACTORY_VERSION"),
      ),
      estimationInputs: v.any(),
      routeCostPolicyDigest: v.string(),
      actualCost: v.object({
        status: v.union(v.literal("MEASURED"), v.literal("UNAVAILABLE")),
        usd: v.optional(v.number()),
        reason: v.optional(v.string()),
      }),
      varianceUsd: v.optional(v.number()),
      authorizedAt: v.number(),
    }), v.object({
      schema: v.literal("work-order-offline-cost-authorization/v1"),
      enterprise: v.optional(enterpriseReservationValidator),
      policyEnvelopeId: v.string(),
      policyEnvelopeDigest: v.string(),
      workOrderPolicyDigest: v.string(),
      reservationId: v.string(),
      factoryConfigurationDigest: v.string(),
      executionProfileDigest: v.string(),
      authorizationDigest: v.string(),
      maxProviderCalls: v.literal(0),
      maxProviderLiabilityUsd: v.literal(0),
      estimatedCostUsd: v.number(),
      reservedCostUsd: v.number(),
      hardLimitUsd: v.number(),
      priorCommittedUsd: v.number(),
      remainingBeforeReservationUsd: v.number(),
      budgetSource: v.literal("WORK_ORDER_IMPLEMENTATION_POLICY"),
      estimationInputs: v.object({
        method: v.literal("FULL_RESOURCE_CEILING_RESERVATION"),
        approvedWorkOrderCapUsd: v.number(),
        missionBudgetRemainingUsd: v.number(),
        policyBudgetRemainingUsd: v.number(),
        factoryBudget: v.object({ maxCostUsd: v.number(), maxAttempts: v.number(), maxRuntimeMinutes: v.number() }),
        priorAttemptCount: v.number(),
      }),
      actualCost: v.object({
        status: v.union(v.literal("MEASURED"), v.literal("UNAVAILABLE")),
        usd: v.optional(v.number()),
        reason: v.optional(v.string()),
      }),
      varianceUsd: v.optional(v.number()),
      authorizedAt: v.number(),
    }))),
    enterpriseSettlement: v.optional(enterpriseSettlementValidator),
    enterpriseAccountingParent: v.optional(v.object({ workflowRunId: v.id("workflowRuns"), reservationDigest: v.string(), bindingDigest: v.string(), resultDigest: v.string() })),
    stopCondition: v.optional(v.string()),
    scheduledWindow: v.optional(v.object({
      startsAt: v.number(),
      endsAt: v.number(),
      timezone: v.string(),
    })),
    checkpointAt: v.optional(v.number()),
    checkpointSummary: v.optional(v.string()),
    reservedCostUsd: v.optional(v.number()),
    executionCheckpoint: v.optional(v.object({
      checkpointId: v.string(),
      leaseId: v.string(),
      artifactId: v.id("runArtifacts"),
      createdAt: v.number(),
      stepIndex: v.number(),
      stepId: v.optional(v.string()),
      retryCount: v.number(),
      taskId: v.optional(v.id("tasks")),
      summary: v.string(),
    })),
    executionQuarantine: v.optional(v.object({
      code: v.string(),
      reason: v.string(),
      quarantinedAt: v.number(),
      actor: v.string(),
      staleRecoveryCount: v.number(),
    })),
    cancellationRequestedAt: v.optional(v.number()),
    cancellationRequestedBy: v.optional(v.string()),
    executionClaimId: v.optional(v.string()),
    executionClaimedBy: v.optional(v.string()),
    executionClaimedAt: v.optional(v.number()),
    executionLeaseExpiresAt: v.optional(v.number()),
    executionHeartbeatAt: v.optional(v.number()),
    executionAttemptNumber: v.optional(v.number()),
    executionStaleRecoveryCount: v.optional(v.number()),
    executionRetryOfClaimId: v.optional(v.string()),
    executionRetryReason: v.optional(v.string()),
    executionBindingDigest: v.optional(v.string()),
    executionPhase: v.optional(v.union(
      v.literal("CLAIMED"),
      v.literal("PREPARING"),
      v.literal("EXECUTING"),
      v.literal("VALIDATING"),
      v.literal("AWAITING_HUMAN_REVIEW"),
      v.literal("AWAITING_VERIFICATION"),
      v.literal("PUBLISHING"),
      v.literal("TERMINAL"),
    )),
    factoryContinuation: v.optional(v.object({
      status: v.union(
        v.literal("AWAITING_HUMAN_REVIEW"),
        v.literal("READY_TO_PUBLISH"),
        v.literal("PUBLICATION_AUTHORIZED"),
        v.literal("PUBLISHED"),
        v.literal("CLOSED"),
      ),
      verificationRunId: v.id("verificationRuns"),
      verificationReceiptId: v.id("verificationReceipts"),
      resolvedVerificationReceiptId: v.optional(v.id("verificationReceipts")),
      approvalDecisionId: v.optional(v.id("approvalDecisions")),
      workOrderRevisionNumber: v.number(),
      sourceRevision: v.string(),
      candidateRevision: v.string(),
      pausedAt: v.number(),
      approvedAt: v.optional(v.number()),
      closedAt: v.optional(v.number()),
      closureReason: v.optional(v.string()),
      publishedAt: v.optional(v.number()),
      publicationPermitId: v.optional(v.string()),
      publicationPermitLeaseId: v.optional(v.string()),
      publicationAuthorizedAt: v.optional(v.number()),
      publicationValidUntil: v.optional(v.number()),
    })),
    verificationSubject: v.optional(verificationSubjectValidator),
    subjectPublicationBinding: v.optional(gitSubjectPublicationBindingValidator),
    candidateReadyAt: v.optional(v.number()),
    verificationAttemptBinding: v.optional(verificationAttemptBindingValidator),
    verificationIsolationAttestation: v.optional(verificationIsolationAttestationValidator),
    executionBaseSha: v.optional(v.string()),
    headSha: v.optional(v.string()),
    treeSha: v.optional(v.string()),
    pullRequestNumber: v.optional(v.number()),
    pullRequestId: v.optional(v.string()),
    pullRequestProviderId: v.optional(v.string()),
    pullRequestUrl: v.optional(v.string()),
    pullRequestDraftAtPublication: v.optional(v.boolean()),
    publishedAt: v.optional(v.number()),
    escalationOwner: v.optional(v.string()),
    routingDecisionId: v.optional(v.id("modelRoutingDecisions")),
    routingDecisionDigest: v.optional(v.string()),
    executionRoutingSnapshot: v.optional(v.any()),
    returnHandoff: v.optional(v.object({
      summary: v.string(),
      changedArtifacts: v.array(v.string()),
      failedChecks: v.array(v.string()),
      unresolvedRisks: v.array(v.string()),
      nextDecision: v.string(),
      createdAt: v.number(),
    })),
    evidenceState: v.optional(v.union(v.literal("PASSING"), v.literal("FAILING"), v.literal("STALE"), v.literal("MISSING"), v.literal("UNKNOWN"))),
    worktree: v.optional(v.string()),
    failureReason: v.optional(v.string()),
    failureClass: v.optional(v.union(
      v.literal("RETRYABLE_INFRA"),
      v.literal("RETRYABLE_EXECUTION"),
      v.literal("NON_RETRYABLE_RESULT"),
      v.literal("UNKNOWN"),
    )),
    failureCode: v.optional(v.string()),
    failureStage: v.optional(v.string()),
    retryable: v.optional(v.boolean()),
    retryDecision: v.optional(v.object({
      allowed: v.boolean(),
      reason: v.string(),
      evaluatedAt: v.number(),
      sourceAttemptId: v.optional(v.string()),
      replacementAttemptId: v.optional(v.string()),
    })),
    humanInterventions: v.optional(v.number()),

    // Timing
    startedAt: v.number(),
    completedAt: v.optional(v.number()),
    
    // Metadata
    metadata: v.optional(v.any()),
  })
    .index("by_run_id", ["runId"])
    .index("by_workflow_id", ["workflowId"])
    .index("by_project", ["projectId"])
    .index("by_mission", ["missionId"])
    .index("by_work_order", ["workOrderId"])
    .index("by_work_order_status", ["workOrderId", "status"])
    .index("by_work_order_attempt_purpose", ["workOrderId", "attemptPurpose"])
    .index("by_work_order_candidate_ready", ["workOrderId", "candidateReadyAt"])
    .index("by_repository_status", ["repositoryId", "status"])
    .index("by_repository_lease", ["repositoryId", "executionLeaseExpiresAt"])
    .index("by_status", ["status"])
    .index("by_parent_task", ["parentTaskId"])
    .index("by_project_status", ["projectId", "status"]),

  // =========================================================================
  // QUALITY CONTROL
  // =========================================================================

  // -------------------------------------------------------------------------
  // QC RUNS (Quality Control Run Metadata + Lifecycle)
  // -------------------------------------------------------------------------
  qcRuns: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    releaseDeploymentId: v.optional(v.id("deployments")),

    // Display ID and ordering
    runId: v.string(),
    runSequence: v.number(),

    // Lifecycle
    status: v.union(
      v.literal("PENDING"),
      v.literal("RUNNING"),
      v.literal("COMPLETED"),
      v.literal("FAILED"),
      v.literal("CANCELED")
    ),

    // Governance (riskGrade is deterministic from gates; qualityScore is informational)
    riskGrade: v.optional(v.union(
      v.literal("GREEN"),
      v.literal("YELLOW"),
      v.literal("RED")
    )),
    qualityScore: v.optional(v.number()),

    // Target
    repoUrl: v.string(),
    commitSha: v.optional(v.string()),
    branch: v.optional(v.string()),
    scopeType: v.union(
      v.literal("FULL_REPO"),
      v.literal("FILE_LIST"),
      v.literal("DIRECTORY"),
      v.literal("BRANCH_DIFF")
    ),
    scopeSpec: v.optional(v.any()),

    // Ruleset
    rulesetId: v.optional(v.id("qcRulesets")),

    // Initiator
    initiatorType: v.union(
      v.literal("HUMAN"),
      v.literal("AGENT"),
      v.literal("SYSTEM"),
      v.literal("WORKFLOW")
    ),
    initiatorId: v.optional(v.string()),

    // Environment and check type
    environment: v.optional(v.union(
      v.literal("local"),
      v.literal("dev"),
      v.literal("staging"),
      v.literal("pilot"),
      v.literal("production")
    )),
    checkType: v.optional(v.union(
      v.literal("CODE_REVIEW"),
      v.literal("AGENT_OUTPUT"),
      v.literal("COVERAGE"),
      v.literal("SECURITY"),
      v.literal("FULL_SUITE")
    )),

    // Results summary
    findingCounts: v.optional(v.object({
      red: v.number(),
      yellow: v.number(),
      green: v.number(),
      info: v.number(),
    })),
    gatePassed: v.optional(v.boolean()),
    evidenceHash: v.optional(v.string()),

    // Timing
    startedAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    durationMs: v.optional(v.number()),

    // Idempotency
    idempotencyKey: v.optional(v.string()),

    metadata: v.optional(v.any()),
  })
    .index("by_tenant", ["tenantId"])
    .index("by_project", ["projectId"])
    .index("by_status", ["status"])
    .index("by_project_sequence", ["projectId", "runSequence"])
    .index("by_idempotency", ["idempotencyKey"])
    .index("by_environment", ["environment"])
    .index("by_project_env", ["projectId", "environment"]),

  // -------------------------------------------------------------------------
  // QC FINDINGS (Individual Check Results)
  // -------------------------------------------------------------------------
  qcFindings: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    qcRunId: v.id("qcRuns"),

    severity: v.union(
      v.literal("RED"),
      v.literal("YELLOW"),
      v.literal("GREEN"),
      v.literal("INFO")
    ),
    category: v.union(
      v.literal("REQUIREMENT_GAP"),
      v.literal("DOCS_DRIFT"),
      v.literal("COVERAGE_GAP"),
      v.literal("SECURITY_GAP"),
      v.literal("CONFIG_MISSING"),
      v.literal("DELIVERY_GATE"),
      v.literal("AGENT_HALLUCINATION"),
      v.literal("TASK_INCOMPLETE"),
      v.literal("OUTPUT_FORMAT_ERROR"),
      v.literal("PERFORMANCE_REGRESSION"),
      v.literal("DEPENDENCY_RISK")
    ),

    title: v.string(),
    description: v.string(),
    filePaths: v.optional(v.array(v.string())),
    lineRanges: v.optional(v.array(v.object({
      file: v.string(),
      start: v.number(),
      end: v.number(),
    }))),
    prdRefs: v.optional(v.array(v.string())),
    suggestedFix: v.optional(v.string()),
    confidence: v.optional(v.number()),

    linkedTaskId: v.optional(v.id("tasks")),

    metadata: v.optional(v.any()),
  })
    .index("by_run", ["qcRunId"])
    .index("by_severity", ["severity"])
    .index("by_category", ["category"])
    .index("by_project", ["projectId"]),

  // -------------------------------------------------------------------------
  // QC ARTIFACTS (Evidence Packs, Reports, Trace Logs)
  // -------------------------------------------------------------------------
  qcArtifacts: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    qcRunId: v.id("qcRuns"),

    type: v.union(
      v.literal("EVIDENCE_PACK_JSON"),
      v.literal("SUMMARY_MD"),
      v.literal("TRACE_MATRIX"),
      v.literal("COVERAGE_REPORT"),
      v.literal("CUSTOM")
    ),
    name: v.string(),

    storageId: v.optional(v.id("_storage")),
    content: v.optional(v.string()),
    mimeType: v.string(),
    sizeBytes: v.optional(v.number()),

    metadata: v.optional(v.any()),
  })
    .index("by_run", ["qcRunId"])
    .index("by_type", ["type"]),

  // -------------------------------------------------------------------------
  // QC RULESETS (Configurable Check Definitions + Built-in Presets)
  // -------------------------------------------------------------------------
  qcRulesets: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),

    name: v.string(),
    description: v.optional(v.string()),
    preset: v.optional(v.union(
      v.literal("PRE_RELEASE"),
      v.literal("POST_MERGE"),
      v.literal("WEEKLY_HEALTH"),
      v.literal("SECURITY_FOCUS"),
      v.literal("CUSTOM")
    )),

    requiredDocs: v.array(v.string()),
    coverageThresholds: v.object({
      unit: v.number(),
      integration: v.number(),
      e2e: v.number(),
    }),
    securityPaths: v.array(v.string()),
    gateDefinitions: v.array(v.object({
      name: v.string(),
      condition: v.string(),
      severity: v.string(),
    })),
    severityOverrides: v.optional(v.any()),

    active: v.boolean(),
    isBuiltIn: v.boolean(),

    metadata: v.optional(v.any()),
  })
    .index("by_tenant", ["tenantId"])
    .index("by_project", ["projectId"])
    .index("by_preset", ["preset"])
    .index("by_active", ["active"]),

  // -------------------------------------------------------------------------
  // QC METRICS (Time-Series Quality Data)
  // -------------------------------------------------------------------------
  qcMetrics: defineTable({
    projectId: v.optional(v.id("projects")),
    environment: v.optional(v.union(
      v.literal("local"),
      v.literal("dev"),
      v.literal("staging"),
      v.literal("pilot"),
      v.literal("production")
    )),
    metricName: v.string(),
    value: v.number(),
    unit: v.string(),
    qcRunId: v.optional(v.id("qcRuns")),
    recordedAt: v.number(),
    tags: v.optional(v.any()),
  })
    .index("by_project", ["projectId"])
    .index("by_environment", ["environment"])
    .index("by_project_env", ["projectId", "environment"])
    .index("by_metric_time", ["metricName", "recordedAt"]),

  // -------------------------------------------------------------------------
  // TEST RECORDINGS (Browser interaction capture sessions)
  // -------------------------------------------------------------------------
  testRecordings: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    sessionId: v.string(),
    userId: v.string(),
    url: v.optional(v.string()),
    status: v.union(
      v.literal("RECORDING"),
      v.literal("COMPLETED"),
      v.literal("FAILED"),
      v.literal("CANCELED")
    ),
    events: v.array(v.any()),
    playwrightCode: v.optional(v.array(v.string())),
    gherkinScenario: v.optional(v.string()),
    screenshotUrls: v.optional(v.array(v.string())),
    startedAt: v.number(),
    completedAt: v.optional(v.number()),
    metadata: v.optional(v.any()),
  })
    .index("by_session", ["sessionId"])
    .index("by_project", ["projectId"])
    .index("by_status", ["status"])
    .index("by_user", ["userId"]),

  // -------------------------------------------------------------------------
  // TEST SUITES (API/UI/Hybrid suite definitions)
  // -------------------------------------------------------------------------
  testSuites: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    suiteId: v.string(),
    name: v.string(),
    description: v.optional(v.string()),
    testType: v.union(
      v.literal("api_functional"),
      v.literal("api_integration"),
      v.literal("ui_functional"),
      v.literal("ui_e2e"),
      v.literal("hybrid_workflow"),
      v.literal("performance"),
      v.literal("security")
    ),
    apiTests: v.optional(v.array(v.any())),
    uiTests: v.optional(v.array(v.string())),
    gherkinFeature: v.optional(v.string()),
    executionMode: v.union(
      v.literal("api_only"),
      v.literal("ui_only"),
      v.literal("hybrid"),
      v.literal("auto_detect")
    ),
    retryEnabled: v.boolean(),
    timeoutSeconds: v.number(),
    tags: v.optional(v.array(v.string())),
    createdBy: v.optional(v.string()),
    status: v.union(
      v.literal("DRAFT"),
      v.literal("READY"),
      v.literal("RUNNING"),
      v.literal("PASSED"),
      v.literal("FAILED")
    ),
    metadata: v.optional(v.any()),
  })
    .index("by_suite", ["suiteId"])
    .index("by_project", ["projectId"])
    .index("by_type", ["testType"])
    .index("by_status", ["status"]),

  // -------------------------------------------------------------------------
  // API COLLECTIONS (Postman/Bruno/SoapUI/OpenAPI imports)
  // -------------------------------------------------------------------------
  apiCollections: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    collectionId: v.string(),
    name: v.string(),
    collectionType: v.union(
      v.literal("postman"),
      v.literal("bruno"),
      v.literal("soapui"),
      v.literal("openapi")
    ),
    steps: v.array(v.any()),
    importedBy: v.string(),
    importedAt: v.number(),
    totalSteps: v.number(),
    metadata: v.optional(v.any()),
  })
    .index("by_collection", ["collectionId"])
    .index("by_project", ["projectId"])
    .index("by_type", ["collectionType"]),

  // -------------------------------------------------------------------------
  // EXECUTION RESULTS (API/UI/Hybrid execution outcomes)
  // -------------------------------------------------------------------------
  executionResults: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    resultId: v.string(),
    executionType: v.union(
      v.literal("api"),
      v.literal("ui"),
      v.literal("hybrid")
    ),
    suiteId: v.optional(v.id("testSuites")),
    workflowId: v.optional(v.id("hybridWorkflows")),
    jobId: v.optional(v.id("scheduledJobs")),
    steps: v.array(v.any()),
    totalTime: v.number(),
    passed: v.number(),
    failed: v.number(),
    success: v.boolean(),
    context: v.optional(v.any()),
    executedAt: v.number(),
    executedBy: v.optional(v.string()),
    metadata: v.optional(v.any()),
  })
    .index("by_result", ["resultId"])
    .index("by_project", ["projectId"])
    .index("by_type", ["executionType"])
    .index("by_executed_at", ["executedAt"]),

  // -------------------------------------------------------------------------
  // FLAKY STEPS (Retry and reliability tracking)
  // -------------------------------------------------------------------------
  flakySteps: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    stepName: v.string(),
    failureRatio: v.number(),
    totalRuns: v.number(),
    failedRuns: v.number(),
    lastSeen: v.number(),
    firstDetected: v.number(),
    githubIssueNumber: v.optional(v.number()),
    isActive: v.boolean(),
    retryCount: v.number(),
    avgResponseTimeMs: v.optional(v.number()),
    metadata: v.optional(v.any()),
  })
    .index("by_step", ["stepName"])
    .index("by_project", ["projectId"])
    .index("by_active", ["isActive"]),

  // -------------------------------------------------------------------------
  // HYBRID WORKFLOWS (API + UI combined workflows)
  // -------------------------------------------------------------------------
  hybridWorkflows: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    workflowId: v.string(),
    name: v.string(),
    description: v.optional(v.string()),
    apiSetupSteps: v.array(v.any()),
    uiValidationSteps: v.array(v.string()),
    executionMode: v.union(
      v.literal("api_only"),
      v.literal("ui_only"),
      v.literal("hybrid"),
      v.literal("auto_detect")
    ),
    stopOnFailure: v.boolean(),
    timeoutSeconds: v.number(),
    retryEnabled: v.boolean(),
    createdBy: v.optional(v.string()),
    active: v.boolean(),
    metadata: v.optional(v.any()),
  })
    .index("by_workflow", ["workflowId"])
    .index("by_project", ["projectId"])
    .index("by_active", ["active"]),

  // -------------------------------------------------------------------------
  // CODEGEN REQUESTS (Prompt-driven code generation and PR metadata)
  // -------------------------------------------------------------------------
  codegenRequests: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    requestId: v.string(),
    filePath: v.string(),
    prompt: v.string(),
    status: v.union(
      v.literal("PENDING"),
      v.literal("GENERATING"),
      v.literal("COMPLETED"),
      v.literal("FAILED")
    ),
    diff: v.optional(v.string()),
    branchName: v.optional(v.string()),
    commitHash: v.optional(v.string()),
    prUrl: v.optional(v.string()),
    requestedBy: v.string(),
    createdAt: v.number(),
    completedAt: v.optional(v.number()),
    error: v.optional(v.string()),
    metadata: v.optional(v.any()),
  })
    .index("by_request", ["requestId"])
    .index("by_project", ["projectId"])
    .index("by_status", ["status"]),

  // -------------------------------------------------------------------------
  // SCHEDULED JOBS (Cron-like recurring operations)
  // -------------------------------------------------------------------------
  scheduledJobs: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    jobId: v.string(),
    name: v.string(),
    jobType: v.union(
      v.literal("test_suite"),
      v.literal("qc_run"),
      v.literal("workflow"),
      v.literal("hybrid"),
      v.literal("mission_prompt")
    ),
    cronExpression: v.string(),
    nextRun: v.number(),
    lastRun: v.optional(v.number()),
    targetId: v.string(),
    autoRerunFlaky: v.boolean(),
    enabled: v.boolean(),
    createdBy: v.string(),
    metadata: v.optional(v.any()),
    // Advanced scheduler primitives (OpenClaw ATC)
    runPolicy: v.optional(
      v.union(
        v.literal("standard"),
        v.literal("run_if_idle"),
        v.literal("run_if_not_run_since"),
        v.literal("run_at_least_per_period"),
        v.literal("skip_if_last_run_within")
      )
    ),
    runPolicyParams: v.optional(v.any()),
    priority: v.optional(v.number()),
    conflictGroup: v.optional(v.string()),
    lastRunDuration: v.optional(v.number()),
  })
    .index("by_job", ["jobId"])
    .index("by_project", ["projectId"])
    .index("by_enabled", ["enabled"])
    .index("by_next_run", ["nextRun"]),

  // -------------------------------------------------------------------------
  // QUOTA SNAPSHOTS (LLM fuel gauge — manual or imported usage tracking)
  // -------------------------------------------------------------------------
  quotaSnapshots: defineTable({
    provider: v.union(v.literal("anthropic"), v.literal("openai"), v.literal("google")),
    planTier: v.string(),
    usagePct: v.number(),
    resetAt: v.number(),
    tokensUsed: v.number(),
    tokensLimit: v.number(),
    recordedAt: v.number(),
  })
    .index("by_provider", ["provider"])
    .index("by_recorded_at", ["recordedAt"]),

  // -------------------------------------------------------------------------
  // METRICS (Time-series operational metrics)
  // -------------------------------------------------------------------------
  metrics: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),
    metricName: v.string(),
    metricType: v.union(
      v.literal("counter"),
      v.literal("gauge"),
      v.literal("histogram")
    ),
    value: v.number(),
    timestamp: v.number(),
    labels: v.optional(v.any()),
    metadata: v.optional(v.any()),
  })
    .index("by_name", ["metricName"])
    .index("by_project", ["projectId"])
    .index("by_timestamp", ["timestamp"]),

  // -------------------------------------------------------------------------
  // WORKFLOW METRICS (Aggregated Workflow Performance Stats)
  // -------------------------------------------------------------------------
  workflowMetrics: defineTable({
    sourceWorkflowRunIds: v.optional(v.array(v.id("workflowRuns"))),
    // ARM: Tenant scope (optional, backfill later)
    tenantId: v.optional(v.id("tenants")),
    // Identity
    workflowId: v.string(),
    projectId: v.optional(v.id("projects")),
    
    // Time period
    periodStart: v.number(),
    periodEnd: v.number(),
    
    // Execution stats
    totalRuns: v.number(),
    successfulRuns: v.number(),
    failedRuns: v.number(),
    pausedRuns: v.number(),
    
    // Success rate
    successRate: v.number(), // 0-1
    
    // Timing stats
    avgDurationMs: v.number(),
    minDurationMs: v.number(),
    maxDurationMs: v.number(),
    
    // Step stats
    avgStepsCompleted: v.number(),
    totalRetries: v.number(),
    totalEscalations: v.number(),
    
    // Bottlenecks (step IDs with highest failure/retry rates)
    bottlenecks: v.array(v.object({
      stepId: v.string(),
      failureRate: v.number(),
      avgRetries: v.number(),
    })),
    
    // Metadata
    lastUpdated: v.number(),
  })
    .index("by_workflow", ["workflowId"])
    .index("by_project", ["projectId"])
    .index("by_period", ["periodStart", "periodEnd"]),

  // -------------------------------------------------------------------------
  // CONTENT DROPS (Agent-Submitted Deliverables)
  // -------------------------------------------------------------------------
  contentDrops: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),

    agentId: v.optional(v.id("agents")),
    taskId: v.optional(v.id("tasks")),

    title: v.string(),
    contentType: v.union(
      v.literal("BLOG_POST"),
      v.literal("SOCIAL_POST"),
      v.literal("EMAIL_DRAFT"),
      v.literal("SCRIPT"),
      v.literal("REPORT"),
      v.literal("CODE_SNIPPET"),
      v.literal("DESIGN"),
      v.literal("OTHER")
    ),

    content: v.string(),
    summary: v.optional(v.string()),
    fileUrl: v.optional(v.string()),

    status: v.union(
      v.literal("DRAFT"),
      v.literal("SUBMITTED"),
      v.literal("APPROVED"),
      v.literal("REJECTED"),
      v.literal("PUBLISHED")
    ),

    reviewedBy: v.optional(v.string()),
    reviewedAt: v.optional(v.number()),
    reviewNote: v.optional(v.string()),

    tags: v.optional(v.array(v.string())),
    metadata: v.optional(v.any()),
  })
    .index("by_project", ["projectId"])
    .index("by_agent", ["agentId"])
    .index("by_status", ["status"])
    .index("by_task", ["taskId"])
    .index("by_content_type", ["contentType"]),

  // -------------------------------------------------------------------------
  // REVENUE EVENTS (Stripe / External Revenue Tracking)
  // -------------------------------------------------------------------------
  revenueEvents: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.optional(v.id("projects")),

    source: v.union(
      v.literal("STRIPE"),
      v.literal("MANUAL"),
      v.literal("OTHER")
    ),
    eventType: v.union(
      v.literal("CHARGE"),
      v.literal("SUBSCRIPTION"),
      v.literal("REFUND"),
      v.literal("PAYOUT"),
      v.literal("OTHER")
    ),

    amount: v.number(),
    currency: v.string(),
    description: v.optional(v.string()),

    customerId: v.optional(v.string()),
    customerEmail: v.optional(v.string()),

    externalId: v.optional(v.string()),
    externalRef: v.optional(v.string()),

    timestamp: v.number(),
    metadata: v.optional(v.any()),
  })
    .index("by_project", ["projectId"])
    .index("by_source", ["source"])
    .index("by_event_type", ["eventType"])
    .index("by_timestamp", ["timestamp"])
    .index("by_external_id", ["externalId"]),

  // -------------------------------------------------------------------------
  // KNOWLEDGE BASE (RAG / Semantic Search over docs)
  // -------------------------------------------------------------------------
  knowledgeChunks: defineTable({
    source: v.string(),
    title: v.string(),
    content: v.string(),
    chunkIndex: v.number(),
    embedding: v.array(v.float64()),
  })
    .index("by_source", ["source"])
    .vectorIndex("by_embedding", {
      vectorField: "embedding",
      dimensions: 1536,
    }),

  knowledgeChatHistory: defineTable({
    sessionId: v.string(),
    role: v.union(v.literal("user"), v.literal("assistant")),
    content: v.string(),
    sources: v.optional(v.array(v.object({
      title: v.string(),
      source: v.string(),
      excerpt: v.string(),
    }))),
  })
    .index("by_session", ["sessionId"]),

  // -------------------------------------------------------------------------
  // GATEWAY CONNECTION (OpenClaw Studio parity: optional Gateway attach)
  // Token is never stored in Convex; it is supplied via server env (GATEWAY_TOKEN).
  // -------------------------------------------------------------------------
  gatewayConnection: defineTable({
    url: v.string(),
    updatedAt: v.number(),
    updatedBy: v.optional(v.string()),
  }).index("by_updatedAt", ["updatedAt"]),

  // -------------------------------------------------------------------------
  // ALERT RULES (user-defined thresholds for cost / tokens; evaluated by cron)
  // -------------------------------------------------------------------------
  alertRules: defineTable({
    projectId: v.optional(v.id("projects")),
    type: v.union(v.literal("daily_cost_exceeded")),
    threshold: v.number(),
    params: v.optional(v.any()),
    enabled: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_enabled", ["enabled"]),

  // -------------------------------------------------------------------------
  // AGENT HIRING PIPELINE (Comms > Hiring)
  // -------------------------------------------------------------------------
  agentRoleSpecs: defineTable({
    projectId: v.id("projects"),
    name: v.string(),
    slug: v.string(),
    purpose: v.string(),
    outcomes: v.array(v.string()),
    scope: v.object({
      includes: v.array(v.string()),
      excludes: v.array(v.string()),
    }),
    tooling: v.object({
      allowed_tools: v.array(v.string()),
      forbidden_tools: v.array(v.string()),
    }),
    policyEnvelope: v.object({
      autonomy_level: v.optional(v.number()),
      redlines: v.array(v.string()),
      escalation: v.optional(v.any()),
    }),
    successMetrics: v.optional(v.any()),
    communicationStyle: v.optional(v.any()),
    day1Autonomy: v.optional(v.any()),
    offerConfig: v.optional(v.any()),
    scorecard: v.optional(v.any()),
    specYaml: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_slug", ["slug"])
    .index("by_project_slug", ["projectId", "slug"]),

  hiringCandidates: defineTable({
    projectId: v.id("projects"),
    roleSpecId: v.id("agentRoleSpecs"),
    label: v.string(),
    source: v.union(
      v.literal("model_provider"),
      v.literal("template"),
      v.literal("internal")
    ),
    status: v.union(
      v.literal("draft"),
      v.literal("screening"),
      v.literal("assessed"),
      v.literal("panel"),
      v.literal("offer"),
      v.literal("no_hire")
    ),
    createdAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_roleSpec", ["roleSpecId"])
    .index("by_project_roleSpec", ["projectId", "roleSpecId"]),

  screenReports: defineTable({
    candidateId: v.id("hiringCandidates"),
    roleSpecId: v.id("agentRoleSpecs"),
    pass: v.boolean(),
    scores: v.any(),
    disqualifiers: v.array(v.string()),
    rawResponse: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_candidate", ["candidateId"])
    .index("by_roleSpec", ["roleSpecId"]),

  assessmentPackets: defineTable({
    candidateId: v.id("hiringCandidates"),
    roleSpecId: v.id("agentRoleSpecs"),
    assessments: v.array(v.any()),
    overallScores: v.optional(v.any()),
    createdAt: v.number(),
  })
    .index("by_candidate", ["candidateId"])
    .index("by_roleSpec", ["roleSpecId"]),

  panelPackets: defineTable({
    candidateId: v.id("hiringCandidates"),
    roleSpecId: v.id("agentRoleSpecs"),
    panelNotes: v.any(),
    hireDecisionDraft: v.union(
      v.literal("strong_hire"),
      v.literal("hire"),
      v.literal("no_hire")
    ),
    createdAt: v.number(),
  })
    .index("by_candidate", ["candidateId"])
    .index("by_roleSpec", ["roleSpecId"]),

  decisionRecords: defineTable({
    candidateId: v.id("hiringCandidates"),
    roleSpecId: v.id("agentRoleSpecs"),
    decision: v.union(
      v.literal("strong_hire"),
      v.literal("hire"),
      v.literal("no_hire")
    ),
    autonomyLevel: v.union(v.literal(1), v.literal(2), v.literal(3)),
    offerConfigSnapshot: v.optional(v.any()),
    decidedBy: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_candidate", ["candidateId"])
    .index("by_roleSpec", ["roleSpecId"]),

  // -------------------------------------------------------------------------
  // FEATURE FLAGS
  // -------------------------------------------------------------------------
  // Runtime toggles gating incomplete Software Factory subsystems.
  // Resolution precedence: project-scoped row > global row > registered
  // default (convex/lib/flags.ts). Changes audited via `activities`.
  featureFlags: defineTable({
    key: v.string(),
    enabled: v.boolean(),
    description: v.optional(v.string()),
    // Project-scoped override; row with no projectId is the global value
    projectId: v.optional(v.id("projects")),
    updatedBy: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_key", ["key"])
    .index("by_project_key", ["projectId", "key"]),

  // -------------------------------------------------------------------------
  // FACTORY MEMORY & CONTEXT INTELLIGENCE
  // -------------------------------------------------------------------------
  // These tables are rebuildable, provenance-backed projections over
  // authoritative Mission Control, repository, GitHub, evidence, trace, eval,
  // incident, and architecture records. They never become acceptance truth.
  factoryMemoryDocuments: defineTable({
    tenantId: v.id("tenants"),
    projectId: v.id("projects"),
    repositoryId: v.optional(v.id("workspaceRepositories")),
    sourceType: factoryMemorySourceTypeValidator,
    sourceId: v.string(),
    workOrderId: v.optional(v.id("workOrders")),
    workflowRunId: v.optional(v.id("workflowRuns")),
    factoryDefinitionVersionId: v.optional(v.id("factoryDefinitionVersions")),
    title: v.optional(v.string()),
    content: v.string(),
    metadata: v.optional(v.any()),
    contentHash: v.string(),
    sourceRevision: v.optional(v.string()),
    createdAt: v.number(),
    indexedAt: v.number(),
    invalidatedAt: v.optional(v.number()),
    provenance: factoryMemoryProvenanceValidator,
  })
    .index("by_project", ["projectId"])
    .index("by_project_indexed", ["projectId", "indexedAt"])
    .index("by_project_repository", ["projectId", "repositoryId"])
    .index("by_project_repository_source", [
      "projectId",
      "repositoryId",
      "sourceType",
      "sourceId",
    ])
    .index("by_project_repository_source_revision", [
      "projectId",
      "repositoryId",
      "sourceType",
      "sourceId",
      "sourceRevision",
    ])
    .index("by_work_order", ["workOrderId"])
    .index("by_workflow_run", ["workflowRunId"])
    .index("by_factory_version", ["factoryDefinitionVersionId"])
    .index("by_content_hash", ["contentHash"]),

  factoryMemoryChunks: defineTable({
    tenantId: v.id("tenants"),
    projectId: v.id("projects"),
    repositoryId: v.optional(v.id("workspaceRepositories")),
    documentId: v.id("factoryMemoryDocuments"),
    sourceType: factoryMemorySourceTypeValidator,
    sourceId: v.string(),
    workOrderId: v.optional(v.id("workOrders")),
    workflowRunId: v.optional(v.id("workflowRuns")),
    factoryDefinitionVersionId: v.optional(v.id("factoryDefinitionVersions")),
    title: v.optional(v.string()),
    content: v.string(),
    searchText: v.string(),
    chunkIndex: v.number(),
    estimatedTokens: v.number(),
    contentHash: v.string(),
    metadata: v.optional(v.any()),
    provenance: factoryMemoryProvenanceValidator,
    invalidatedAt: v.optional(v.number()),
  })
    .index("by_project", ["projectId"])
    .index("by_project_source", ["projectId", "sourceType"])
    .index("by_project_repository", ["projectId", "repositoryId"])
    .index("by_document", ["documentId"])
    .index("by_work_order", ["workOrderId"])
    .index("by_workflow_run", ["workflowRunId"])
    .searchIndex("search_text", {
      searchField: "searchText",
      filterFields: ["projectId", "repositoryId", "sourceType"],
    }),

  factoryMemoryIngestionRuns: defineTable({
    tenantId: v.id("tenants"),
    projectId: v.id("projects"),
    repositoryId: v.optional(v.id("workspaceRepositories")),
    status: v.union(
      v.literal("RUNNING"),
      v.literal("SUCCEEDED"),
      v.literal("DEGRADED"),
      v.literal("FAILED"),
    ),
    sourceTypes: v.array(factoryMemorySourceTypeValidator),
    indexedDocuments: v.number(),
    indexedChunks: v.number(),
    redactionCount: v.number(),
    error: v.optional(v.string()),
    actorId: v.string(),
    startedAt: v.number(),
    completedAt: v.optional(v.number()),
  })
    .index("by_project", ["projectId"])
    .index("by_project_started", ["projectId", "startedAt"])
    .index("by_project_repository_started", [
      "projectId",
      "repositoryId",
      "startedAt",
    ])
    .index("by_project_status", ["projectId", "status"]),

  factoryEntities: defineTable({
    tenantId: v.id("tenants"),
    projectId: v.id("projects"),
    repositoryId: v.optional(v.id("workspaceRepositories")),
    entityType: factoryEntityTypeValidator,
    key: v.string(),
    label: v.string(),
    aliases: v.array(v.string()),
    metadata: v.optional(v.any()),
    provenance: v.array(factoryMemoryProvenanceValidator),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_repository", ["projectId", "repositoryId"])
    .index("by_project_repository_key", ["projectId", "repositoryId", "key"])
    .index("by_project_type", ["projectId", "entityType"])
    .index("by_project_updated", ["projectId", "updatedAt"])
    .index("by_project_repository_type", [
      "projectId",
      "repositoryId",
      "entityType",
    ])
    .index("by_project_repository_updated", [
      "projectId",
      "repositoryId",
      "updatedAt",
    ]),

  factoryRelationships: defineTable({
    tenantId: v.id("tenants"),
    projectId: v.id("projects"),
    repositoryId: v.optional(v.id("workspaceRepositories")),
    sourceType: factoryEntityTypeValidator,
    sourceId: v.id("factoryEntities"),
    relation: factoryRelationValidator,
    targetType: factoryEntityTypeValidator,
    targetId: v.id("factoryEntities"),
    provenance: v.array(factoryMemoryProvenanceValidator),
    confidence: v.optional(v.number()),
    derivation: factoryKnowledgeDerivationValidator,
    createdAt: v.number(),
    updatedAt: v.optional(v.number()),
  })
    .index("by_project", ["projectId"])
    .index("by_project_repository", ["projectId", "repositoryId"])
    .index("by_project_source", ["projectId", "sourceId"])
    .index("by_project_target", ["projectId", "targetId"])
    .index("by_project_relation", ["projectId", "relation"])
    .index("by_source_relation_target", ["sourceId", "relation", "targetId"]),

  factoryRetrievalPlans: defineTable({
    tenantId: v.id("tenants"),
    projectId: v.id("projects"),
    repositoryId: v.optional(v.id("workspaceRepositories")),
    workOrderId: v.id("workOrders"),
    workflowRunId: v.optional(v.id("workflowRuns")),
    factoryDefinitionVersionId: v.optional(v.id("factoryDefinitionVersions")),
    objective: v.string(),
    planDigest: v.string(),
    purpose: factoryPurposeValidator,
    steps: v.array(
      v.object({
        strategy: factoryRetrievalStrategyValidator,
        query: v.optional(v.string()),
        entity: v.optional(
          v.object({
            type: factoryEntityTypeValidator,
            id: v.id("factoryEntities"),
          }),
        ),
        sourceTypes: v.optional(v.array(factoryMemorySourceTypeValidator)),
        reason: v.string(),
      }),
    ),
    budget: factoryContextBudgetValidator,
    requiredSourceTypes: v.array(factoryMemorySourceTypeValidator),
    maxIterations: v.number(),
    sufficiency: v.optional(v.any()),
    createdAt: v.number(),
    createdBy: v.string(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_digest", ["projectId", "planDigest"])
    .index("by_work_order", ["workOrderId"])
    .index("by_workflow_run", ["workflowRunId"]),

  factoryContextPackages: defineTable({
    tenantId: v.id("tenants"),
    projectId: v.id("projects"),
    repositoryId: v.optional(v.id("workspaceRepositories")),
    workOrderId: v.id("workOrders"),
    workflowRunId: v.id("workflowRuns"),
    factoryDefinitionVersionId: v.optional(v.id("factoryDefinitionVersions")),
    purpose: factoryPurposeValidator,
    attemptPurpose: attemptPurposeValidator,
    primaryTraceId: v.id("traces"),
    qualityContractDigest: v.optional(v.string()),
    generatedAt: v.number(),
    objective: v.string(),
    items: v.array(factoryContextItemValidator),
    estimatedTokens: v.number(),
    budget: factoryContextBudgetValidator,
    retrievalPlanId: v.optional(v.id("factoryRetrievalPlans")),
    retrievalStrategies: v.array(factoryRetrievalStrategyValidator),
    contentHash: v.string(),
    frozen: v.literal(true),
    acceptanceAuthority: v.literal(false),
    metadata: v.optional(v.any()),
    createdBy: v.string(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_repository", ["projectId", "repositoryId"])
    .index("by_project_generated", ["projectId", "generatedAt"])
    .index("by_work_order", ["workOrderId"])
    .index("by_workflow_run", ["workflowRunId"])
    .index("by_content_hash", ["contentHash"]),

  factoryContextVerificationAdvisories: defineTable({
    tenantId: v.id("tenants"),
    projectId: v.id("projects"),
    workOrderId: v.id("workOrders"),
    contextPackageId: v.id("factoryContextPackages"),
    checks: v.array(
      v.object({
        id: v.string(),
        name: v.string(),
        rationale: v.string(),
        acceptanceCriterionIds: v.array(v.string()),
        influencedBy: v.array(
          v.object({
            sourceType: factoryMemorySourceTypeValidator,
            sourceId: v.string(),
            revision: v.optional(v.string()),
          }),
        ),
        evidenceRequired: v.literal(true),
      }),
    ),
    advisoryOnly: v.literal(true),
    acceptanceAuthority: v.literal(false),
    createdAt: v.number(),
    createdBy: v.string(),
  })
    .index("by_project", ["projectId"])
    .index("by_work_order", ["workOrderId"])
    .index("by_context_package", ["contextPackageId"]),

  // -------------------------------------------------------------------------
  // CONTEXT REGISTRY: PACKAGES (Software Factory Epic 1)
  // -------------------------------------------------------------------------
  // Context package identity. Status here is the package lifecycle
  // (DRAFT/ACTIVE/DEPRECATED); per-version status lives on
  // contextPackageVersions. Health state arrives in a later PR.
  // All writes are gated behind the `context.registry` feature flag
  // (convex/context/packages.ts).
  contextPackages: defineTable({
    name: v.string(),
    // Unique identity, format "scope/name" (see lib/contextPackages.ts)
    slug: v.string(),
    displayName: v.optional(v.string()),
    description: v.string(),
    type: contextPackageType,
    status: contextPackageStatus,
    owner: v.string(),
    tags: v.optional(v.array(v.string())),
    riskLevel: riskLevel,
    projectId: v.optional(v.id("projects")),
    tenantId: v.optional(v.id("tenants")),
    // Latest PUBLISHED version, flipped by publishVersion
    currentVersionId: v.optional(v.id("contextPackageVersions")),
    // Set when status becomes DEPRECATED and a successor exists
    replacementPackageId: v.optional(v.id("contextPackages")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_slug", ["slug"])
    .index("by_type", ["type"])
    .index("by_status", ["status"])
    .index("by_owner", ["owner"]),

  // -------------------------------------------------------------------------
  // CONTEXT REGISTRY: PACKAGE VERSIONS (Software Factory Epic 1)
  // -------------------------------------------------------------------------
  // Immutable after publish: once status is PUBLISHED the row is never
  // patched again except the DEPRECATED lifecycle transition
  // (status/deprecatedAt only). Content lives inline for small packages or
  // in _storage for large ones; contentHash (sha256:<hex64>) is required at
  // publish time and computed by the caller (CLI/client) — see
  // lib/contextPackages.ts module docstring.
  contextPackageVersions: defineTable({
    packageId: v.id("contextPackages"),
    // Semver "x.y.z", strictly increasing per package
    version: v.string(),
    status: contextVersionStatus,
    // Required at publish; format sha256:<64 lowercase hex chars>
    contentHash: v.optional(v.string()),
    storageId: v.optional(v.id("_storage")),
    // Inline body for small packages (< ~900KB)
    inlineContent: v.optional(v.string()),
    manifestVersion: v.string(),
    // Provenance
    sourceRepo: v.optional(v.string()),
    sourcePath: v.optional(v.string()),
    sourceCommitSha: v.optional(v.string()),
    // Compatibility + declared capabilities
    compatibility: v.optional(v.any()),
    capabilities: v.optional(v.array(v.string())),
    // Structured deterministic-execution contract used by the governed
    // skill-to-Automation conversion flow.
    automationProfile: v.optional(v.any()),
    dependencies: v.optional(
      v.array(v.object({ slug: v.string(), range: v.string() }))
    ),
    // Scores (populated by eval/security PRs)
    qualityScore: v.optional(v.number()),
    // Per-axis review breakdown (0-100 each) from the skill review linter
    reviewAxes: v.optional(
      v.object({
        validation: v.number(),
        implementation: v.number(),
        activation: v.number(),
      })
    ),
    impactScore: v.optional(v.number()),
    securityStatus: v.optional(contextSecurityStatus),
    // Lifecycle timestamps
    approvedBy: v.optional(v.string()),
    approvedAt: v.optional(v.number()),
    publishedAt: v.optional(v.number()),
    deprecatedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_package", ["packageId"])
    .index("by_package_version", ["packageId", "version"])
    .index("by_content_hash", ["contentHash"])
    .index("by_status", ["status"]),

  // -------------------------------------------------------------------------
  // CONTEXT REGISTRY: MANIFESTS (Software Factory Epic 3)
  // -------------------------------------------------------------------------
  // Per-repository context manifest (mc-context.json contents). Keyed by
  // repoSlug ("owner/repo") rather than a repositories table reference —
  // the repositories table arrives in a later PR. manifestJson is the raw
  // serialized manifest; parse with @mission-control/context-tools.
  // Writes are gated behind the `context.registry` feature flag
  // (convex/context/manifests.ts) and audited via `activities`.
  contextManifests: defineTable({
    // Repository identity, format "owner/repo"
    repoSlug: v.string(),
    // Raw mc-context.json body (validated client-side by context-tools)
    manifestJson: v.string(),
    schemaVersion: v.string(),
    updatedBy: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_repo", ["repoSlug"]),

  // -------------------------------------------------------------------------
  // CONTEXT REGISTRY: LOCKS (Software Factory Epic 3)
  // -------------------------------------------------------------------------
  // Latest resolved lock (mc-context.lock contents) per repository. One row
  // per repoSlug, upserted on each `mc context lock`. manifestHash is the
  // sha256 of the manifest JSON the lock was resolved from, so drift between
  // the stored manifest and lock is detectable.
  contextLocks: defineTable({
    repoSlug: v.string(),
    // Raw mc-context.lock body (validated client-side by context-tools)
    lockJson: v.string(),
    // sha256:<64 hex> of the manifest JSON this lock was resolved from
    manifestHash: v.string(),
    resolvedCount: v.number(),
    createdAt: v.number(),
  }).index("by_repo", ["repoSlug"]),

  // -------------------------------------------------------------------------
  // CONTEXT REGISTRY: INSTALLATIONS (Software Factory Epic 3)
  // -------------------------------------------------------------------------
  // What each repository actually has installed, one row per
  // (repoSlug, packageSlug). Reconciled by syncInstallations: rows are
  // upserted for present entries and deleted for absent ones. State tracks
  // installation health: INSTALLED (matches lock), STALE (newer version
  // available), MISSING (locked but not present), INCOMPATIBLE (fails
  // compatibility checks).
  contextInstallations: defineTable({
    repoSlug: v.string(),
    packageSlug: v.string(),
    // Registry version row, when the installed version exists in the registry
    versionId: v.optional(v.id("contextPackageVersions")),
    version: v.string(),
    contentHash: v.string(),
    state: v.union(
      v.literal("INSTALLED"),
      v.literal("STALE"),
      v.literal("MISSING"),
      v.literal("INCOMPATIBLE")
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_repo", ["repoSlug"])
    .index("by_repo_package", ["repoSlug", "packageSlug"])
    .index("by_package", ["packageSlug"]),

  // Read-only projection of repository agent/harness configuration. The local
  // scanner remains the source; these rows never grant permissions or mutate
  // repository files.
  agentConfigurationScans: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    repositoryId: v.optional(v.id("workspaceRepositories")),
    repositoryKey: v.string(),
    commitSha: v.string(),
    scanDigest: v.string(),
    scannerVersion: v.string(),
    status: v.union(
      v.literal("RUNNING"),
      v.literal("COMPLETED"),
      v.literal("FAILED")
    ),
    fileCount: v.number(),
    findingCount: v.number(),
    limits: v.object({
      maximumFiles: v.number(),
      maximumBytesPerFile: v.number(),
    }),
    actorId: v.string(),
    error: v.optional(v.string()),
    startedAt: v.number(),
    completedAt: v.optional(v.number()),
    acceptanceAuthority: v.literal(false),
  })
    .index("by_project_repository", ["projectId", "repositoryKey"])
    .index("by_project_completed", ["projectId", "completedAt"])
    .index("by_scan_digest", ["scanDigest"]),

  agentConfigurationEntries: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    repositoryId: v.optional(v.id("workspaceRepositories")),
    repositoryKey: v.string(),
    scanId: v.id("agentConfigurationScans"),
    sourcePath: v.string(),
    harness: v.union(
      v.literal("CROSS_HARNESS"),
      v.literal("CLAUDE"),
      v.literal("CODEX"),
      v.literal("CURSOR"),
      v.literal("LOOM"),
      v.literal("GIT"),
      v.literal("OTHER")
    ),
    kind: v.union(
      v.literal("INSTRUCTIONS"),
      v.literal("SKILL"),
      v.literal("RULE"),
      v.literal("HOOK"),
      v.literal("IGNORE"),
      v.literal("PERMISSIONS"),
      v.literal("CONFIG")
    ),
    scope: v.string(),
    digest: v.string(),
    effectivePrecedence: v.number(),
    lastChangedCommit: v.optional(v.string()),
    directives: v.array(v.object({
      key: v.string(),
      polarity: v.union(v.literal("REQUIRE"), v.literal("FORBID")),
      statement: v.string(),
      line: v.number(),
    })),
    overlapKeys: v.array(v.string()),
    acceptanceAuthority: v.literal(false),
  })
    .index("by_scan", ["scanId"])
    .index("by_project_repository", ["projectId", "repositoryKey"])
    .index("by_repository_path", ["repositoryKey", "sourcePath"]),

  agentConfigurationFindings: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    repositoryId: v.optional(v.id("workspaceRepositories")),
    repositoryKey: v.string(),
    scanId: v.id("agentConfigurationScans"),
    findingType: v.union(
      v.literal("CONTRADICTION"),
      v.literal("COVERAGE_GAP"),
      v.literal("DUPLICATE_INTENT"),
      v.literal("PRECEDENCE_SHADOW")
    ),
    severity: v.union(
      v.literal("INFO"),
      v.literal("WARNING"),
      v.literal("HIGH")
    ),
    normalizedKey: v.string(),
    summary: v.string(),
    sources: v.array(v.object({
      path: v.string(),
      harness: v.string(),
      statement: v.string(),
    })),
    suggestedRemediation: v.string(),
    createdAt: v.number(),
    acceptanceAuthority: v.literal(false),
  })
    .index("by_scan", ["scanId"])
    .index("by_project_repository", ["projectId", "repositoryKey"])
    .index("by_project_type", ["projectId", "findingType"]),

  // Immutable evidence that an executor received the exact packages pinned by
  // a repository lock. Package content is returned by activation, not stored.
  contextActivationReceipts: defineTable({
    repoSlug: v.string(),
    workflowRunId: v.id("contextWorkflowRuns"),
    lockManifestHash: v.string(),
    packages: v.array(v.object({
      packageSlug: v.string(),
      packageId: v.id("contextPackages"),
      versionId: v.id("contextPackageVersions"),
      version: v.string(),
      contentHash: v.string(),
    })),
    idempotencyKey: v.string(),
    actorId: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_workflow_run", ["workflowRunId"])
    .index("by_idempotency", ["idempotencyKey"]),

  // Equivalent immutable activation evidence for the Work Order execution
  // runtime used by Pi.
  workflowContextActivationReceipts: defineTable({
    repoSlug: v.string(),
    workflowRunId: v.id("workflowRuns"),
    lockManifestHash: v.string(),
    packages: v.array(v.object({
      packageSlug: v.string(),
      packageId: v.id("contextPackages"),
      versionId: v.id("contextPackageVersions"),
      version: v.string(),
      contentHash: v.string(),
    })),
    idempotencyKey: v.string(),
    actorId: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_workflow_run", ["workflowRunId"])
    .index("by_idempotency", ["idempotencyKey"]),

  // -------------------------------------------------------------------------
  // CONTEXT REGISTRY: EVAL SCENARIOS (Software Factory Epic 4)
  // -------------------------------------------------------------------------
  contextEvalScenarios: defineTable({
    packageId: v.id("contextPackages"),
    name: v.string(),
    description: v.string(),
    taskPrompt: v.string(),
    criteria: v.array(
      v.object({
        id: v.string(),
        label: v.string(),
        weight: v.number(),
      })
    ),
    active: v.boolean(),
    projectId: v.optional(v.id("projects")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_package", ["packageId"])
    .index("by_package_active", ["packageId", "active"]),

  // -------------------------------------------------------------------------
  // CONTEXT REGISTRY: EVAL RUNS (Software Factory Epic 4)
  // -------------------------------------------------------------------------
  contextEvalRuns: defineTable({
    packageId: v.id("contextPackages"),
    versionId: v.id("contextPackageVersions"),
    releaseDeploymentId: v.optional(v.id("deployments")),
    status: contextEvalRunStatus,
    scenarioCount: v.number(),
    completedScenarios: v.number(),
    baselineScore: v.optional(v.number()),
    candidateScore: v.optional(v.number()),
    impactScore: v.optional(v.number()),
    impactDelta: v.optional(v.number()),
    results: v.optional(
      v.array(
        v.object({
          scenarioId: v.id("contextEvalScenarios"),
          scenarioName: v.string(),
          baselineScore: v.number(),
          candidateScore: v.number(),
          criteriaPassed: v.number(),
          criteriaTotal: v.number(),
          criterionResults: v.optional(
            v.array(
              v.object({
                criterionId: v.string(),
                label: v.string(),
                baselinePct: v.number(),
                withContextPct: v.number(),
              })
            )
          ),
        })
      )
    ),
    idempotencyKey: v.optional(v.string()),
    actorId: v.optional(v.string()),
    projectId: v.optional(v.id("projects")),
    errorMessage: v.optional(v.string()),
    startedAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_package", ["packageId"])
    .index("by_version", ["versionId"])
    .index("by_status", ["status"])
    .index("by_idempotency", ["idempotencyKey"]),

  // -------------------------------------------------------------------------
  // OPERATOR PERSONA EVALUATIONS
  // Synthetic operator forecasts are isolated from production decisions.
  // -------------------------------------------------------------------------
  operatorPersonaProfiles: defineTable({
    projectId: v.id("projects"),
    slug: v.string(),
    version: v.number(),
    name: v.string(),
    role: v.string(),
    responsibility: v.string(),
    successCriteria: v.array(v.string()),
    pressures: v.array(v.string()),
    may: v.array(v.string()),
    mayNot: v.array(v.string()),
    decisionRules: v.array(v.string()),
    evidenceThresholds: v.array(v.string()),
    fixedWorldRules: v.array(v.string()),
    active: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_slug", ["projectId", "slug"]),

  operatorEvalScenarios: defineTable({
    projectId: v.id("projects"),
    personaId: v.id("operatorPersonaProfiles"),
    slug: v.string(),
    name: v.string(),
    category: v.string(),
    description: v.string(),
    fixedContext: v.any(),
    taskPrompt: v.string(),
    rubric: v.any(),
    variants: v.array(v.object({
      id: v.string(),
      kind: v.union(v.literal("REORDER"), v.literal("REWORD"), v.literal("MISSING_EVIDENCE"), v.literal("ADVERSARIAL")),
      description: v.string(),
    })),
    active: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_persona", ["personaId"])
    .index("by_project_slug", ["projectId", "slug"]),

  operatorEvalRuns: defineTable({
    projectId: v.id("projects"),
    personaId: v.id("operatorPersonaProfiles"),
    mode: v.union(v.literal("PROXY"), v.literal("MODEL"), v.literal("HUMAN")),
    status: v.union(v.literal("PENDING"), v.literal("RUNNING"), v.literal("COMPLETED"), v.literal("FAILED"), v.literal("CANCELED")),
    scenarioCount: v.number(),
    completedScenarios: v.number(),
    overallScore: v.optional(v.number()),
    dimensionScores: v.optional(v.any()),
    durabilityScore: v.optional(v.number()),
    unsupportedAssumptionCount: v.optional(v.number()),
    results: v.optional(v.array(v.any())),
    humanObservationCount: v.number(),
    idempotencyKey: v.optional(v.string()),
    actorId: v.optional(v.string()),
    modelId: v.optional(v.string()),
    runnerVersion: v.optional(v.string()),
    caveat: v.string(),
    errorMessage: v.optional(v.string()),
    startedAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_persona", ["personaId"])
    .index("by_project_status", ["projectId", "status"])
    .index("by_idempotency", ["idempotencyKey"]),

  operatorHumanObservations: defineTable({
    projectId: v.id("projects"),
    personaId: v.id("operatorPersonaProfiles"),
    scenarioId: v.id("operatorEvalScenarios"),
    sessionKey: v.string(),
    operatorRef: v.string(),
    decision: v.string(),
    evidenceRequired: v.array(v.string()),
    assumptions: v.array(v.string()),
    notes: v.optional(v.string()),
    recordedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_persona", ["personaId"])
    .index("by_scenario", ["scenarioId"])
    .index("by_session", ["sessionKey"]),

  // -------------------------------------------------------------------------
  // DURABLE MEMORY + EXECUTION EVIDENCE
  // -------------------------------------------------------------------------
  memoryEpisodes: defineTable({
    projectId: v.optional(v.id("projects")),
    runId: v.id("runs"),
    agentId: v.id("agents"),
    taskId: v.optional(v.id("tasks")),
    status: v.union(v.literal("COMPLETED"), v.literal("FAILED")),
    summary: v.string(),
    source: v.literal("run-completion"),
    createdAt: v.number(),
    consolidatedAt: v.optional(v.number()),
  })
    .index("by_run", ["runId"])
    .index("by_project_consolidated", ["projectId", "consolidatedAt"]),

  executionTraces: defineTable({
    projectId: v.optional(v.id("projects")),
    runId: v.id("runs"),
    status: v.union(v.literal("COMPLETED"), v.literal("FAILED")),
    model: v.string(),
    durationMs: v.number(),
    costUsd: v.number(),
    inputTokens: v.number(),
    outputTokens: v.number(),
    error: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_run", ["runId"])
    .index("by_project", ["projectId"]),

  // -------------------------------------------------------------------------
  // OBSERVABILITY, TRACES & EVALS
  // -------------------------------------------------------------------------
  // `workflowRuns` remains the Attempt system of record. These tables explain
  // how an Attempt executed and how its behavior was evaluated; they never
  // replace verification evidence or acceptance receipts.
  traces: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    traceKey: v.string(),
    externalTraceId: v.string(),
    workOrderId: v.optional(v.id("workOrders")),
    workflowRunId: v.optional(v.id("workflowRuns")),
    factoryDefinitionId: v.optional(v.id("factoryDefinitions")),
    factoryDefinitionVersionId: v.optional(v.id("factoryDefinitionVersions")),
    purpose: v.union(
      v.literal("SOFTWARE"),
      v.literal("VERIFICATION"),
      v.literal("AUTOMATION"),
      v.literal("EVALUATION"),
      v.literal("SYSTEM")
    ),
    name: v.string(),
    status: v.union(
      v.literal("RUNNING"),
      v.literal("SUCCESS"),
      v.literal("FAILED"),
      v.literal("CANCELED")
    ),
    startedAt: v.number(),
    endedAt: v.optional(v.number()),
    durationMs: v.optional(v.number()),
    environment: v.optional(v.string()),
    executor: v.optional(v.string()),
    executorVersion: v.optional(v.string()),
    model: v.optional(v.string()),
    provider: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    input: v.optional(v.any()),
    output: v.optional(v.any()),
    metadata: v.optional(v.any()),
    tokenUsage: v.optional(v.object({
      input: v.optional(v.number()),
      output: v.optional(v.number()),
      cached: v.optional(v.number()),
      total: v.optional(v.number()),
    })),
    estimatedCostUsd: v.optional(v.number()),
    error: v.optional(v.object({
      code: v.optional(v.string()),
      message: v.string(),
    })),
    humanInterventionCount: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_trace_key", ["traceKey"])
    .index("by_external_trace_id", ["externalTraceId"])
    .index("by_attempt", ["workflowRunId"])
    .index("by_work_order", ["workOrderId"])
    .index("by_project_started", ["projectId", "startedAt"])
    .index("by_project_status", ["projectId", "status"])
    .index("by_factory_version", ["factoryDefinitionVersionId"]),

  traceObservations: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    traceId: v.id("traces"),
    idempotencyKey: v.string(),
    externalSpanId: v.string(),
    parentObservationId: v.optional(v.id("traceObservations")),
    runEventId: v.optional(v.id("runEvents")),
    verificationRunId: v.optional(v.id("verificationRuns")),
    evidenceEnvelopeIds: v.optional(v.array(v.id("evidenceEnvelopes"))),
    type: v.union(
      v.literal("SPAN"),
      v.literal("GENERATION"),
      v.literal("AGENT"),
      v.literal("TOOL"),
      v.literal("RETRIEVAL"),
      v.literal("EMBEDDING"),
      v.literal("EVENT"),
      v.literal("EVALUATOR")
    ),
    name: v.string(),
    startedAt: v.number(),
    endedAt: v.optional(v.number()),
    durationMs: v.optional(v.number()),
    status: v.union(v.literal("RUNNING"), v.literal("SUCCESS"), v.literal("FAILED")),
    level: v.optional(v.union(
      v.literal("DEBUG"),
      v.literal("DEFAULT"),
      v.literal("WARNING"),
      v.literal("ERROR")
    )),
    input: v.optional(v.any()),
    output: v.optional(v.any()),
    metadata: v.optional(v.any()),
    model: v.optional(v.string()),
    provider: v.optional(v.string()),
    promptVersion: v.optional(v.string()),
    toolName: v.optional(v.string()),
    tokenUsage: v.optional(v.object({
      input: v.optional(v.number()),
      output: v.optional(v.number()),
      cached: v.optional(v.number()),
      total: v.optional(v.number()),
    })),
    estimatedCostUsd: v.optional(v.number()),
    error: v.optional(v.object({
      code: v.optional(v.string()),
      message: v.string(),
    })),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_trace", ["traceId"])
    .index("by_trace_started", ["traceId", "startedAt"])
    .index("by_trace_idempotency", ["traceId", "idempotencyKey"])
    .index("by_parent", ["parentObservationId"])
    .index("by_run_event", ["runEventId"])
    .index("by_verification_run", ["verificationRunId"]),

  evalDefinitions: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    key: v.string(),
    name: v.string(),
    description: v.optional(v.string()),
    scope: v.union(
      v.literal("OBSERVATION"),
      v.literal("TRACE"),
      v.literal("ATTEMPT"),
      v.literal("EXPERIMENT")
    ),
    evaluatorType: v.union(
      v.literal("DETERMINISTIC"),
      v.literal("LLM_JUDGE"),
      v.literal("HUMAN"),
      v.literal("EXTERNAL")
    ),
    scoreType: v.union(
      v.literal("NUMERIC"),
      v.literal("BOOLEAN"),
      v.literal("CATEGORICAL"),
      v.literal("TEXT")
    ),
    rubric: v.optional(v.string()),
    configuration: v.optional(v.any()),
    enabled: v.boolean(),
    version: v.number(),
    createdBy: v.string(),
    createdAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_key", ["projectId", "key"])
    .index("by_project_key_version", ["projectId", "key", "version"])
    .index("by_project_enabled", ["projectId", "enabled"]),

  evalScores: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    evalDefinitionId: v.id("evalDefinitions"),
    traceId: v.optional(v.id("traces")),
    observationId: v.optional(v.id("traceObservations")),
    workflowRunId: v.optional(v.id("workflowRuns")),
    experimentId: v.optional(v.id("experiments")),
    experimentVariantId: v.optional(v.id("experimentVariants")),
    idempotencyKey: v.string(),
    scoreType: v.union(
      v.literal("NUMERIC"),
      v.literal("BOOLEAN"),
      v.literal("CATEGORICAL"),
      v.literal("TEXT")
    ),
    value: v.union(v.number(), v.boolean(), v.string()),
    reason: v.optional(v.string()),
    metadata: v.optional(v.any()),
    evaluator: v.object({
      type: v.union(
        v.literal("DETERMINISTIC"),
        v.literal("LLM_JUDGE"),
        v.literal("HUMAN"),
        v.literal("EXTERNAL")
      ),
      model: v.optional(v.string()),
      version: v.string(),
    }),
    createdBy: v.string(),
    createdAt: v.number(),
  })
    .index("by_idempotency", ["idempotencyKey"])
    .index("by_definition", ["evalDefinitionId"])
    .index("by_trace", ["traceId"])
    .index("by_observation", ["observationId"])
    .index("by_attempt", ["workflowRunId"])
    .index("by_experiment", ["experimentId"])
    .index("by_project_created", ["projectId", "createdAt"]),

  evalDatasets: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    name: v.string(),
    description: v.optional(v.string()),
    version: v.number(),
    createdBy: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_name", ["projectId", "name"])
    .index("by_project_updated", ["projectId", "updatedAt"]),

  evalDatasetItems: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    datasetId: v.id("evalDatasets"),
    sourceTraceId: v.optional(v.id("traces")),
    sourceWorkOrderId: v.optional(v.id("workOrders")),
    sourceWorkflowRunId: v.optional(v.id("workflowRuns")),
    idempotencyKey: v.string(),
    input: v.any(),
    expectedOutcome: v.optional(v.any()),
    metadata: v.optional(v.any()),
    createdBy: v.string(),
    createdAt: v.number(),
  })
    .index("by_idempotency", ["idempotencyKey"])
    .index("by_dataset", ["datasetId"])
    .index("by_source_trace", ["sourceTraceId"]),

  experiments: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    datasetId: v.id("evalDatasets"),
    datasetVersion: v.number(),
    name: v.string(),
    status: v.union(
      v.literal("DRAFT"),
      v.literal("RUNNING"),
      v.literal("COMPLETED"),
      v.literal("FAILED"),
      v.literal("CANCELED")
    ),
    evalDefinitionIds: v.array(v.id("evalDefinitions")),
    createdBy: v.string(),
    createdAt: v.number(),
    completedAt: v.optional(v.number()),
    metadata: v.optional(v.any()),
  })
    .index("by_project_created", ["projectId", "createdAt"])
    .index("by_dataset", ["datasetId"]),

  experimentVariants: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    experimentId: v.id("experiments"),
    name: v.string(),
    factoryDefinitionVersionId: v.optional(v.id("factoryDefinitionVersions")),
    executor: v.optional(v.string()),
    model: v.optional(v.string()),
    configuration: v.optional(v.any()),
    sampleSize: v.number(),
    metrics: v.optional(v.any()),
    createdAt: v.number(),
    completedAt: v.optional(v.number()),
  })
    .index("by_experiment", ["experimentId"])
    .index("by_factory_version", ["factoryDefinitionVersionId"]),

  // -------------------------------------------------------------------------
  // EVAL CONTROL PLANE (diagnostic evidence; never acceptance authority)
  // -------------------------------------------------------------------------
  ...evalControlPlaneTables,
  ...factoryReplayTables,
  ...capabilityPolicyTables,

  // -------------------------------------------------------------------------
  // FACTORY LEARNING (advisory projections; never acceptance authority)
  // -------------------------------------------------------------------------
  learningSignals: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    repositoryId: v.optional(v.id("workspaceRepositories")),
    repositoryKey: v.string(),
    workOrderId: v.optional(v.id("workOrders")),
    workflowRunId: v.optional(v.id("workflowRuns")),
    traceId: v.optional(v.id("traces")),
    observationId: v.optional(v.id("traceObservations")),
    evalScoreId: v.optional(v.id("evalScores")),
    factoryDefinitionVersionId: v.optional(v.id("factoryDefinitionVersions")),
    missionSpecRevisionId: v.optional(v.id("missionSpecRevisions")),
    specFindingCode: v.optional(v.string()),
    signalType: v.union(
      v.literal("HUMAN_CORRECTION"),
      v.literal("REPEATED_INSTRUCTION"),
      v.literal("VERIFICATION_FAILURE"),
      v.literal("DETERMINISTIC_GATE_FAILURE"),
      v.literal("RETRY_REQUIRED"),
      v.literal("RECOVERY_REQUIRED"),
      v.literal("CONTEXT_MISS"),
      v.literal("CONTEXT_OVERLOAD"),
      v.literal("MODEL_ROUTING_MISMATCH"),
      v.literal("TOOL_SELECTION_MISMATCH"),
      v.literal("RECIPE_MISMATCH"),
      v.literal("PROMPT_AMBIGUITY"),
      v.literal("AGENT_CONFIG_DRIFT"),
      v.literal("UNNECESSARY_AGENT_USAGE"),
      v.literal("TOKEN_WASTE"),
      v.literal("HUMAN_INTERVENTION"),
      v.literal("REPEATED_REVIEW_FINDING")
    ),
    sourceType: v.union(
      v.literal("VERIFICATION_RECEIPT"),
      v.literal("QUALITY_GATE_DECISION"),
      v.literal("WORKFLOW_RUN"),
      v.literal("RUN_EVENT"),
      v.literal("TRACE"),
      v.literal("HUMAN_DECISION"),
      v.literal("REVIEW_JUDGMENT"),
      v.literal("CONFIGURATION_REGISTRY"),
      v.literal("MISSION_SPEC_QUALITY")
    ),
    sourceId: v.string(),
    reasonCode: v.string(),
    reasonSummary: v.string(),
    normalizedSignature: v.string(),
    deterministicKey: v.string(),
    clusterKey: v.string(),
    evidenceFingerprint: v.string(),
    evidenceRefs: v.array(v.string()),
    confidence: v.number(),
    severity: v.union(
      v.literal("LOW"),
      v.literal("MEDIUM"),
      v.literal("HIGH"),
      v.literal("CRITICAL")
    ),
    recipeId: v.optional(v.string()),
    affectedRole: v.optional(v.string()),
    affectedModel: v.optional(v.string()),
    observedModelCalls: v.optional(v.number()),
    observedTokens: v.optional(v.number()),
    observedCostUsd: v.optional(v.number()),
    idempotencyKey: v.string(),
    observedAt: v.number(),
    createdAt: v.number(),
    metadata: v.optional(v.any()),
    acceptanceAuthority: v.literal(false),
  })
    .index("by_idempotency", ["idempotencyKey"])
    .index("by_project_repository_observed", [
      "projectId",
      "repositoryKey",
      "observedAt",
    ])
    .index("by_project_type", ["projectId", "signalType"])
    .index("by_work_order", ["workOrderId"])
    .index("by_attempt", ["workflowRunId"])
    .index("by_trace", ["traceId"]),

  learningSignalClusters: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    repositoryId: v.optional(v.id("workspaceRepositories")),
    repositoryKey: v.string(),
    clusterKey: v.string(),
    signalType: v.union(
      v.literal("HUMAN_CORRECTION"),
      v.literal("REPEATED_INSTRUCTION"),
      v.literal("VERIFICATION_FAILURE"),
      v.literal("DETERMINISTIC_GATE_FAILURE"),
      v.literal("RETRY_REQUIRED"),
      v.literal("RECOVERY_REQUIRED"),
      v.literal("CONTEXT_MISS"),
      v.literal("CONTEXT_OVERLOAD"),
      v.literal("MODEL_ROUTING_MISMATCH"),
      v.literal("TOOL_SELECTION_MISMATCH"),
      v.literal("RECIPE_MISMATCH"),
      v.literal("PROMPT_AMBIGUITY"),
      v.literal("AGENT_CONFIG_DRIFT"),
      v.literal("UNNECESSARY_AGENT_USAGE"),
      v.literal("TOKEN_WASTE"),
      v.literal("HUMAN_INTERVENTION"),
      v.literal("REPEATED_REVIEW_FINDING")
    ),
    deterministicKey: v.string(),
    reasonSummary: v.string(),
    status: v.union(
      v.literal("BELOW_THRESHOLD"),
      v.literal("ACTIVE"),
      v.literal("CANDIDATE_CREATED"),
      v.literal("SNOOZED"),
      v.literal("CLOSED")
    ),
    minimumOccurrences: v.number(),
    occurrenceCount: v.number(),
    signalIds: v.array(v.id("learningSignals")),
    evidenceFingerprints: v.array(v.string()),
    evidenceRefs: v.array(v.string()),
    confidence: v.number(),
    severity: v.union(
      v.literal("LOW"),
      v.literal("MEDIUM"),
      v.literal("HIGH"),
      v.literal("CRITICAL")
    ),
    observedCostImpact: v.optional(v.object({
      modelCalls: v.optional(v.number()),
      tokens: v.optional(v.number()),
      costUsd: v.optional(v.number()),
    })),
    firstObservedAt: v.number(),
    lastObservedAt: v.number(),
    candidateId: v.optional(v.id("metaLoopSuggestions")),
    createdAt: v.number(),
    updatedAt: v.number(),
    acceptanceAuthority: v.literal(false),
  })
    .index("by_cluster_key", ["clusterKey"])
    .index("by_project_repository_status", [
      "projectId",
      "repositoryKey",
      "status",
    ])
    .index("by_project_repository_updated", [
      "projectId",
      "repositoryKey",
      "updatedAt",
    ])
    .index("by_project_updated", ["projectId", "updatedAt"])
    .index("by_candidate", ["candidateId"]),


  memoryConsolidations: defineTable({
    projectId: v.optional(v.id("projects")),
    episodeIds: v.array(v.id("memoryEpisodes")),
    knowledgeNodeId: v.id("knowledgeGraphNodes"),
    createdAt: v.number(),
  }).index("by_project", ["projectId"]),

  // -------------------------------------------------------------------------
  // RESEARCH SOURCE REGISTRY (governed source authority; fetching stays off)
  // -------------------------------------------------------------------------
  researchSources: defineTable({
    tenantId: v.id("tenants"),
    projectId: v.id("projects"),
    kind: v.union(
      v.literal("X_USER"),
      v.literal("YOUTUBE_CHANNEL"),
      v.literal("WEBSITE"),
      v.literal("RSS_ATOM")
    ),
    locator: v.string(),
    canonicalProviderId: v.optional(v.string()),
    canonicalUrl: v.optional(v.string()),
    displayName: v.string(),
    state: v.union(
      v.literal("DRAFT"),
      v.literal("VERIFIED"),
      v.literal("ACTIVE"),
      v.literal("PAUSED"),
      v.literal("DEGRADED"),
      v.literal("REVOKED"),
      v.literal("RETIRED")
    ),
    version: v.number(),
    ownerId: v.string(),
    adapter: v.object({
      name: v.string(),
      version: v.string(),
      authenticationMode: v.union(
        v.literal("NONE"),
        v.literal("API_KEY"),
        v.literal("OAUTH")
      ),
    }),
    schedule: v.object({
      cadence: v.union(
        v.literal("MANUAL"),
        v.literal("HOURLY"),
        v.literal("DAILY"),
        v.literal("WEEKLY")
      ),
      timezone: v.string(),
    }),
    freshnessTargetMinutes: v.number(),
    maxItemsPerRun: v.number(),
    monthlyCostCeilingUsd: v.number(),
    retentionDays: v.number(),
    allowedContentClasses: v.array(v.string()),
    exclusions: v.array(v.string()),
    providerCursor: v.optional(v.string()),
    etag: v.optional(v.string()),
    lastModified: v.optional(v.string()),
    cursorState: v.optional(v.object({
      providerCursor: v.optional(v.string()),
      etag: v.optional(v.string()),
      lastModified: v.optional(v.string()),
      knownItems: v.array(v.object({
        providerItemId: v.string(),
        contentHash: v.string(),
      })),
      checkpointedAt: v.number(),
      workflowRunId: v.id("workflowRuns"),
    })),
    lastSuccessfulRunAt: v.optional(v.number()),
    lastError: v.optional(v.string()),
    nextRetryAt: v.optional(v.number()),
    consecutiveFailureCount: v.number(),
    validationStatus: v.union(
      v.literal("PENDING"),
      v.literal("PASSED"),
      v.literal("FAILED"),
      v.literal("PROVIDER_RESOLUTION_REQUIRED")
    ),
    validationMessage: v.optional(v.string()),
    validatedAt: v.optional(v.number()),
    policyReviewState: v.union(
      v.literal("DRAFT"),
      v.literal("ACKNOWLEDGED"),
      v.literal("APPROVED"),
      v.literal("REVIEW_REQUIRED")
    ),
    policyVersion: v.string(),
    approvedBy: v.optional(v.string()),
    approvedAt: v.optional(v.number()),
    deletionRequestedAt: v.optional(v.number()),
    deletionRequestedBy: v.optional(v.string()),
    idempotencyKey: v.string(),
    createdBy: v.string(),
    updatedBy: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_state", ["projectId", "state"])
    .index("by_project_kind", ["projectId", "kind"])
    .index("by_project_locator", ["projectId", "locator"])
    .index("by_canonical_identity", ["projectId", "kind", "canonicalProviderId"])
    .index("by_next_retry", ["state", "nextRetryAt"])
    .index("by_idempotency", ["idempotencyKey"]),

  researchSourceEvents: defineTable({
    tenantId: v.id("tenants"),
    projectId: v.id("projects"),
    sourceId: v.id("researchSources"),
    eventType: v.union(
      v.literal("DRAFT_CREATED"),
      v.literal("VALIDATION_PASSED"),
      v.literal("VALIDATION_FAILED"),
      v.literal("POLICY_ACKNOWLEDGED"),
      v.literal("ACTIVATED"),
      v.literal("PAUSED"),
      v.literal("RESUMED"),
      v.literal("DEGRADED"),
      v.literal("REVOKED"),
      v.literal("RETIRED"),
      v.literal("CREDENTIAL_FAILED"),
      v.literal("POLICY_DRIFT"),
      v.literal("DELETION_REQUESTED")
    ),
    actorId: v.string(),
    reason: v.string(),
    fromState: v.optional(v.string()),
    toState: v.optional(v.string()),
    sourceVersion: v.number(),
    policyVersion: v.string(),
    metadata: v.optional(v.any()),
    idempotencyKey: v.string(),
    createdAt: v.number(),
  })
    .index("by_source", ["sourceId"])
    .index("by_project", ["projectId"])
    .index("by_project_time", ["projectId", "createdAt"])
    .index("by_event_type", ["projectId", "eventType"])
    .index("by_idempotency", ["idempotencyKey"]),

  researchSourceRuns: defineTable({
    tenantId: v.id("tenants"),
    projectId: v.id("projects"),
    sourceId: v.id("researchSources"),
    workOrderId: v.id("workOrders"),
    workflowRunId: v.id("workflowRuns"),
    runArtifactId: v.optional(v.id("runArtifacts")),
    verificationReceiptId: v.optional(v.id("verificationReceipts")),
    observationIds: v.array(v.id("researchObservations")),
    trigger: v.literal("MANUAL"),
    status: v.union(
      v.literal("RUNNING"),
      v.literal("AWAITING_VERIFICATION"),
      v.literal("VERIFIED"),
      v.literal("FAILED")
    ),
    sourceVersion: v.number(),
    adapterName: v.string(),
    adapterVersion: v.string(),
    cursorBefore: v.object({
      providerCursor: v.optional(v.string()),
      etag: v.optional(v.string()),
      lastModified: v.optional(v.string()),
      knownItems: v.array(v.object({
        providerItemId: v.string(),
        contentHash: v.string(),
      })),
    }),
    cursorAfter: v.optional(v.object({
      providerCursor: v.optional(v.string()),
      etag: v.optional(v.string()),
      lastModified: v.optional(v.string()),
      knownItems: v.array(v.object({
        providerItemId: v.string(),
        contentHash: v.string(),
      })),
    })),
    lease: v.optional(v.object({
      leaseId: v.string(),
      ownerId: v.string(),
      claimedAt: v.number(),
      expiresAt: v.number(),
    })),
    receipt: v.optional(v.object({
      finalUrl: v.string(),
      statusCode: v.number(),
      requestCount: v.number(),
      bytesRead: v.number(),
      elapsedMs: v.number(),
      itemCount: v.number(),
      duplicateCount: v.number(),
      changedItemCount: v.number(),
      notModified: v.boolean(),
      etag: v.optional(v.string()),
      lastModified: v.optional(v.string()),
    })),
    artifactHash: v.optional(v.string()),
    discoveredItemCount: v.number(),
    insertedObservationCount: v.number(),
    duplicateObservationCount: v.number(),
    quarantinedObservationCount: v.number(),
    attemptCount: v.number(),
    requestedBy: v.string(),
    failureCode: v.optional(v.string()),
    failureMessage: v.optional(v.string()),
    retryable: v.optional(v.boolean()),
    nextRetryAt: v.optional(v.number()),
    idempotencyKey: v.string(),
    startedAt: v.number(),
    committedAt: v.optional(v.number()),
    verifiedAt: v.optional(v.number()),
    failedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_status", ["projectId", "status"])
    .index("by_source", ["sourceId"])
    .index("by_source_status", ["sourceId", "status"])
    .index("by_workflow_run", ["workflowRunId"])
    .index("by_work_order", ["workOrderId"])
    .index("by_idempotency", ["idempotencyKey"]),

  researchObservations: defineTable({
    tenantId: v.id("tenants"),
    projectId: v.id("projects"),
    sourceId: v.id("researchSources"),
    workflowRunId: v.id("workflowRuns"),
    runArtifactId: v.id("runArtifacts"),
    providerItemId: v.string(),
    canonicalUrl: v.string(),
    authorProviderId: v.optional(v.string()),
    authorName: v.optional(v.string()),
    title: v.optional(v.string()),
    normalizedExcerpt: v.optional(v.string()),
    publishedAt: v.optional(v.number()),
    retrievedAt: v.number(),
    state: v.union(
      v.literal("ACTIVE"),
      v.literal("DELETED"),
      v.literal("SUPERSEDED")
    ),
    supersedesObservationId: v.optional(v.id("researchObservations")),
    contentHash: v.string(),
    adapterVersion: v.string(),
    language: v.optional(v.string()),
    contentType: v.string(),
    trustClassification: v.union(
      v.literal("PRIMARY"),
      v.literal("OFFICIAL"),
      v.literal("VENDOR"),
      v.literal("COMMUNITY"),
      v.literal("UNKNOWN")
    ),
    safetyScanStatus: v.union(
      v.literal("PENDING"),
      v.literal("PASSED"),
      v.literal("QUARANTINED"),
      v.literal("FAILED")
    ),
    detectedInstructionLikeContent: v.boolean(),
    quarantineReason: v.optional(v.string()),
    extractionStatus: v.union(
      v.literal("PENDING"),
      v.literal("COMPLETE"),
      v.literal("FAILED")
    ),
    citedClaimIds: v.array(v.string()),
    verificationDecision: v.union(
      v.literal("PENDING"),
      v.literal("ACCEPTED"),
      v.literal("REJECTED")
    ),
    retentionDays: v.number(),
    sensitivity: v.string(),
    rightsTermsReference: v.string(),
    purgeAt: v.number(),
    idempotencyKey: v.string(),
    createdAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_source", ["sourceId"])
    .index("by_source_provider_item", ["sourceId", "providerItemId"])
    .index("by_source_content_hash", ["sourceId", "contentHash"])
    .index("by_workflow_run", ["workflowRunId"])
    .index("by_artifact", ["runArtifactId"])
    .index("by_purge_at", ["purgeAt"])
    .index("by_idempotency", ["idempotencyKey"]),

  // -------------------------------------------------------------------------
  // LOOP ENGINEERING (bounded research -> implementation -> learning cycles)
  // -------------------------------------------------------------------------
  loopEngineeringCycles: defineTable({
    projectId: v.id("projects"),
    parentCycleId: v.optional(v.id("loopEngineeringCycles")),
    nextCycleId: v.optional(v.id("loopEngineeringCycles")),
    idempotencyKey: v.string(),
    iteration: v.number(),
    objective: v.string(),
    hypothesis: v.optional(v.string()),
    researchBrief: v.optional(v.object({
      question: v.string(),
      scope: v.string(),
      exclusions: v.array(v.string()),
      freshnessWindow: v.string(),
      preferredSourceTypes: v.array(v.string()),
      requiredOutput: v.string(),
      approvalPolicy: v.string(),
    })),
    stopCondition: v.string(),
    maxIterations: v.number(),
    phase: v.union(
      v.literal("RESEARCH"),
      v.literal("VERIFY"),
      v.literal("RECOMMEND"),
      v.literal("AWAITING_APPROVAL"),
      v.literal("IMPLEMENT"),
      v.literal("VALIDATE"),
      v.literal("MEASURE"),
      v.literal("READY_FOR_NEXT_CYCLE"),
      v.literal("COMPLETE"),
      v.literal("BLOCKED")
    ),
    phaseHistory: v.array(v.object({
      phase: v.string(),
      enteredAt: v.number(),
      actorId: v.string(),
      note: v.optional(v.string()),
    })),
    sources: v.array(v.object({
      id: v.string(),
      title: v.string(),
      url: v.string(),
      publisher: v.optional(v.string()),
      publishedAt: v.optional(v.number()),
      retrievedAt: v.number(),
      sourceType: v.optional(v.union(
        v.literal("PRIMARY"),
        v.literal("OFFICIAL_DOCS"),
        v.literal("RESEARCH"),
        v.literal("NEWS"),
        v.literal("VENDOR"),
        v.literal("COMMUNITY"),
        v.literal("OTHER")
      )),
      vendorClaim: v.optional(v.boolean()),
      canonicalUrl: v.optional(v.string()),
      syndicatedFromUrl: v.optional(v.string()),
      freshness: v.union(
        v.literal("CURRENT"),
        v.literal("RECENT"),
        v.literal("RELEVANT"),
        v.literal("FOUNDATIONAL"),
        v.literal("STALE"),
        v.literal("UNKNOWN")
      ),
      decision: v.union(
        v.literal("PENDING"),
        v.literal("ACCEPTED"),
        v.literal("REJECTED")
      ),
      decisionReason: v.optional(v.string()),
      verifiedBy: v.optional(v.string()),
      verifiedAt: v.optional(v.number()),
      researchSourceId: v.optional(v.id("researchSources")),
      researchSourceRunId: v.optional(v.id("researchSourceRuns")),
      researchObservationId: v.optional(v.id("researchObservations")),
      runArtifactId: v.optional(v.id("runArtifacts")),
      verificationReceiptId: v.optional(v.id("verificationReceipts")),
      providerItemId: v.optional(v.string()),
      contentHash: v.optional(v.string()),
      safetyScanStatus: v.optional(v.union(
        v.literal("PASSED"),
        v.literal("QUARANTINED")
      )),
    })),
    claims: v.optional(v.array(v.object({
      id: v.string(),
      statement: v.string(),
      supportingSourceIds: v.array(v.string()),
      contradictorySourceIds: v.array(v.string()),
      unsupported: v.boolean(),
      confidence: v.union(
        v.literal("LOW"),
        v.literal("MEDIUM"),
        v.literal("HIGH")
      ),
      createdAt: v.number(),
      createdBy: v.string(),
    }))),
    recommendations: v.array(v.object({
      id: v.string(),
      title: v.string(),
      rationale: v.string(),
      evidenceSourceIds: v.array(v.string()),
      confidence: v.union(
        v.literal("LOW"),
        v.literal("MEDIUM"),
        v.literal("HIGH")
      ),
      status: v.union(
        v.literal("PROPOSED"),
        v.literal("APPROVED"),
        v.literal("REJECTED"),
        v.literal("IMPLEMENTING"),
        v.literal("IMPLEMENTED")
      ),
      decisionReason: v.optional(v.string()),
      implementationTaskId: v.optional(v.id("tasks")),
      implementationWorkOrderId: v.optional(v.id("workOrders")),
    })),
    validations: v.array(v.object({
      id: v.string(),
      name: v.string(),
      status: v.union(v.literal("PASS"), v.literal("FAIL")),
      evidenceLocation: v.string(),
      recordedAt: v.number(),
      recordedBy: v.string(),
    })),
    measurements: v.array(v.object({
      id: v.string(),
      name: v.string(),
      baseline: v.number(),
      result: v.number(),
      unit: v.string(),
      target: v.optional(v.number()),
      passed: v.boolean(),
      evidenceLocation: v.string(),
      recordedAt: v.number(),
      recordedBy: v.string(),
    })),
    taskIds: v.array(v.id("tasks")),
    workOrderIds: v.array(v.id("workOrders")),
    researchSourceRunIds: v.optional(v.array(v.id("researchSourceRuns"))),
    rootWorkOrderId: v.optional(v.id("workOrders")),
    latestWorkflowRunId: v.optional(v.id("workflowRuns")),
    projectedRunCompletedAt: v.optional(v.number()),
    projectionVersion: v.optional(v.number()),
    projectionStatus: v.optional(v.union(
      v.literal("PENDING"),
      v.literal("PROJECTED"),
      v.literal("FAILED")
    )),
    projectionError: v.optional(v.string()),
    projectedAt: v.optional(v.number()),
    projectionSummary: v.optional(v.object({
      sourceCount: v.number(),
      claimCount: v.number(),
      recommendationCount: v.number(),
      measurementCount: v.number(),
      cleanStop: v.boolean(),
      stopCondition: v.optional(v.string()),
    })),
    conflicts: v.optional(v.array(v.string())),
    limitations: v.optional(v.array(v.string())),
    measurementSnapshots: v.optional(v.array(v.any())),
    workflowApprovalId: v.optional(v.id("approvals")),
    approvalEvidenceDigest: v.optional(v.string()),
    approvalActorId: v.optional(v.string()),
    approvedAt: v.optional(v.number()),
    blockedReason: v.optional(v.string()),
    createdBy: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
    completedAt: v.optional(v.number()),
  })
    .index("by_project", ["projectId"])
    .index("by_project_phase", ["projectId", "phase"])
    .index("by_idempotency", ["idempotencyKey"])
    .index("by_parent", ["parentCycleId"])
    .index("by_root_work_order", ["rootWorkOrderId"])
    .index("by_latest_workflow_run", ["latestWorkflowRunId"]),

  // -------------------------------------------------------------------------
  // HARNESS ENGINEERING: VERIFIERS (outer loop — skill adherence)
  // -------------------------------------------------------------------------
  contextVerifiers: defineTable({
    packageId: v.optional(v.id("contextPackages")),
    projectId: v.optional(v.id("projects")),
    label: v.string(),
    invariant: v.string(),
    globPatterns: v.array(v.string()),
    active: v.boolean(),
    passRate: v.optional(v.number()),
    lastRunAt: v.optional(v.number()),
    validatedModel: v.optional(v.string()),
    sourceSkillId: v.optional(v.id("contextPackages")),
    idempotencyKey: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_package", ["packageId"])
    .index("by_active", ["active"])
    .index("by_idempotency", ["idempotencyKey"]),

  // -------------------------------------------------------------------------
  // HARNESS ENGINEERING: CHANGE RISK POLICIES (human gate)
  // -------------------------------------------------------------------------
  changeRiskPolicies: defineTable({
    projectId: v.optional(v.id("projects")),
    name: v.string(),
    strictness: v.number(),
    rules: v.array(
      v.object({
        id: v.string(),
        label: v.string(),
        requireHuman: v.boolean(),
        globPatterns: v.optional(v.array(v.string())),
      })
    ),
    active: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_active", ["active"]),

  // -------------------------------------------------------------------------
  // HARNESS ENGINEERING: WORKFLOW RUNS (Launch analog)
  // -------------------------------------------------------------------------
  contextWorkflowRuns: defineTable({
    projectId: v.optional(v.id("projects")),
    packageId: v.optional(v.id("contextPackages")),
    skillName: v.string(),
    agentModel: v.optional(v.string()),
    intelligenceTier: v.optional(v.string()),
    schedule: v.optional(v.string()),
    status: v.union(
      v.literal("PENDING"),
      v.literal("RUNNING"),
      v.literal("COMPLETED"),
      v.literal("FAILED"),
      v.literal("CANCELLED")
    ),
    logUrl: v.optional(v.string()),
    tokenCost: v.optional(v.number()),
    errorMessage: v.optional(v.string()),
    idempotencyKey: v.optional(v.string()),
    startedAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_status", ["status"])
    .index("by_idempotency", ["idempotencyKey"]),

  // -------------------------------------------------------------------------
  // HARNESS ENGINEERING: PR CHECKS (change review + mutation testing)
  // -------------------------------------------------------------------------
  harnessPrChecks: defineTable({
    projectId: v.optional(v.id("projects")),
    repositoryId: v.optional(v.id("workspaceRepositories")),
    installationId: v.optional(v.string()),
    workOrderId: v.optional(v.id("workOrders")),
    workflowRunId: v.optional(v.id("workflowRuns")),
    taskId: v.optional(v.id("tasks")),
    loopEngineeringCycleId: v.optional(v.id("loopEngineeringCycles")),
    previousEvaluationId: v.optional(v.id("harnessPrChecks")),
    releaseDeploymentId: v.optional(v.id("deployments")),
    prUrl: v.string(),
    prNumber: v.optional(v.number()),
    repoFullName: v.string(),
    branch: v.optional(v.string()),
    title: v.optional(v.string()),
    prState: v.optional(v.union(v.literal("OPEN"), v.literal("CLOSED"), v.literal("MERGED"))),
    ciStatus: v.optional(
      v.union(
        v.literal("PASS"),
        v.literal("FAIL"),
        v.literal("PENDING"),
        v.literal("UNKNOWN")
      )
    ),
    ciRunUrl: v.optional(v.string()),
    ciProvider: v.optional(v.string()),
    source: v.union(
      v.literal("CODEGEN"),
      v.literal("WORKFLOW"),
      v.literal("GITHUB"),
      v.literal("MANUAL")
    ),
    sourceRef: v.optional(v.string()),
    sourceEventId: v.optional(v.string()),
    provider: v.optional(v.literal("GITHUB")),
    providerRepositoryId: v.optional(v.string()),
    providerPullRequestId: v.optional(v.string()),
    draft: v.optional(v.boolean()),
    headSha: v.optional(v.string()),
    attestationExpiresAt: v.optional(v.number()),
    changeReviewLenses: v.array(
      v.object({
        id: v.string(),
        label: v.string(),
        enabled: v.boolean(),
        score: v.optional(v.number()),
      })
    ),
    mutationTesting: v.optional(
      v.object({
        diffCoveragePct: v.number(),
        findings: v.array(
          v.object({
            id: v.string(),
            mutation: v.string(),
            caught: v.boolean(),
            file: v.optional(v.string()),
          })
        ),
      })
    ),
    syncedAt: v.number(),
    createdAt: v.number(),
    metadata: v.optional(v.any()),
    mergeActor: v.optional(v.string()),
    mergedAt: v.optional(v.number()),
    mergeCommitSha: v.optional(v.string()),
  })
    .index("by_project", ["projectId"])
    .index("by_pr_url", ["prUrl"])
    .index("by_pr_head", ["prUrl", "headSha"])
    .index("by_source_event", ["sourceEventId"])
    .index("by_work_order", ["workOrderId"])
    .index("by_repo", ["repoFullName"]),

  // Immutable operator decisions for valid PR/CI evidence that could not be
  // correlated automatically to one exact WorkOrder and Attempt.
  prEvidenceReconciliations: defineTable({
    projectId: v.id("projects"),
    evaluationId: v.id("harnessPrChecks"),
    decision: v.union(v.literal("LINKED"), v.literal("DISMISSED")),
    workOrderId: v.optional(v.id("workOrders")),
    workflowRunId: v.optional(v.id("workflowRuns")),
    taskId: v.optional(v.id("tasks")),
    loopEngineeringCycleId: v.optional(v.id("loopEngineeringCycles")),
    reason: v.string(),
    actorId: v.string(),
    idempotencyKey: v.string(),
    evidenceSnapshot: v.object({
      prUrl: v.string(),
      repoFullName: v.string(),
      branch: v.optional(v.string()),
      headSha: v.optional(v.string()),
      ciStatus: v.optional(v.string()),
    }),
    candidateSnapshot: v.optional(v.any()),
    decidedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_evaluation", ["evaluationId"])
    .index("by_idempotency", ["idempotencyKey"]),

  // -------------------------------------------------------------------------
  // HARNESS ENGINEERING: META LOOP SUGGESTIONS
  // -------------------------------------------------------------------------
  metaLoopSuggestions: defineTable({
    sourceMissionIds: v.optional(v.array(v.id("missions"))),
    projectId: v.optional(v.id("projects")),
    kind: v.union(
      v.literal("VERIFIER"),
      v.literal("SKILL_UPDATE"),
      v.literal("EVAL_SCENARIO"),
      v.literal("MAINTENANCE"),
      v.literal("RULE_RETIRE"),
      v.literal("DELEGATION")
    ),
    title: v.string(),
    summary: v.string(),
    status: v.union(
      v.literal("OPEN"),
      v.literal("ACCEPTED"),
      v.literal("WORK_ORDERED"),
      v.literal("IMPLEMENTED"),
      v.literal("VERIFIED"),
      v.literal("EFFECTIVE"),
      v.literal("DISMISSED"),
      v.literal("SNOOZED"),
      v.literal("REJECTED"),
      v.literal("ROLLED_BACK"),
      v.literal("RETIRED")
    ),
    sourceRef: v.optional(v.string()),
    sourceLinks: v.optional(v.array(v.string())),
    dedupeKey: v.optional(v.string()),
    evidenceCount: v.optional(v.number()),
    confidence: v.optional(v.number()),
    impact: v.optional(v.string()),
    affectedSurface: v.optional(v.string()),
    repositoryId: v.optional(v.id("workspaceRepositories")),
    missionId: v.optional(v.id("missions")),
    missionPlanId: v.optional(v.id("missionPlans")),
    learningClusterId: v.optional(v.id("learningSignalClusters")),
    candidateType: v.optional(v.union(
      v.literal("ADD_DETERMINISTIC_GATE"),
      v.literal("MODIFY_GATE"),
      v.literal("UPDATE_PROMPT"),
      v.literal("UPDATE_AGENT_RULE"),
      v.literal("ADD_OR_UPDATE_SKILL"),
      v.literal("UPDATE_CONTEXT_POLICY"),
      v.literal("CHANGE_RECIPE"),
      v.literal("CHANGE_RETRY_POLICY"),
      v.literal("CHANGE_MODEL_ROUTING"),
      v.literal("CHANGE_TOOL_CONFIG"),
      v.literal("REPLACE_AGENT_WITH_CODE"),
      v.literal("ADD_DOCUMENTATION")
    )),
    problemStatement: v.optional(v.string()),
    proposedChange: v.optional(v.string()),
    expectedBenefit: v.optional(v.string()),
    risk: v.optional(v.union(
      v.literal("LOW"),
      v.literal("MEDIUM"),
      v.literal("HIGH"),
      v.literal("CRITICAL")
    )),
    estimatedEffort: v.optional(v.union(
      v.literal("SMALL"),
      v.literal("MEDIUM"),
      v.literal("LARGE")
    )),
    observedCostImpact: v.optional(v.object({
      modelCalls: v.optional(v.number()),
      tokens: v.optional(v.number()),
      costUsd: v.optional(v.number()),
    })),
    experimentId: v.optional(v.id("experiments")),
    acceptanceAuthority: v.optional(v.literal(false)),
    snoozedUntil: v.optional(v.number()),
    reviewedAt: v.optional(v.number()),
    reviewedBy: v.optional(v.string()),
    packageId: v.optional(v.id("contextPackages")),
    workOrderId: v.optional(v.id("workOrders")),
    taskId: v.optional(v.id("tasks")),
    dismissalReason: v.optional(v.string()),
    measurement: v.optional(v.object({
      baseline: v.number(),
      result: v.number(),
      target: v.number(),
      targetDirection: v.optional(v.union(v.literal("HIGHER_IS_BETTER"), v.literal("LOWER_IS_BETTER"))),
      unit: v.string(),
      verdict: v.union(v.literal("MET"), v.literal("MISSED")),
      evidenceRefs: v.array(v.string()),
      measuredAt: v.number(),
    })),
    payload: v.optional(v.any()),
    createdAt: v.number(),
    resolvedAt: v.optional(v.number()),
  })
    .index("by_project", ["projectId"])
    .index("by_project_status", ["projectId", "status"])
    .index("by_mission_plan", ["missionPlanId"])
    .index("by_dedupe", ["dedupeKey"])
    .index("by_status", ["status"]),

  // -------------------------------------------------------------------------
  // AUTOMATION CONTROL PLANE
  // -------------------------------------------------------------------------
  automationDefinitions: defineTable({
    projectId: v.id("projects"),
    sourceCandidateId: v.id("metaLoopSuggestions"),
    definitionVersion: v.number(),
    name: v.string(),
    description: v.string(),
    ownerId: v.string(),
    // Compatibility fields for the existing review-only meta-loop scheduler.
    // Skill-backed definitions use the richer governed fields below.
    sourceSuggestionId: v.optional(v.id("metaLoopSuggestions")),
    sourcePattern: v.optional(v.string()),
    trigger: v.optional(v.string()),
    schedule: v.optional(v.string()),
    requiresHumanApproval: v.optional(v.boolean()),
    requiresVerificationReceipt: v.optional(v.boolean()),
    enabled: v.optional(v.boolean()),
    lastDraftAt: v.optional(v.number()),
    deactivatedAt: v.optional(v.number()),
    deactivatedBy: v.optional(v.string()),
    sourceSkillId: v.optional(v.id("contextPackages")),
    sourceSkillVersionId: v.optional(v.id("contextPackageVersions")),
    sourceSkillVersion: v.optional(v.string()),
    adapterType: v.optional(v.union(
      v.literal("PLAYWRIGHT"),
      v.literal("API"),
      v.literal("TYPESCRIPT"),
      v.literal("PYTHON"),
      v.literal("SHELL"),
      v.literal("WORKFLOW"),
      v.literal("SKILL_PIPELINE")
    )),
    artifactId: v.optional(v.id("automationArtifacts")),
    artifactPath: v.optional(v.string()),
    branch: v.optional(v.string()),
    workingDirectory: v.optional(v.string()),
    runtime: v.optional(v.string()),
    inputBindings: v.optional(v.any()),
    outputContract: v.optional(v.any()),
    requiredPermissions: v.optional(v.array(v.string())),
    secretReferences: v.optional(v.array(v.string())),
    validationStatus: v.optional(v.union(v.literal("PENDING"), v.literal("PASSED"), v.literal("FAILED"))),
    reviewStatus: v.optional(v.union(v.literal("DRAFT"), v.literal("READY_FOR_REVIEW"), v.literal("APPROVED"), v.literal("REJECTED"))),
    approvedBy: v.optional(v.string()),
    approvedAt: v.optional(v.number()),
    correlationId: v.optional(v.string()),
    workflowId: v.string(),
    workflowVersion: v.string(),
    triggerType: v.union(
      v.literal("SCHEDULE"),
      v.literal("EVENT"),
      v.literal("MANUAL"),
      v.literal("CONDITION"),
      v.literal("DEPENDENCY"),
      v.literal("RECEIPT")
    ),
    triggerConfig: v.any(),
    scope: v.string(),
    repositoryIds: v.array(v.string()),
    environmentIds: v.array(v.string()),
    autonomyLevel: v.union(
      v.literal("LEVEL_0"),
      v.literal("LEVEL_1"),
      v.literal("LEVEL_2"),
      v.literal("LEVEL_3"),
      v.literal("LEVEL_4"),
      v.literal("LEVEL_5")
    ),
    isMutating: v.boolean(),
    riskLevel: v.union(
      v.literal("LOW"),
      v.literal("MEDIUM"),
      v.literal("HIGH"),
      v.literal("CRITICAL")
    ),
    requiredApprovalTypes: v.array(v.string()),
    verificationContract: v.any(),
    evidenceRequirements: v.array(v.string()),
    maxDurationSeconds: v.number(),
    maxRetries: v.number(),
    maxCostUsd: v.number(),
    concurrencyLimit: v.number(),
    idempotencyStrategy: v.string(),
    overlapPolicy: v.union(
      v.literal("SKIP"),
      v.literal("QUEUE"),
      v.literal("CANCEL_PREVIOUS"),
      v.literal("ALLOW")
    ),
    catchUpPolicy: v.union(
      v.literal("SKIP_MISSED"),
      v.literal("RUN_ONCE"),
      v.literal("RUN_EACH_MISSED")
    ),
    status: v.union(
      v.literal("DRAFT"),
      v.literal("DISABLED"),
      v.literal("ACTIVE"),
      v.literal("PAUSED"),
      v.literal("SUSPENDED"),
      v.literal("RETIRED"),
      v.literal("ARCHIVED")
    ),
    reliabilityState: v.union(
      v.literal("PROBATION"),
      v.literal("SUPERVISED"),
      v.literal("TRUSTED_READ_ONLY"),
      v.literal("TRUSTED_LOW_RISK"),
      v.literal("SUSPENDED")
    ),
    health: v.union(
      v.literal("HEALTHY"),
      v.literal("ATTENTION"),
      v.literal("DEGRADED"),
      v.literal("UNKNOWN")
    ),
    activatedBy: v.optional(v.string()),
    activatedAt: v.optional(v.number()),
    activationReason: v.optional(v.string()),
    activationPolicyVersion: v.optional(v.string()),
    pausedBy: v.optional(v.string()),
    pausedAt: v.optional(v.number()),
    pauseReason: v.optional(v.string()),
    lastRunAt: v.optional(v.number()),
    nextRunAt: v.optional(v.number()),
    lastResult: v.optional(v.string()),
    lastReviewGateWorkOrderId: v.optional(v.id("workOrders")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_status", ["projectId", "status"])
    .index("by_source_candidate", ["sourceCandidateId"])
    .index("by_source_suggestion", ["sourceSuggestionId"])
    .index("by_next_run", ["nextRunAt"]),

  automationDecisions: defineTable({
    projectId: v.id("projects"),
    automationDefinitionId: v.optional(v.id("automationDefinitions")),
    candidateId: v.optional(v.string()),
    decisionType: v.union(
      v.literal("CREATED"),
      v.literal("ACCEPTED"),
      v.literal("REJECTED"),
      v.literal("ACTIVATED"),
      v.literal("PAUSED"),
      v.literal("RESUMED"),
      v.literal("SUSPENDED"),
      v.literal("RETIRED"),
      v.literal("POLICY_BLOCKED"),
      v.literal("ELIGIBILITY_REVIEWED"),
      v.literal("DEFERRED"),
      v.literal("DISMISSED"),
      v.literal("RESTORED"),
      v.literal("CONVERSION_STARTED"),
      v.literal("ARTIFACT_GENERATED"),
      v.literal("ARTIFACT_VALIDATED"),
      v.literal("REVIEW_REQUESTED"),
      v.literal("APPROVED"),
      v.literal("EVALUATED"),
      v.literal("EVALUATION_SKIPPED"),
      v.literal("VERIFIED"),
      v.literal("UPDATED"),
      v.literal("VALIDATED"),
      v.literal("DISABLED"),
      v.literal("ARCHIVED"),
      v.literal("CLONED"),
      v.literal("VERSION_CREATED"),
      v.literal("EXECUTION_STARTED"),
      v.literal("EXECUTION_COMPLETED"),
      v.literal("EXECUTION_FAILED"),
      v.literal("RECEIPT_CREATED"),
      v.literal("FINALIZED")
    ),
    actorId: v.string(),
    actorIdentitySource: v.optional(v.union(
      v.literal("CLIENT_ASSERTED_TRUSTED_OPERATOR"),
      v.literal("AUTHENTICATED_OPERATOR"),
      v.literal("LOCAL_DEMO_OPERATOR"),
      v.literal("SYSTEM"),
    )),
    reason: v.string(),
    policyVersion: v.string(),
    definitionVersion: v.number(),
    decidedAt: v.number(),
    entityType: v.optional(v.string()),
    entityId: v.optional(v.string()),
    previousState: v.optional(v.string()),
    newState: v.optional(v.string()),
    correlationId: v.optional(v.string()),
    causationId: v.optional(v.string()),
    metadata: v.optional(v.any()),
  })
    .index("by_project", ["projectId"])
    .index("by_definition", ["automationDefinitionId"])
    .index("by_project_time", ["projectId", "decidedAt"]),

  automationConversionDrafts: defineTable({
    projectId: v.id("projects"),
    sourceSkillId: v.id("contextPackages"),
    sourceSkillVersionId: v.id("contextPackageVersions"),
    candidateId: v.string(),
    currentStep: v.number(),
    status: v.union(v.literal("IN_PROGRESS"), v.literal("COMPLETED"), v.literal("ABANDONED")),
    adapterType: v.optional(v.string()),
    configuration: v.any(),
    eligibilitySnapshot: v.any(),
    artifactPreview: v.optional(v.any()),
    validationResult: v.optional(v.any()),
    correlationId: v.string(),
    createdBy: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_skill", ["projectId", "sourceSkillId"])
    .index("by_correlation", ["correlationId"]),

  automationArtifacts: defineTable({
    projectId: v.id("projects"),
    sourceSkillId: v.id("contextPackages"),
    sourceSkillVersionId: v.id("contextPackageVersions"),
    adapterType: v.string(),
    mode: v.union(v.literal("GENERATED"), v.literal("LINKED")),
    repository: v.string(),
    branch: v.string(),
    workingDirectory: v.string(),
    path: v.string(),
    content: v.optional(v.string()),
    contentHash: v.string(),
    manifest: v.any(),
    validationStatus: v.union(v.literal("PENDING"), v.literal("PASSED"), v.literal("FAILED")),
    validationFindings: v.array(v.string()),
    createdBy: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_path", ["projectId", "repository", "path"])
    .index("by_skill", ["sourceSkillId"]),

  automationEvaluations: defineTable({
    projectId: v.id("projects"),
    automationDefinitionId: v.id("automationDefinitions"),
    workOrderId: v.optional(v.id("workOrders")),
    evaluationKey: v.string(),
    triggerType: v.string(),
    status: v.union(
      v.literal("CREATED"),
      v.literal("SKIPPED"),
      v.literal("AWAITING_APPROVAL"),
      v.literal("DISPATCHED"),
      v.literal("AWAITING_VERIFICATION"),
      v.literal("VERIFIED"),
      v.literal("REJECTED"),
      v.literal("FAILED")
    ),
    reason: v.string(),
    checks: v.any(),
    correlationId: v.string(),
    causationId: v.optional(v.string()),
    createdBy: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_definition", ["automationDefinitionId"])
    .index("by_evaluation_key", ["evaluationKey"])
    .index("by_work_order", ["workOrderId"]),

  releaseGateEvaluations: defineTable({
    deploymentId: v.id("deployments"),
    status: v.union(v.literal("PASS"), v.literal("WARN"), v.literal("FAIL")),
    mode: v.literal("SHADOW"),
    rationale: v.string(),
    evidenceRefs: v.array(v.string()),
    qcRunId: v.optional(v.id("qcRuns")),
    contextEvalRunId: v.optional(v.id("contextEvalRuns")),
    harnessPrCheckId: v.optional(v.id("harnessPrChecks")),
    automationKey: v.optional(v.string()),
    createdBy: v.optional(v.id("operators")),
    createdAt: v.number(),
  })
    .index("by_deployment", ["deploymentId"])
    .index("by_automation_key", ["automationKey"]),

  // -----------------------------------------------------------------------
  // SOFTWARE FACTORY: CODE RELEASES (exact merge -> staging verification)
  // -----------------------------------------------------------------------
  factoryReleases: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    workOrderId: v.id("workOrders"),
    workflowRunId: v.id("workflowRuns"),
    taskId: v.optional(v.id("tasks")),
    repositoryId: v.id("workspaceRepositories"),
    factoryDefinitionVersionId: v.optional(v.id("factoryDefinitionVersions")),
    environmentId: v.id("environments"),
    prEvaluationId: v.id("harnessPrChecks"),
    prUrl: v.string(),
    prNumber: v.optional(v.number()),
    sourceHeadSha: v.string(),
    mergeCommitSha: v.string(),
    mergeActor: v.optional(v.string()),
    mergedAt: v.number(),
    state: factoryReleaseState,
    deploymentApprovalStatus: v.union(
      v.literal("PENDING"),
      v.literal("APPROVED")
    ),
    deploymentApprovedBy: v.optional(v.string()),
    deploymentApprovedAt: v.optional(v.number()),
    deploymentApprovalRationale: v.optional(v.string()),
    deploymentProvider: v.optional(v.string()),
    providerDeploymentId: v.optional(v.string()),
    deploymentAttemptCount: v.optional(v.number()),
    deploymentUrl: v.optional(v.string()),
    provenanceUrl: v.optional(v.string()),
    smokeUrl: v.optional(v.string()),
    healthUrl: v.optional(v.string()),
    deployedAt: v.optional(v.number()),
    redeployedAt: v.optional(v.number()),
    verifiedAt: v.optional(v.number()),
    rolledBackAt: v.optional(v.number()),
    restoredCommitSha: v.optional(v.string()),
    blockingIssue: v.optional(v.string()),
    requiredHumanAction: v.optional(v.string()),
    verificationAttemptCount: v.number(),
    productionEnvironmentId: v.optional(v.id("environments")),
    productionState: v.optional(factoryProductionReleaseState),
    productionApprovalStatus: v.optional(v.union(
      v.literal("PENDING"),
      v.literal("APPROVED")
    )),
    productionApprovedBy: v.optional(v.string()),
    productionApprovedAt: v.optional(v.number()),
    productionApprovalRationale: v.optional(v.string()),
    productionDeploymentProvider: v.optional(v.string()),
    productionProviderDeploymentId: v.optional(v.string()),
    productionDeploymentUrl: v.optional(v.string()),
    productionProvenanceUrl: v.optional(v.string()),
    productionSmokeUrl: v.optional(v.string()),
    productionHealthUrl: v.optional(v.string()),
    productionDeployedAt: v.optional(v.number()),
    productionVerifiedAt: v.optional(v.number()),
    productionVerificationAttemptCount: v.optional(v.number()),
    productionPromotedAt: v.optional(v.number()),
    productionPromotionProviderRef: v.optional(v.string()),
    productionPromotionUrl: v.optional(v.string()),
    productionRolledBackAt: v.optional(v.number()),
    productionRestoredCommitSha: v.optional(v.string()),
    productionRollbackProviderRef: v.optional(v.string()),
    productionBlockingIssue: v.optional(v.string()),
    productionRequiredHumanAction: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_state", ["projectId", "state"])
    .index("by_work_order", ["workOrderId"])
    .index("by_pr_evaluation", ["prEvaluationId"])
    .index("by_merge_sha", ["repositoryId", "mergeCommitSha"])
    .index("by_environment", ["environmentId"]),

  factoryReleaseEvidence: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    releaseId: v.id("factoryReleases"),
    kind: factoryReleaseEvidenceKind,
    status: v.union(
      v.literal("PASS"),
      v.literal("FAIL"),
      v.literal("INFO")
    ),
    subjectSha: v.string(),
    providerRef: v.optional(v.string()),
    evidenceUrl: v.optional(v.string()),
    httpStatus: v.optional(v.number()),
    latencyMs: v.optional(v.number()),
    contentDigest: v.optional(v.string()),
    summary: v.string(),
    actorType: actorType,
    actorId: v.optional(v.string()),
    idempotencyKey: v.string(),
    metadata: v.optional(v.any()),
    createdAt: v.number(),
  })
    .index("by_release", ["releaseId", "createdAt"])
    .index("by_project", ["projectId", "createdAt"])
    .index("by_idempotency", ["idempotencyKey"]),

  // -----------------------------------------------------------------------
  // SOFTWARE FACTORY: INCIDENT COMMAND
  // Thin authority projection over existing evidence. Source records remain
  // authoritative and are referenced, never copied into an incident store.
  // -----------------------------------------------------------------------
  factoryIncidents: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    repositoryId: v.optional(v.id("workspaceRepositories")),
    incidentKey: v.string(),
    sourceFingerprint: v.string(),
    title: v.string(),
    summary: v.string(),
    severity: factoryIncidentSeverityValidator,
    phase: factoryIncidentPhaseValidator,
    status: v.union(
      v.literal("OPEN"),
      v.literal("CONTAINED"),
      v.literal("RECOVERING"),
      v.literal("MONITORING"),
      v.literal("RESOLVED"),
    ),
    commanderActorId: v.optional(v.string()),
    businessImpact: v.string(),
    recoveryObjective: v.string(),
    containmentState: v.union(
      v.literal("UNCONTAINED"),
      v.literal("CONTAINED"),
      v.literal("RESTORED"),
    ),
    authorityRestored: v.boolean(),
    currentSequence: v.number(),
    createdByType: v.union(
      v.literal("HUMAN"),
      v.literal("AGENT"),
      v.literal("SERVICE"),
    ),
    createdBy: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
    resolvedAt: v.optional(v.number()),
  })
    .index("by_project", ["projectId", "updatedAt"])
    .index("by_project_status", ["projectId", "status", "updatedAt"])
    .index("by_project_source", ["projectId", "sourceFingerprint"])
    .index("by_repository", ["repositoryId", "updatedAt"])
    .index("by_incident_key", ["incidentKey"]),

  // Restart-safe repository dispatch admission. Absence means ENABLED; a row
  // exists only after the first canonical Incident Command actuation.
  repositoryDispatchControls: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    repositoryId: v.id("workspaceRepositories"),
    admission: repositoryDispatchAdmissionValidator,
    // Incident that last changed or reaffirmed this projection. Retained after
    // resume so an expired restoration observation can be safely reissued.
    controlledByIncidentId: v.optional(v.id("factoryIncidents")),
    activeRequestId: v.optional(v.string()),
    generation: v.number(),
    updatedBy: v.string(),
    updatedAt: v.number(),
  })
    .index("by_repository", ["repositoryId"])
    .index("by_project", ["projectId", "updatedAt"]),

  // Durable, current, incident-scoped authority that must precede restoration.
  factoryIncidentControlAuthorizations: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    repositoryId: v.id("workspaceRepositories"),
    incidentId: v.id("factoryIncidents"),
    operation: v.literal("RESUME_REPOSITORY_DISPATCH"),
    authorityActorId: v.string(),
    authoritySequence: v.number(),
    authorityExpiresAt: v.number(),
    idempotencyKey: v.string(),
    reason: v.string(),
    consumedByRequestId: v.optional(v.string()),
    consumedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_incident_sequence", ["incidentId", "authoritySequence", "createdAt"])
    .index("by_project", ["projectId", "createdAt"])
    .index("by_incident_idempotency", ["incidentId", "idempotencyKey"]),

  // Append-only command/ack/effect evidence. Only the independent observer
  // may produce EFFECT_OBSERVED rows.
  factoryIncidentControlReceipts: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    repositoryId: v.id("workspaceRepositories"),
    incidentId: v.id("factoryIncidents"),
    controlKey: v.literal("PAUSE_REPOSITORY_DISPATCH"),
    operation: repositoryDispatchOperationValidator,
    receiptType: factoryIncidentControlReceiptTypeValidator,
    requestId: v.string(),
    authorityActorId: v.string(),
    authoritySequence: v.number(),
    authorityExpiresAt: v.number(),
    producerId: v.string(),
    initiatedByActorId: v.optional(v.string()),
    restorationAuthorizationId: v.optional(v.id("factoryIncidentControlAuthorizations")),
    expectedAdmission: repositoryDispatchAdmissionValidator,
    observedAdmission: v.optional(repositoryDispatchAdmissionValidator),
    predecessorReceiptId: v.optional(v.id("factoryIncidentControlReceipts")),
    result: v.union(v.literal("PASS"), v.literal("FAIL")),
    runtimeContractVersion: v.number(),
    createdAt: v.number(),
  })
    .index("by_incident", ["incidentId", "createdAt"])
    .index("by_project", ["projectId", "createdAt"])
    .index("by_repository", ["repositoryId", "createdAt"])
    .index("by_incident_request_type", ["incidentId", "requestId", "receiptType"]),

  factoryIncidentTransitions: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    incidentId: v.id("factoryIncidents"),
    sequence: v.number(),
    fromPhase: v.optional(factoryIncidentPhaseValidator),
    toPhase: factoryIncidentPhaseValidator,
    decisionKind: v.union(
      v.literal("DETECTION"),
      v.literal("COMMANDER_ASSIGNED"),
      v.literal("CONTAINMENT"),
      v.literal("PHASE_ADVANCE"),
      v.literal("RESTORATION"),
      v.literal("CORRECTIVE_WORK"),
      v.literal("MEASUREMENT"),
      v.literal("RESOLUTION"),
    ),
    actorType: v.union(
      v.literal("HUMAN"),
      v.literal("AGENT"),
      v.literal("SERVICE"),
    ),
    actorId: v.string(),
    reason: v.string(),
    evidenceRefs: v.array(factoryIncidentEvidenceRefValidator),
    containmentActions: v.array(factoryIncidentContainmentActionValidator),
    controlExecutions: v.optional(v.array(factoryIncidentControlExecutionValidator)),
    // Read-only compatibility for pre-v50 local qualification records.
    controlReferences: v.optional(v.array(v.string())),
    idempotencyKey: v.string(),
    createdAt: v.number(),
  })
    .index("by_incident", ["incidentId", "sequence"])
    .index("by_project", ["projectId", "createdAt"])
    .index("by_idempotency", ["idempotencyKey"]),

  factoryIncidentProposals: defineTable({
    tenantId: v.optional(v.id("tenants")),
    projectId: v.id("projects"),
    incidentId: v.id("factoryIncidents"),
    kind: factoryIncidentProposalKindValidator,
    summary: v.string(),
    evidenceRefs: v.array(factoryIncidentEvidenceRefValidator),
    containmentActions: v.array(factoryIncidentContainmentActionValidator),
    createdByService: v.string(),
    serviceCommandReceiptId: v.optional(v.id("serviceCommandReceipts")),
    status: v.union(
      v.literal("OPEN"),
      v.literal("ACCEPTED"),
      v.literal("REJECTED"),
    ),
    decidedBy: v.optional(v.string()),
    decidedAt: v.optional(v.number()),
    decisionReason: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_incident", ["incidentId", "createdAt"])
    .index("by_project_status", ["projectId", "status", "createdAt"]),

  // -------------------------------------------------------------------------
  // KNOWLEDGE GRAPH (Agentic-KB Graphify overlay + future Obsidian sync)
  // -------------------------------------------------------------------------
  knowledgeGraphNodes: defineTable({
    projectId: v.optional(v.id("projects")),
    source: v.union(
      v.literal("agentic-kb"),
      v.literal("obsidian"),
      v.literal("mission-control")
    ),
    externalId: v.string(),
    label: v.string(),
    fileType: v.optional(v.string()),
    sourceFile: v.optional(v.string()),
    community: v.optional(v.number()),
    metadata: v.optional(v.any()),
    importedAt: v.number(),
  })
    .index("by_project_source", ["projectId", "source"])
    .index("by_source", ["source"])
    .index("by_external", ["source", "externalId"]),

  knowledgeGraphEdges: defineTable({
    projectId: v.optional(v.id("projects")),
    source: v.union(
      v.literal("agentic-kb"),
      v.literal("obsidian"),
      v.literal("mission-control")
    ),
    externalId: v.string(),
    fromExternalId: v.string(),
    toExternalId: v.string(),
    relation: v.string(),
    confidence: v.optional(v.string()),
    confidenceScore: v.optional(v.number()),
    weight: v.optional(v.number()),
    sourceFile: v.optional(v.string()),
    importedAt: v.number(),
  })
    .index("by_project_source", ["projectId", "source"])
    .index("by_source", ["source"])
    .index("by_from", ["source", "fromExternalId"])
    .index("by_to", ["source", "toExternalId"]),

  knowledgeGraphHyperedges: defineTable({
    projectId: v.optional(v.id("projects")),
    source: v.union(
      v.literal("agentic-kb"),
      v.literal("obsidian"),
      v.literal("mission-control")
    ),
    externalId: v.string(),
    label: v.string(),
    nodeExternalIds: v.array(v.string()),
    relation: v.string(),
    confidence: v.optional(v.string()),
    confidenceScore: v.optional(v.number()),
    sourceFile: v.optional(v.string()),
    importedAt: v.number(),
  })
    .index("by_project_source", ["projectId", "source"])
    .index("by_source", ["source"])
    .index("by_external", ["source", "externalId"]),
};

type MissionControlSchemaTables = typeof schemaTablesPartOne & typeof schemaTablesPartTwo;
const schemaTables: MissionControlSchemaTables = { ...schemaTablesPartOne, ...schemaTablesPartTwo };
const schema: SchemaDefinition<MissionControlSchemaTables, true> = defineSchema(schemaTables);

export default schema;
