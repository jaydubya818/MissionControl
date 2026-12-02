#!/usr/bin/env node
/**
 * Prints the WorkOrder / Verification Contract fragment the primary session binds when it
 * creates the to-do WorkOrder. Read-only: writes no record and contacts no deployment.
 *
 *   node scripts/acceptance/todo-verifier/workorder-binding.mjs
 *
 * Shapes follow convex/lib/workOrderSpecificationValidators.ts (acceptanceCriterionValidator,
 * verificationCheckValidator). The check deliberately has no `command`: FactoryCommandVerifier
 * would execute it inside the candidate checkout, which is exactly the authority this
 * verifier must not share with the implementing agents.
 */
import { assertFrozenContract, readContractFiles } from "./lib/contract.mjs";
import { VERIFIER_ID } from "./lib/criteria.mjs";
import { DEFAULT_CONTRACT, DEFAULT_LOCK, verifierIdentity } from "./lib/identity.mjs";

const files = readContractFiles({ contractPath: DEFAULT_CONTRACT, lockPath: DEFAULT_LOCK });
const frozen = assertFrozenContract(files);
const { contract } = files;
const criterionIds = contract.criteria.map((criterion) => criterion.id);

const fragment = {
  acceptanceContract: { ...frozen, path: "contracts/todo-acceptance/v1/acceptance-contract.json" },
  verifier: { verifierId: VERIFIER_ID, digest: verifierIdentity().digest, entryPoint: "scripts/acceptance/todo-verifier/verify.mjs" },
  workOrder: {
    acceptanceCriteria: contract.criteria.map((criterion) => ({
      id: criterion.id,
      title: criterion.title,
      description: `Frozen acceptance contract ${contract.contractId}@${contract.contractVersion} (${frozen.digest}).`,
      givenWhenThen: { given: criterion.given, when: criterion.when, then: criterion.then },
      requiredEvidence: [{ category: "BROWSER_RESULT", minimumCount: 1, independent: true, independenceLevel: "INDEPENDENT_REQUIRED" }],
      verificationMethod: "BROWSER",
      status: "PENDING",
    })),
    verificationContractCheck: {
      id: "todo-independent-browser-acceptance",
      // The name carries the acceptance contract identity so the WorkOrder's own
      // verificationContractDigest transitively commits to the frozen contract digest.
      name: `Independent browser acceptance ${contract.contractId}@${contract.contractVersion} ${frozen.digest}`,
      category: "ACCEPTANCE",
      verifierId: VERIFIER_ID,
      mandatory: true,
      acceptanceCriterionIds: criterionIds,
      evidenceCategory: "BROWSER_RESULT",
    },
    negativeConstraints: [
      { id: "no-verification-config-changes", type: "NO_VERIFICATION_CONFIG_CHANGES", description: "Implementation agents cannot alter the acceptance contract, its lock, or the verifier." },
      { id: "no-assertion-weakening", type: "NO_ASSERTION_WEAKENING", description: "Acceptance criteria are frozen by digest." },
    ],
  },
};
process.stdout.write(`${JSON.stringify(fragment, null, 2)}\n`);
