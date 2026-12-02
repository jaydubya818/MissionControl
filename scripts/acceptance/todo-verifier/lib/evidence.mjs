import { canonicalDigest } from "./contract.mjs";

export const EVIDENCE_SCHEMA = "mc.todo-acceptance-evidence/v1";
export const EVIDENCE_DIGEST_NAMESPACE = "mc.todo-acceptance-evidence/v1";

const REPOSITORY = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
const COMMIT = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const ARTIFACT_DIGEST = /^sha256:[a-f0-9]{64}$/;

/** Same normalisation as canonicalRepositoryKey in convex/lib/workspaceRepositories.ts. */
export function canonicalRepositoryKey(repository) {
  return String(repository ?? "").trim().toLowerCase();
}

export function subjectIssues({ url, repo, commit, artifactDigest }) {
  const issues = [];
  let parsed;
  try { parsed = new URL(url); } catch { issues.push("--url must be an absolute URL"); }
  if (parsed && !["http:", "https:"].includes(parsed.protocol)) issues.push("--url must use http or https");
  if (!REPOSITORY.test(String(repo ?? "").trim())) issues.push("--repo must be owner/name");
  if (!COMMIT.test(String(commit ?? ""))) issues.push("--commit must be a full lowercase 40- or 64-hex git object id");
  if (!ARTIFACT_DIGEST.test(String(artifactDigest ?? ""))) issues.push("--artifact-digest must be sha256:<64 lowercase hex>");
  return issues;
}

export function digestEvidence(evidence) {
  const { evidenceDigest: _omit, ...body } = evidence;
  return canonicalDigest(EVIDENCE_DIGEST_NAMESPACE, body);
}

export function sealEvidence(evidence) {
  return { ...evidence, evidenceDigest: digestEvidence(evidence) };
}

export function summarize(results) {
  const count = (status) => results.filter((result) => result.status === status).length;
  return { total: results.length, passed: count("PASS"), failed: count("FAIL"), errored: count("ERROR") };
}

export function verdictFor({ contract, results, criteriaSelection }) {
  if (criteriaSelection !== "ALL") return "INCOMPLETE";
  const byId = new Map(results.map((result) => [result.criterionId, result]));
  const complete = contract.criteria.every((criterion) => byId.has(criterion.id));
  if (!complete) return "INCOMPLETE";
  return contract.criteria.every((criterion) => byId.get(criterion.id).status === "PASS") ? "PASS" : "FAIL";
}

/**
 * Decides whether a sealed evidence document may be used to accept *this* candidate.
 *
 * INVALID: the document is not well-formed, was altered after sealing, or does not cover
 *          the whole frozen contract.
 * STALE:   it is genuine but bound to a different contract digest, repository, commit,
 *          artifact, verifier build, or is older than the permitted age.
 * CURRENT: bound to exactly the expected identity. `acceptable` additionally requires PASS.
 */
export function assessEvidence(evidence, expected, { contract, now = Date.now(), maxAgeMs } = {}) {
  const invalid = [];
  const stale = [];
  if (evidence?.schema !== EVIDENCE_SCHEMA) invalid.push(`schema must be ${EVIDENCE_SCHEMA}`);
  if (typeof evidence?.evidenceDigest !== "string") invalid.push("evidenceDigest missing");
  else if (digestEvidence(evidence) !== evidence.evidenceDigest) invalid.push("evidenceDigest does not match content (evidence altered after sealing)");
  const started = Date.parse(evidence?.startedAt ?? "");
  const completed = Date.parse(evidence?.completedAt ?? "");
  if (!Number.isFinite(started) || !Number.isFinite(completed) || completed < started) invalid.push("timestamps are missing or inconsistent");
  else if (completed > now + 60_000) invalid.push("completedAt is in the future");
  if (evidence?.criteriaSelection !== "ALL") invalid.push("evidence was produced for a subset of criteria");
  if (contract) {
    const resultIds = new Set((evidence?.results ?? []).map((result) => result.criterionId));
    const missing = contract.criteria.map((criterion) => criterion.id).filter((id) => !resultIds.has(id));
    if (missing.length) invalid.push(`missing criterion results: ${missing.join(", ")}`);
    const recomputed = verdictFor({ contract, results: evidence?.results ?? [], criteriaSelection: evidence?.criteriaSelection });
    if (recomputed !== evidence?.verdict) invalid.push(`recorded verdict ${evidence?.verdict} differs from recomputed ${recomputed}`);
  }

  const subject = evidence?.subject ?? {};
  const bound = evidence?.contract ?? {};
  if (bound.digest !== expected.contractDigest) stale.push(`contract digest ${bound.digest} != expected ${expected.contractDigest}`);
  if (canonicalRepositoryKey(subject.repo) !== canonicalRepositoryKey(expected.repo)) stale.push(`repository ${subject.repo} != expected ${expected.repo}`);
  if (subject.commit !== expected.commit) stale.push(`commit ${subject.commit} != expected ${expected.commit}`);
  if (subject.artifactDigest !== expected.artifactDigest) stale.push(`artifact digest ${subject.artifactDigest} != expected ${expected.artifactDigest}`);
  if (expected.url !== undefined && subject.url !== expected.url) stale.push(`url ${subject.url} != expected ${expected.url}`);
  if (expected.verifierDigest !== undefined && evidence?.verifier?.digest !== expected.verifierDigest) {
    stale.push(`verifier digest ${evidence?.verifier?.digest} != expected ${expected.verifierDigest}`);
  }
  if (maxAgeMs !== undefined && Number.isFinite(completed) && now - completed > maxAgeMs) stale.push(`evidence older than ${maxAgeMs} ms`);

  const status = invalid.length ? "INVALID" : stale.length ? "STALE" : "CURRENT";
  return {
    status,
    reasons: [...invalid, ...stale],
    verdict: evidence?.verdict,
    acceptable: status === "CURRENT" && evidence?.verdict === "PASS",
  };
}
