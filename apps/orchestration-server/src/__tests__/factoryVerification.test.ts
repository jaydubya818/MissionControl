import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { executeIndependentVerification } from "../factoryVerification.js";

const cleanup: string[] = [];
afterEach(async () => {
  await Promise.all(cleanup.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

function specification(commandClass = "TEST", args = ["-e", "console.log('ok')"]) {
  return {
    riskLevel: "MEDIUM",
    riskReasons: ["bounded test"],
    requiredApprovals: [],
    acceptanceCriteria: [{ id: "ac-1", title: "Independent check passes", requiredEvidence: [{ category: "TEST_RESULT", minimumCount: 1, independent: true }] }],
    negativeConstraints: [],
    changeBudget: {
      maxFilesChanged: 2, maxLinesChanged: 20, allowedPaths: ["src/**"], deniedPaths: [],
      allowedCommandClasses: ["TEST"], prohibitedCommandClasses: ["DESTRUCTIVE", "PUBLISH"],
      allowDependencyChanges: false, allowSchemaChanges: false, allowMigrations: false, allowInfrastructureChanges: false,
    },
    verificationContract: { schemaVersion: 1, enforcementMode: "ENFORCED", requireHumanReview: false, checks: [{
      id: "command", name: "Independent command", category: "UNIT_TEST", verifierId: "factory-command/v1", mandatory: true,
      acceptanceCriterionIds: ["ac-1"], evidenceCategory: "TEST_RESULT",
      command: { executable: "node", args, commandClass, timeoutMs: 5_000 },
    }] },
  };
}

async function execute(spec: any) {
  const repositoryRoot = await mkdtemp(path.join(tmpdir(), "mc-factory-verification-"));
  cleanup.push(repositoryRoot);
  return await executeIndependentVerification({
    workflowRunId: "run-1", workOrderId: "wo-1", workOrderRevisionNumber: 1,
    title: "Verify", specification: spec, repositoryRoot,
    candidate: { sourceRevision: "base", candidateRevision: "head", changedFiles: ["src/a.ts"], deletedFiles: [], linesAdded: 2, linesDeleted: 1, diff: "+export const a = 1;" },
  });
}

describe("Factory independent command verification", () => {
  it("produces independent evidence for an allowlisted command", async () => {
    const result = await execute(specification());
    expect(result.verdict).toBe("VERIFIED");
    expect(result.checks.find((check) => check.checkId === "command")).toMatchObject({ status: "PASS", metadata: { policyDecision: "APPROVED" } });
  });

  it("fails closed for prohibited command authority", async () => {
    const result = await execute(specification("PUBLISH"));
    expect(result.verdict).toBe("NOT_VERIFIED");
    expect(result.checks.find((check) => check.checkId === "command")).toMatchObject({ status: "FAIL", metadata: { commandDenied: true } });
  });
  it("never passes the frozen to-do acceptance check against a candidate it cannot build and run", async () => {
    const spec: any = specification();
    spec.verificationContract.checks.push({
      id: "todo-independent-browser-acceptance", name: "Independent browser acceptance", category: "ACCEPTANCE",
      verifierId: "mc-todo-acceptance-browser/v1", mandatory: true, acceptanceCriterionIds: ["ac-1"], evidenceCategory: "BROWSER_RESULT",
    });
    const result = await execute(spec);
    const acceptance = result.checks.find((check) => check.checkId === "todo-independent-browser-acceptance");
    expect(acceptance).toBeDefined();
    expect(acceptance!.status).not.toBe("PASS");
    expect(acceptance!.evidence[0]).toMatchObject({ producer: { id: "mc-todo-acceptance-browser/v1", definitionAuthority: "INDEPENDENT" } });
    expect(result.verdict).not.toBe("VERIFIED");
  }, 60_000);

  it("fails closed when a mandatory check names an unregistered verifier", async () => {
    const spec: any = specification();
    spec.verificationContract.checks.push({
      id: "unknown", name: "Unknown verifier", category: "ACCEPTANCE", verifierId: "invented-verifier/v9",
      mandatory: true, acceptanceCriterionIds: ["ac-1"], evidenceCategory: "BROWSER_RESULT",
    });
    expect((await execute(spec)).verdict).not.toBe("VERIFIED");
  });
});
