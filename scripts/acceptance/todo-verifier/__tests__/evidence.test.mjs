import { describe, expect, it } from "vitest";
import { readContractFiles } from "../lib/contract.mjs";
import { EVIDENCE_SCHEMA, assessEvidence, sealEvidence, subjectIssues, verdictFor } from "../lib/evidence.mjs";
import { DEFAULT_CONTRACT, DEFAULT_LOCK } from "../lib/identity.mjs";

const { contract, digest } = readContractFiles({ contractPath: DEFAULT_CONTRACT, lockPath: DEFAULT_LOCK });
const COMMIT = "a".repeat(40);
const ARTIFACT = `sha256:${"b".repeat(64)}`;
const VERIFIER = `sha256:${"c".repeat(64)}`;
const NOW = Date.parse("2026-11-29T12:00:00.000Z");

function evidence(overrides = {}, resultStatus = () => "PASS") {
  const results = contract.criteria.map((criterion) => ({ criterionId: criterion.id, status: resultStatus(criterion.id), assertions: [] }));
  const criteriaSelection = overrides.criteriaSelection ?? "ALL";
  return sealEvidence({
    schema: EVIDENCE_SCHEMA,
    evidenceId: "00000000-0000-4000-8000-000000000000",
    contract: { contractId: contract.contractId, contractVersion: contract.contractVersion, digest },
    subject: { url: "http://127.0.0.1:4321/", repo: "jaydubya818/mc-qualification-todo", commit: COMMIT, artifactDigest: ARTIFACT },
    verifier: { digest: VERIFIER },
    criteriaSelection,
    startedAt: "2026-11-29T11:58:00.000Z",
    completedAt: "2026-11-29T11:59:00.000Z",
    results,
    verdict: verdictFor({ contract, results, criteriaSelection }),
    ...overrides,
  });
}

const expected = (overrides = {}) => ({
  repo: "jaydubya818/mc-qualification-todo", commit: COMMIT, artifactDigest: ARTIFACT, contractDigest: digest, verifierDigest: VERIFIER, ...overrides,
});
const assess = (doc, exp = expected(), options = {}) => assessEvidence(doc, exp, { contract, now: NOW, ...options });

describe("assessEvidence (staleness and integrity)", () => {
  it("accepts PASS evidence bound to exactly this candidate", () => {
    expect(assess(evidence())).toEqual({ status: "CURRENT", reasons: [], verdict: "PASS", acceptable: true });
  });

  it("treats repository identity case-insensitively, like canonicalRepositoryKey", () => {
    expect(assess(evidence(), expected({ repo: " JayDubya818/MC-Qualification-Todo " })).status).toBe("CURRENT");
  });

  it.each([
    ["commit", { commit: "d".repeat(40) }, /commit/],
    ["artifact digest", { artifactDigest: `sha256:${"e".repeat(64)}` }, /artifact digest/],
    ["repository", { repo: "jaydubya818/other-repo" }, /repository/],
    ["contract digest", { contractDigest: `sha256:${"f".repeat(64)}` }, /contract digest/],
    ["verifier build", { verifierDigest: `sha256:${"9".repeat(64)}` }, /verifier digest/],
    ["candidate URL", { url: "http://127.0.0.1:9999/" }, /url/],
  ])("rejects evidence for a different %s as STALE", (_label, override, reason) => {
    const result = assess(evidence(), expected(override));
    expect(result.status).toBe("STALE");
    expect(result.acceptable).toBe(false);
    expect(result.reasons.join("\n")).toMatch(reason);
  });

  it("rejects evidence older than the permitted age as STALE", () => {
    const result = assess(evidence(), expected(), { maxAgeMs: 30_000 });
    expect(result.status).toBe("STALE");
    expect(assess(evidence(), expected(), { maxAgeMs: 3_600_000 }).status).toBe("CURRENT");
  });

  it("rejects evidence altered after sealing as INVALID", () => {
    const failing = evidence({}, (id) => (id === "TODO-SAFE-01" ? "FAIL" : "PASS"));
    const forged = { ...failing, verdict: "PASS", results: failing.results.map((result) => ({ ...result, status: "PASS" })) };
    const result = assess(forged);
    expect(result.status).toBe("INVALID");
    expect(result.reasons.join("\n")).toMatch(/altered after sealing/);
  });

  it("rejects resealed evidence whose verdict contradicts its results as INVALID", () => {
    const doc = evidence({}, (id) => (id === "TODO-CNT-01" ? "FAIL" : "PASS"));
    const resealed = sealEvidence({ ...doc, verdict: "PASS" });
    expect(assess(resealed).reasons.join("\n")).toMatch(/recorded verdict PASS differs from recomputed FAIL/);
  });

  it("rejects subset runs and missing criteria as INVALID", () => {
    const subset = evidence({ criteriaSelection: ["TODO-SAFE-01"] });
    expect(assess(subset).status).toBe("INVALID");
    const doc = evidence();
    const missing = sealEvidence({ ...doc, results: doc.results.filter((result) => result.criterionId !== "TODO-A11Y-01") });
    const result = assess(missing);
    expect(result.status).toBe("INVALID");
    expect(result.reasons.join("\n")).toMatch(/missing criterion results: TODO-A11Y-01/);
  });

  it("rejects inconsistent or future timestamps as INVALID", () => {
    expect(assess(evidence({ completedAt: "2026-11-29T11:00:00.000Z" })).status).toBe("INVALID");
    expect(assess(evidence({ completedAt: "2026-11-30T00:00:00.000Z" })).reasons.join("\n")).toMatch(/future/);
  });

  it("reports CURRENT but not acceptable when the verdict is FAIL", () => {
    const result = assess(evidence({}, (id) => (id === "TODO-KBD-02" ? "FAIL" : "PASS")));
    expect(result).toMatchObject({ status: "CURRENT", verdict: "FAIL", acceptable: false });
  });

  it("treats ERROR results as not passing", () => {
    expect(assess(evidence({}, (id) => (id === "TODO-PER-04" ? "ERROR" : "PASS")))).toMatchObject({ verdict: "FAIL", acceptable: false });
  });
});

describe("subjectIssues", () => {
  it("accepts a well-formed binding", () => {
    expect(subjectIssues({ url: "https://todo.example.test/", repo: "owner/name", commit: COMMIT, artifactDigest: ARTIFACT })).toEqual([]);
  });

  it("rejects abbreviated commits, untyped digests, bad repos and non-http URLs", () => {
    const issues = subjectIssues({ url: "file:///tmp/index.html", repo: "https://github.com/owner/name", commit: "abc1234", artifactDigest: "b".repeat(64) });
    expect(issues).toHaveLength(4);
  });
});
