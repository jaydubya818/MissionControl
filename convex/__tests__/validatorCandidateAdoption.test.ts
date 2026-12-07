import { describe, expect, it } from "vitest";
import { buildValidatorCandidateAdoption } from "../lib/localCandidateRecovery";

const BASE = "a".repeat(40);
const CANDIDATE = "b".repeat(40);
const TREE = "c".repeat(40);

function predecessor() {
  return {
    _id: "attempt-wo1",
    _creationTime: 1,
    runId: "wo1-run",
    tenantId: "tenant-1",
    projectId: "project-1",
    missionId: "mission-1",
    missionRole: "WORKER",
    workOrderId: "wo-1",
    workOrderRevisionNumber: 5,
    workOrderRevisionId: "rev-wo1-5",
    verificationContractDigest: `sha256:${"1".repeat(64)}`,
    qualityContractDigest: `sha256:${"2".repeat(64)}`,
    repositoryId: "repo-1",
    attemptPurpose: "IMPLEMENTATION",
    status: "COMPLETED",
    executionPhase: "TERMINAL",
    executionBaseSha: BASE,
    headSha: CANDIDATE,
    treeSha: TREE,
    branch: "mc/wo-1",
    worktree: "/host/worktrees/wo1",
    executorInvocationId: "builder-invocation",
    executionClaimId: "builder-lease",
    parentTaskId: "task-wo1",
    candidateReadyAt: 100,
    verificationSubject: { digest: "sha256:old", subjectId: "old" },
    executionManifest: { causation: { workflowRunId: "wo1-run" }, repository: { baseSha: BASE } },
    executionManifestDigest: `sha256:${"e".repeat(64)}`,
    capabilityAuthorities: [{ id: "cap-1" }],
  };
}

const validator = {
  _id: "wo-2",
  tenantId: "tenant-1",
  projectId: "project-1",
  missionId: "mission-1",
  missionRole: "VALIDATOR",
  currentRevisionNumber: 2,
  currentRevisionId: "rev-wo2-2",
  verificationContractDigest: `sha256:${"3".repeat(64)}`,
  qualityContractDigest: `sha256:${"4".repeat(64)}`,
  repositoryId: "repo-1",
};

describe("buildValidatorCandidateAdoption", () => {
  const input = {
    predecessorAttempt: predecessor(),
    validatorWorkOrder: validator,
    adoptionRunId: "adopt-run",
    requestedAt: 5_000,
    actorId: "operator-1",
    reason: "Independent validation of the accepted candidate.",
  };

  it("re-homes the exact candidate under the validator WorkOrder without replaying the executor", () => {
    const row = buildValidatorCandidateAdoption(input);
    expect(row).toMatchObject({
      runId: "adopt-run",
      workOrderId: "wo-2",
      workOrderRevisionNumber: 2,
      workOrderRevisionId: "rev-wo2-2",
      verificationContractDigest: validator.verificationContractDigest,
      qualityContractDigest: validator.qualityContractDigest,
      missionId: "mission-1",
      missionRole: "VALIDATOR",
      attemptPurpose: "IMPLEMENTATION",
      status: "COMPLETED",
      isMutating: false,
      repositoryId: "repo-1",
      branch: "mc/wo-1",
      worktree: "/host/worktrees/wo1",
    });
    expect(row.metadata.validatorCandidateAdoption).toMatchObject({
      predecessorAttemptId: "attempt-wo1",
      predecessorWorkOrderId: "wo-1",
      predecessorExecutionManifestDigest: `sha256:${"e".repeat(64)}`,
      candidateSha: CANDIDATE,
      treeSha: TREE,
      sourceRevision: BASE,
      requestedBy: "operator-1",
      executorReplay: false,
    });
    expect(row.executionManifest.causation.workflowRunId).toBe("adopt-run");
    expect(row.executionManifest.repository.baseSha).toBe(BASE);
  });

  it("drops the predecessor's lease, invocation, subject and candidate identity so the caller must re-attest them", () => {
    const row = buildValidatorCandidateAdoption(input);
    for (const key of ["_id", "_creationTime", "executorInvocationId", "executionClaimId", "verificationSubject",
      "candidateReadyAt", "executionBaseSha", "headSha", "treeSha", "parentTaskId", "lease"]) {
      expect(row).not.toHaveProperty(key);
    }
  });

  it("refuses a predecessor that is not a completed exact Git candidate", () => {
    expect(() => buildValidatorCandidateAdoption({
      ...input, predecessorAttempt: { ...predecessor(), headSha: undefined },
    })).toThrow(/exact durable Git candidate/);
    expect(() => buildValidatorCandidateAdoption({
      ...input, predecessorAttempt: { ...predecessor(), status: "FAILED" },
    })).toThrow(/completed/i);
  });

  it("refuses a validator in another Mission, tenant, project or repository, or a non-validator role", () => {
    for (const patch of [{ missionId: "other" }, { tenantId: "other" }, { projectId: "other" }, { repositoryId: "other" }, { missionRole: "WORKER" }]) {
      expect(() => buildValidatorCandidateAdoption({
        ...input, validatorWorkOrder: { ...validator, ...patch },
      })).toThrow(/validator|scope/i);
    }
  });

  it("requires the validator's frozen verification contract digests", () => {
    expect(() => buildValidatorCandidateAdoption({
      ...input, validatorWorkOrder: { ...validator, verificationContractDigest: undefined },
    })).toThrow(/frozen verification contract/i);
  });
});
