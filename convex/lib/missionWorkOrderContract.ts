import {
  validatorVerificationSource,
  type MissionPlanAssertionInput,
  type MissionPlanBlueprintInput,
} from "./missionPlan";
import { specVerificationCheckId, type MissionSpecContent } from "./missionSpec";

const DEFAULT_DENIED_PATHS = [
  ".env*",
  ".github/workflows/**",
] as const;

/**
 * Read-only budget for validators. An enforced verification contract requires
 * a change budget, and the schema needs a positive file/line limit, but an
 * empty allowedPaths means the validator may not write anything.
 */
function readOnlyValidatorChangeBudget(commandClass: string) {
  return {
    maxFilesChanged: 1,
    maxLinesChanged: 1,
    allowedPaths: [] as string[],
    deniedPaths: [...DEFAULT_DENIED_PATHS],
    allowedCommandClasses: [commandClass],
    prohibitedCommandClasses: [...PROHIBITED_COMMAND_CLASSES],
    allowDependencyChanges: false,
    allowSchemaChanges: false,
    allowMigrations: false,
    allowInfrastructureChanges: false,
  };
}

const PROHIBITED_COMMAND_CLASSES = [
  "DESTRUCTIVE",
  "PRODUCTION_ACCESS",
  "SECRETS_ACCESS",
  "PUBLISH",
  "INFRASTRUCTURE",
  "MIGRATION",
] as const;

function unique(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))].sort();
}


type ContractVerification = NonNullable<
  NonNullable<MissionPlanBlueprintInput["implementationPolicy"]>["independentVerification"]
>;

/**
 * Frozen Policy V2 verification contract. Shared by implementation WorkOrders
 * and by read-only validators so a verification WorkOrder can never be
 * released without one.
 */
function buildVerificationContract(input: {
  verification: ContractVerification;
  linkedAssertions: MissionPlanAssertionInput[];
  specVerificationChecks: Array<Record<string, unknown> & { id: string }>;
  riskLevel: MissionPlanBlueprintInput["riskLevel"];
}) {
  const { verification } = input;
  const verificationCheckId = "mission:independent-verification";
  const command = {
    executable: verification.executable,
    args: verification.args,
    commandClass: verification.commandClass,
    timeoutMs: verification.timeoutMs,
  };
  return {
    schemaVersion: 2,
    enforcementMode: "ENFORCED" as const,
    checks: [{
      id: verificationCheckId,
      name: "Mission independent candidate verification",
      category: verification.category,
      verifierId: "factory-command/v1",
      mandatory: true,
      acceptanceCriterionIds: input.linkedAssertions.map((assertion) => assertion.assertionId),
      evidenceCategory: verification.evidenceCategory,
      command,
    }, ...input.specVerificationChecks.map((check) => ({
      ...check,
      verifierId: "factory-command/v1",
      command,
    }))],
    requiredRisks: [{
      id: "mission:exact-candidate-integrity",
      description: "The published candidate may differ from the exact immutable subject independently verified for acceptance.",
      severity: input.riskLevel,
      source: "HUMAN_APPROVED" as const,
      requiredEvidenceIds: [verificationCheckId],
    }],
    requireHumanReview: false,
    independence: {
      required: true,
      minimumBoundary: "SEPARATE_ATTEMPT" as const,
    },
  };
}

/**
 * Compiles approved Mission intent into the existing verification-first
 * WorkOrder contract. This function is deliberately pure so plan submission,
 * release, tests, and operator projections share the same deterministic shape.
 */
export function compileMissionWorkOrderContract(input: {
  blueprint: MissionPlanBlueprintInput;
  assertions: MissionPlanAssertionInput[];
  rollbackApproach?: string;
  codeScopes: Array<{ includePaths: string[]; excludePaths: string[] }>;
  spec?: MissionSpecContent;
  /** Every blueprint of the plan; required to derive a validator's verifier. */
  allBlueprints?: MissionPlanBlueprintInput[];
}) {
  const linkedAssertions = input.blueprint.assertionIds.map((assertionId) => {
    const assertion = input.assertions.find((candidate) => candidate.assertionId === assertionId);
    if (!assertion) throw new Error(`Mission WorkOrder references unknown assertion ${assertionId}`);
    return assertion;
  });
  const policy = input.blueprint.implementationPolicy;
  const specRequirements = input.spec
    ? [...input.spec.requirements, ...input.spec.nonFunctionalRequirements]
    : [];
  const linkedSpecRequirementIds = unique(linkedAssertions.flatMap((assertion) => assertion.sourceRequirementIds ?? []));
  const requirements = input.spec
    ? linkedSpecRequirementIds.map((requirementId) => {
      const requirement = specRequirements.find((candidate) => candidate.id === requirementId);
      if (!requirement) throw new Error(`Mission WorkOrder references unknown Spec requirement ${requirementId}`);
      const nonFunctional = "category" in requirement;
      return {
        id: requirement.id,
        title: requirement.title,
        description: requirement.description,
        type: nonFunctional ? "NON_FUNCTIONAL" as const : "FUNCTIONAL" as const,
        category: nonFunctional ? requirement.category : "FUNCTIONAL" as const,
        priority: requirement.priority,
      };
    })
    : linkedAssertions.map((assertion) => ({
      id: `requirement:${assertion.assertionId}`,
      title: assertion.title,
      description: assertion.outcome,
      type: "FUNCTIONAL" as const,
      category: "FUNCTIONAL" as const,
      priority: "MUST" as const,
    }));

  const verificationExpectations = input.spec?.verificationExpectations ?? [];
  const linkedVerificationExpectationIds = unique(linkedAssertions.flatMap((assertion) => assertion.sourceVerificationExpectationIds ?? []));
  const specVerificationChecks = linkedVerificationExpectationIds.map((expectationId) => {
    const expectation = verificationExpectations.find((candidate) => candidate.id === expectationId);
    if (!expectation) throw new Error(`Mission WorkOrder references unknown Spec verification expectation ${expectationId}`);
    return {
      id: specVerificationCheckId(expectation.id),
      name: expectation.title,
      category: expectation.category,
      mandatory: expectation.mandatory,
      acceptanceCriterionIds: linkedAssertions
        .filter((assertion) => assertion.sourceVerificationExpectationIds?.includes(expectation.id))
        .map((assertion) => assertion.assertionId),
      evidenceCategory: expectation.evidenceCategory,
    };
  });

  const acceptanceCriteria = linkedAssertions.map((assertion) => {
    const mappedExpectations = (assertion.sourceVerificationExpectationIds ?? [])
      .map((id) => verificationExpectations.find((candidate) => candidate.id === id))
      .filter(Boolean) as MissionSpecContent["verificationExpectations"];
    return {
      id: assertion.assertionId,
      title: assertion.title,
      description: `${assertion.passCondition} Evidence: ${assertion.requiredEvidence}`,
      requirementIds: input.spec ? unique(assertion.sourceRequirementIds ?? []) : [`requirement:${assertion.assertionId}`],
      requiredEvidence: mappedExpectations.length > 0
        ? mappedExpectations.map((expectation) => ({
          category: expectation.evidenceCategory,
          minimumCount: 1,
          independent: assertion.requiresIndependentValidation,
        }))
        : undefined,
      verificationMethod: assertion.verificationMethod,
      status: "PENDING" as const,
    };
  });

  if (input.blueprint.role === "VALIDATOR") {
    const verification = validatorVerificationSource(input.blueprint, input.allBlueprints ?? []);
    if (!verification) {
      throw new Error(`Validator WorkOrder ${input.blueprint.id} has no approved independent verifier to freeze; it cannot be released without a verification contract`);
    }
    return {
      requirements,
      acceptanceCriteria,
      requiredApprovals: [],
      changeBudget: readOnlyValidatorChangeBudget(verification.commandClass),
      verificationContract: buildVerificationContract({
        verification,
        linkedAssertions,
        specVerificationChecks,
        riskLevel: input.blueprint.riskLevel,
      }),
      metadata: {
        ...(input.rollbackApproach?.trim() ? { rollbackApproach: input.rollbackApproach.trim() } : {}),
        ...(linkedVerificationExpectationIds.length > 0 ? { specVerificationExpectationIds: linkedVerificationExpectationIds } : {}),
        independentVerification: {
          subject: "IMMUTABLE_CANDIDATE_SHA",
          verifierId: "factory-command/v1",
          minimumBoundary: "SEPARATE_ATTEMPT",
        },
        planApprovalRequirements: unique(input.blueprint.requiredApprovals),
      },
    };
  }

  if (!input.blueprint.isMutating || !policy) {
    const planApprovalRequirements = unique(input.blueprint.requiredApprovals);
    return {
      requirements,
      acceptanceCriteria,
      requiredApprovals: [],
      metadata: {
        ...(input.rollbackApproach?.trim() ? { rollbackApproach: input.rollbackApproach.trim() } : {}),
        ...(linkedVerificationExpectationIds.length > 0 ? { specVerificationExpectationIds: linkedVerificationExpectationIds } : {}),
        ...(planApprovalRequirements.length > 0 ? { planApprovalRequirements } : {}),
      },
    };
  }

  const rollbackApproach = input.rollbackApproach?.trim();
  if (!rollbackApproach) {
    throw new Error("Mutating Mission WorkOrders require an explicit rollback approach");
  }

  const verification = policy.independentVerification;
  if (!verification || !policy.maxFilesChanged || !policy.maxLinesChanged) {
    throw new Error("Mutating Mission WorkOrders require a fully specified independent verification and change budget policy");
  }
  const allowedPaths = unique(input.codeScopes.flatMap((scope) => scope.includePaths));
  const deniedPaths = unique([
    ...input.codeScopes.flatMap((scope) => scope.excludePaths),
    ...DEFAULT_DENIED_PATHS,
  ]);
  if (allowedPaths.length === 0) {
    throw new Error("Mutating Mission WorkOrders require at least one approved repository code scope");
  }
  return {
    requirements,
    acceptanceCriteria: acceptanceCriteria.map((criterion) => ({
      ...criterion,
      requiredEvidence: [
        ...(criterion.requiredEvidence ?? []),
        ...((criterion.requiredEvidence ?? []).some((evidence) =>
          evidence.category === verification.evidenceCategory && evidence.independent
        ) ? [] : [{ category: verification.evidenceCategory, minimumCount: 1, independent: true }]),
      ],
    })),
    positiveConstraints: unique(input.blueprint.constraints),
    negativeConstraints: [
      {
        id: "mission:no-production-access",
        type: "NO_PRODUCTION_ACCESS" as const,
        description: "The local Factory may not access production services or provider control planes.",
      },
      {
        id: "mission:no-plaintext-secrets",
        type: "NO_PLAINTEXT_SECRETS" as const,
        description: "The candidate and evidence may not contain plaintext credentials or secrets.",
      },
      {
        id: "mission:verification-contract-protected",
        type: "NO_VERIFICATION_CONFIG_CHANGES" as const,
        description: "The executor may not weaken or rewrite its frozen independent verification contract.",
      },
    ],
    changeBudget: {
      maxFilesChanged: policy.maxFilesChanged,
      maxLinesChanged: policy.maxLinesChanged,
      allowedPaths,
      deniedPaths,
      allowedCommandClasses: [verification.commandClass],
      prohibitedCommandClasses: [...PROHIBITED_COMMAND_CLASSES],
      allowDependencyChanges: false,
      allowSchemaChanges: false,
      allowMigrations: false,
      allowInfrastructureChanges: false,
    },
    verificationContract: buildVerificationContract({
      verification,
      linkedAssertions,
      specVerificationChecks,
      riskLevel: input.blueprint.riskLevel,
    }),
    // Mission Plan approval is the human authorization that releases this
    // exact, SHA-bound contract. Requiring another pre-dispatch HUMAN_REVIEW
    // turns one governed Plan gate into an unbounded series of duplicate human
    // gates. Final candidate acceptance remains separately human-owned.
    requiredApprovals: [],
    autonomyLevel: "LEVEL_2" as const,
    metadata: {
      rollbackApproach,
      independentVerification: {
        subject: "IMMUTABLE_CANDIDATE_SHA",
        verifierId: "factory-command/v1",
        minimumBoundary: "SEPARATE_ATTEMPT",
      },
      specVerificationExpectationIds: linkedVerificationExpectationIds,
      planApprovalRequirements: unique(input.blueprint.requiredApprovals),
    },
  };
}
