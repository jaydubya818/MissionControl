#!/usr/bin/env node
/**
 * Browser self-test for the to-do acceptance verifier (needs Playwright Chromium).
 * Not picked up by vitest (no .test. suffix) because it launches a browser.
 *
 *   node scripts/acceptance/todo-verifier/__tests__/selftest.mjs [--full] [--out-dir DIR]
 *
 * Proves: the verifier PASSes the labelled positive fixture; FAILs each deliberately broken
 * fixture on the expected criterion (--full runs the whole contract against each one);
 * refuses a modified contract; and check-evidence rejects stale, altered and partial evidence.
 */
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DEFECTS, fixtureIdentity, startFixtureServer } from "./fixtures/server.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const verifierDir = path.resolve(here, "..");
const { values } = parseArgs({ options: { full: { type: "boolean", default: false }, "out-dir": { type: "string" } } });
const outDir = path.resolve(values["out-dir"] ?? mkdtempSync(path.join(tmpdir(), "todo-verifier-selftest-")));
mkdirSync(outDir, { recursive: true });

const REPO = "jaydubya818/verifier-selftest-fixture";
const outcomes = [];
const expect = (name, ok, detail) => {
  outcomes.push({ name, ok, detail });
  process.stdout.write(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}\n`);
};

// Asynchronous on purpose: the fixture server lives in this process and must keep serving.
function node(script, args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(verifierDir, script), ...args], { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("close", (code) => {
      let json = null;
      try { json = JSON.parse(stdout); } catch { /* reported by the caller */ }
      resolve({ code, json, stderr });
    });
  });
}

async function verify({ url, html, out, criteria, extra = [] }) {
  const identity = fixtureIdentity(html);
  const args = ["--url", url, "--repo", REPO, "--commit", identity.commit, "--artifact-digest", identity.artifactDigest, "--out", out, ...extra];
  if (criteria) args.push("--criteria", criteria.join(","));
  const result = await node("verify.mjs", args);
  const evidence = result.json?.evidence ? JSON.parse(readFileSync(result.json.evidence, "utf8")) : null;
  return { ...result, identity, evidence };
}

const server = await startFixtureServer();
try {
  const base = server.pages.get("/");
  const positive = await verify({ url: `${server.origin}/`, html: base, out: path.join(outDir, "positive.json") });
  const failedCriteria = positive.evidence?.results.filter((result) => result.status !== "PASS").map((result) => result.criterionId) ?? [];
  expect("positive fixture (verifier-selftest-fixture) passes the full contract", positive.code === 0 && positive.evidence?.verdict === "PASS",
    `exit=${positive.code} verdict=${positive.evidence?.verdict} ${JSON.stringify(positive.evidence?.summary)} failing=${failedCriteria.join(",")}`);
  if (positive.code !== 0) process.stderr.write(positive.stderr);

  for (const defect of DEFECTS) {
    const html = server.pages.get(`/negative/${defect.name}/`);
    const run = await verify({ url: `${server.origin}/negative/${defect.name}/`, html, out: path.join(outDir, `negative-${defect.name}.json`), criteria: values.full ? undefined : defect.expectFail });
    const byId = new Map((run.evidence?.results ?? []).map((result) => [result.criterionId, result]));
    const wrong = defect.expectFail.filter((id) => byId.get(id)?.status !== "FAIL");
    const failing = [...byId.values()].filter((result) => result.status !== "PASS").map((result) => {
      const assertions = result.assertions.filter((assertion) => assertion.status === "FAIL").map((assertion) => assertion.id);
      return `${result.criterionId}[${assertions.join(",")}]`;
    });
    expect(`negative fixture ${defect.name} fails ${defect.expectFail.join(" + ")}`, run.code === 1 && wrong.length === 0 && run.evidence?.verdict !== "PASS",
      `exit=${run.code} verdict=${run.evidence?.verdict} non-passing=${failing.join(" ")}`);
  }

  // Refusal: a contract whose content differs from the frozen lock is never executed.
  const tamperedDir = mkdtempSync(path.join(tmpdir(), "todo-contract-tampered-"));
  const repositoryRoot = path.resolve(verifierDir, "../../..");
  const contractPath = path.join(repositoryRoot, "contracts/todo-acceptance/v1/acceptance-contract.json");
  const lockPath = path.join(repositoryRoot, "contracts/todo-acceptance/v1/contract-lock.json");
  const tampered = JSON.parse(readFileSync(contractPath, "utf8"));
  tampered.parameters.axe.failingImpacts = ["critical"];
  writeFileSync(path.join(tamperedDir, "acceptance-contract.json"), JSON.stringify(tampered, null, 2));
  cpSync(lockPath, path.join(tamperedDir, "contract-lock.json"));
  const refused = await verify({ url: `${server.origin}/`, html: base, out: path.join(outDir, "refused.json"),
    extra: ["--contract", path.join(tamperedDir, "acceptance-contract.json"), "--lock", path.join(tamperedDir, "contract-lock.json")] });
  expect("modified contract is refused before any browser run", refused.code === 2 && refused.json?.status === "REFUSED" && !refused.evidence,
    `exit=${refused.code} ${refused.json?.reasons?.[0] ?? ""}`);
  const wrongDigest = await verify({ url: `${server.origin}/`, html: base, out: path.join(outDir, "refused-digest.json"), extra: ["--expected-contract-digest", `sha256:${"0".repeat(64)}`] });
  expect("WorkOrder-bound contract digest mismatch is refused", wrongDigest.code === 2 && wrongDigest.json?.status === "REFUSED", `exit=${wrongDigest.code}`);

  // Staleness: evidence is only usable for the exact candidate identity it was bound to.
  if (positive.evidence) {
    const file = path.join(outDir, "positive.json");
    const id = positive.identity;
    const check = (extra) => node("check-evidence.mjs", ["--evidence", file, "--repo", REPO, ...extra]);
    const current = await check(["--commit", id.commit, "--artifact-digest", id.artifactDigest]);
    expect("check-evidence accepts evidence for the exact candidate", current.code === 0 && current.json?.status === "CURRENT", `exit=${current.code}`);
    const otherCommit = await check(["--commit", "f".repeat(40), "--artifact-digest", id.artifactDigest]);
    expect("check-evidence rejects evidence for another commit as STALE", otherCommit.code === 4 && otherCommit.json?.status === "STALE", otherCommit.json?.reasons?.join("; "));
    const otherArtifact = await check(["--commit", id.commit, "--artifact-digest", `sha256:${"e".repeat(64)}`]);
    expect("check-evidence rejects evidence for another artifact as STALE", otherArtifact.code === 4, otherArtifact.json?.reasons?.join("; "));
    const otherVerifier = await check(["--commit", id.commit, "--artifact-digest", id.artifactDigest, "--verifier-digest", `sha256:${"d".repeat(64)}`]);
    expect("check-evidence rejects evidence from another verifier build as STALE", otherVerifier.code === 4, otherVerifier.json?.reasons?.join("; "));
    const forged = JSON.parse(readFileSync(file, "utf8"));
    forged.subject.commit = "f".repeat(40);
    const forgedFile = path.join(outDir, "forged.json");
    writeFileSync(forgedFile, JSON.stringify(forged));
    const forgedCheck = await node("check-evidence.mjs", ["--evidence", forgedFile, "--repo", REPO, "--commit", "f".repeat(40), "--artifact-digest", id.artifactDigest]);
    expect("check-evidence rejects evidence re-pointed at another commit as INVALID", forgedCheck.code === 5 && forgedCheck.json?.status === "INVALID", forgedCheck.json?.reasons?.[0]);
  }
  const partial = path.join(outDir, `negative-${DEFECTS[0].name}.json`);
  if (!values.full && existsSync(partial)) {
    const partialEvidence = JSON.parse(readFileSync(partial, "utf8"));
    const partialCheck = await node("check-evidence.mjs", ["--evidence", partial, "--repo", REPO, "--commit", partialEvidence.subject.commit, "--artifact-digest", partialEvidence.subject.artifactDigest]);
    expect("check-evidence rejects subset-run evidence as INVALID", partialCheck.code === 5, partialCheck.json?.reasons?.join("; "));
  }
} finally {
  await server.close();
}

const failures = outcomes.filter((outcome) => !outcome.ok);
process.stdout.write(`\n${outcomes.length - failures.length}/${outcomes.length} self-test expectations met; evidence in ${outDir}\n`);
process.exit(failures.length ? 1 : 0);
