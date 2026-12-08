/**
 * Typed Convex API surface used by the orchestration server.
 * Centralizes function paths so schema/API renames are updated in one place.
 */

export const ConvexQueries = {
  tasks: {
    listByStatus: "tasks:listByStatus",
    listAll: "tasks:listAll",
    coordinatorSnapshot: "tasks:coordinatorSnapshot",
  },
  agents: {
    listAll: "agents:listAll",
  },
  gatewayConnection: {
    get: "gatewayConnection:get",
  },
  workflowRuns: {
    list: "workflowRuns:list",
    get: "workflowRuns:get",
    getInspector: "workflowRuns:getInspector",
    listEvents: "workflowRuns:listEvents",
    listArtifacts: "workflowRuns:listArtifacts",
  },
  workOrders: {
    get: "workOrders:get",
    approvalQueue: "workOrders:approvalQueue",
    revisionHistory: "workOrders:revisionHistory",
    governanceValidity: "workOrders:governanceValidity",
    listExpiredApprovals: "workOrders:listExpiredApprovals",
    listStaleEvidence: "workOrders:listStaleEvidence",
  },
  skillAutomations: {
    getExecutionManifest: "skillAutomations:getExecutionManifest",
  },
  missions: {
    get: "missions:get",
  },
  factoryConfiguration: {
    getActiveForWorkOrder: "factory/configuration:getActiveForWorkOrder",
  },
  githubAppConnections: {
    getRepositoryReadiness: "githubAppConnections:getRepositoryReadiness",
  },
  executionIntents: {
    get: "executionIntents:get",
    listEvents: "executionIntents:listEvents",
  },
} as const;

export const ConvexActions = {
  serviceCommands: {
    bindGithubInstallation: "serviceCommands:bindGithubInstallation",
    ingestGithubPrEvidence: "serviceCommands:ingestGithubPrEvidence",
    dispatchWorkOrder: "serviceCommands:dispatchWorkOrder",
    verifyAcceptedCandidate: "serviceCommands:verifyAcceptedCandidate",
    listValidatorHandoffs: "serviceCommands:listValidatorHandoffs",
    requestWorkOrderRevision: "serviceCommands:requestWorkOrderRevision",
    ingestReceiptPacket: "serviceCommands:ingestReceiptPacket",
    claimFactoryAttempt: "serviceCommands:claimFactoryAttempt",
    renewFactoryAttempt: "serviceCommands:renewFactoryAttempt",
    reportFactoryAttempt: "serviceCommands:reportFactoryAttempt",
    recordGovernedMcpReceipt: "serviceCommands:recordGovernedMcpReceipt",
    persistInferenceIntent: "serviceCommands:persistInferenceIntent",
    claimInferenceIntent: "serviceCommands:claimInferenceIntent",
    appendInferenceReceipt: "serviceCommands:appendInferenceReceipt",
    appendInferenceReconciliation: "serviceCommands:appendInferenceReconciliation",
    authorizeFactoryPublication: "serviceCommands:authorizeFactoryPublication",
    claimVerificationAttempt: "serviceCommands:claimVerificationAttempt",
    renewVerificationAttempt: "serviceCommands:renewVerificationAttempt",
    reportVerificationAttempt: "serviceCommands:reportVerificationAttempt",
    recordReviewDecisionCandidate: "serviceCommands:recordReviewDecisionCandidate",
    recordResidualReviewAnalysis: "serviceCommands:recordResidualReviewAnalysis",
    listFactorySandboxReconcileCandidates: "serviceCommands:listFactorySandboxReconcileCandidates",
    reportFactorySandboxReconcile: "serviceCommands:reportFactorySandboxReconcile",
    reportExactModelRouteHealth: "serviceCommands:reportExactModelRouteHealth",
    reportFactoryHost: "serviceCommands:reportFactoryHost",
    claimExecution: "serviceCommands:claimExecution",
    heartbeatExecution: "serviceCommands:heartbeatExecution",
    reportExecution: "serviceCommands:reportExecution",
    finalizeExecution: "serviceCommands:finalizeExecution",
    claimMissionPlanningRun: "serviceCommands:claimMissionPlanningRun",
    renewMissionPlanningRun: "serviceCommands:renewMissionPlanningRun",
    reportMissionPlanningRun: "serviceCommands:reportMissionPlanningRun",
    inspectMissionIntentContributions: "serviceCommands:inspectMissionIntentContributions",
    draftMissionIntentContribution: "serviceCommands:draftMissionIntentContribution",
  },
} as const;

export const ConvexMutations = {
  context: {
    activateForWorkflowRun: "context/activation:activateForWorkflowRun",
  },
  coordinator: {
    decomposeTask: "coordinator:decomposeTask",
  },
  workOrders: {
    requestApprovalDecision: "workOrders:requestApprovalDecision",
    decideApprovalDecision: "workOrders:decideApprovalDecision",
    recordVerificationReceipt: "workOrders:recordVerificationReceipt",
    accept: "workOrders:accept",
    requestWorkOrderRevision: "workOrders:requestWorkOrderRevision",
    approveWorkOrderRevision: "workOrders:approveWorkOrderRevision",
    reopenWorkOrder: "workOrders:reopenWorkOrder",
    supersedeWorkOrder: "workOrders:supersedeWorkOrder",
    expireGovernanceRecords: "workOrders:expireGovernanceRecords",
  },
  softwareFactoryControlPlane: {
    bindExecutor: "softwareFactoryControlPlane:bindExecutor",
  },
  missions: {
    recordHandoff: "missions:recordHandoff",
    recordValidationResult: "missions:recordValidationResult",
    accept: "missions:accept",
  },
  workflowRuns: {
    linkArtifactToVerificationReceipt: "workflowRuns:linkArtifactToVerificationReceipt",
    updateStatus: "workflowRuns:updateStatus",
    requestCancellation: "workflowRuns:requestCancellation",
  },
  automationExecutions: {
    claim: "automationExecutions:claim",
    renew: "automationExecutions:renew",
    requestCancellation: "automationExecutions:requestCancellation",
    finish: "automationExecutions:finish",
  },
  skillAutomations: {
    recordExecutionResult: "skillAutomations:recordExecutionResult",
    finalizeVerification: "skillAutomations:finalizeVerification",
  },
  taskRouter: {
    autoAssign: "taskRouter:autoAssign",
  },
  alerts: {
    create: "alerts:create",
  },
  workspaceHostBindings: {
    report: "workspaceHostBindings:report",
  },
  executionIntents: {
    intake: "executionIntents:intake",
  },
} as const;
