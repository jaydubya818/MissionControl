#!/usr/bin/env node
/**
 * Independent browser acceptance verifier for the factory's to-do application candidate.
 *
 *   node scripts/acceptance/todo-verifier/verify.mjs \
 *     --url <candidate URL> --repo <owner/name> --commit <sha> --artifact-digest sha256:<hex> \
 *     [--expected-contract-digest sha256:<hex>] [--out evidence.json] [--criteria ID,ID] [--headed]
 *
 * Exit codes: 0 verdict PASS, 1 verdict FAIL or INCOMPLETE, 2 REFUSED (contract not frozen,
 * malformed subject, or contract/verifier drift), 70 verifier fault.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import { ContractRefusal, assertFrozenContract, readContractFiles } from "./lib/contract.mjs";
import { CRITERIA, VERIFIER_ID, runCriterion, unimplementedCriteria } from "./lib/criteria.mjs";
import { EVIDENCE_SCHEMA, sealEvidence, subjectIssues, summarize, verdictFor } from "./lib/evidence.mjs";
import { DEFAULT_CONTRACT, DEFAULT_LOCK, REPOSITORY_ROOT, sourceRevision, toolVersions, verifierIdentity } from "./lib/identity.mjs";

const { values } = parseArgs({
  options: {
    url: { type: "string" },
    repo: { type: "string" },
    commit: { type: "string" },
    "artifact-digest": { type: "string" },
    "expected-contract-digest": { type: "string" },
    contract: { type: "string", default: DEFAULT_CONTRACT },
    lock: { type: "string", default: DEFAULT_LOCK },
    out: { type: "string" },
    criteria: { type: "string" },
    headed: { type: "boolean", default: false },
  },
});

function refuse(reasons) {
  process.stdout.write(`${JSON.stringify({ status: "REFUSED", reasons }, null, 2)}\n`);
  process.exit(2);
}

const subject = { url: values.url, repo: values.repo?.trim(), commit: values.commit, artifactDigest: values["artifact-digest"] };
const issues = subjectIssues(subject);
if (issues.length) refuse(issues);

let frozen;
let contract;
try {
  const files = readContractFiles({ contractPath: path.resolve(values.contract), lockPath: path.resolve(values.lock) });
  frozen = assertFrozenContract(files, { expectedDigest: values["expected-contract-digest"] });
  contract = files.contract;
} catch (error) {
  if (error instanceof ContractRefusal) refuse(error.details.reasons);
  refuse([`contract unreadable: ${error.message}`]);
}

const missing = unimplementedCriteria(contract);
if (missing.length) refuse([`verifier build does not implement criteria: ${missing.join(", ")}`]);
const extra = Object.keys(CRITERIA).filter((id) => !contract.criteria.some((criterion) => criterion.id === id));
if (extra.length) refuse([`verifier implements criteria absent from the frozen contract: ${extra.join(", ")}`]);

const requested = values.criteria ? values.criteria.split(",").map((id) => id.trim()).filter(Boolean) : null;
if (requested?.some((id) => !CRITERIA[id])) refuse([`unknown criteria requested: ${requested.filter((id) => !CRITERIA[id]).join(", ")}`]);
const selected = requested ? contract.criteria.filter((criterion) => requested.includes(criterion.id)) : contract.criteria;
const criteriaSelection = requested ? requested : "ALL";

const verifier = { ...verifierIdentity(), verifierId: VERIFIER_ID, source: sourceRevision() };
const startedAt = new Date();
let browser;
const results = [];
try {
  browser = await chromium.launch({ headless: !values.headed });
  for (const criterion of selected) {
    const result = await runCriterion({ browser, contract, criterion, subject });
    results.push(result);
    process.stderr.write(`${result.status.padEnd(5)} ${criterion.id} ${criterion.title} (${result.durationMs} ms)\n`);
    for (const assertion of result.assertions.filter((item) => item.status !== "PASS")) {
      process.stderr.write(`        ${assertion.id} ${assertion.status}: ${assertion.details.filter((line) => line.startsWith("FAIL")).slice(0, 3).join(" | ") || assertion.text}\n`);
    }
  }
} catch (error) {
  process.stderr.write(`verifier fault: ${error.stack ?? error}\n`);
  await browser?.close().catch(() => undefined);
  process.exit(70);
}
const browserVersion = browser.version();
await browser.close();

const evidence = sealEvidence({
  schema: EVIDENCE_SCHEMA,
  evidenceId: randomUUID(),
  contract: { ...frozen, path: path.relative(REPOSITORY_ROOT, path.resolve(values.contract)) },
  subject,
  verifier,
  runtime: { ...toolVersions(), browser: { name: "chromium", version: browserVersion, headless: !values.headed } },
  mc: { verifierId: VERIFIER_ID, verificationMethod: "BROWSER", evidenceCategory: "BROWSER_RESULT", producerRole: "independent-acceptance-verifier" },
  criteriaSelection,
  startedAt: startedAt.toISOString(),
  completedAt: new Date().toISOString(),
  results,
  summary: summarize(results),
  verdict: verdictFor({ contract, results, criteriaSelection }),
});

const out = path.resolve(values.out ?? path.join(REPOSITORY_ROOT, "test-results/todo-acceptance", `evidence-${subject.commit.slice(0, 12)}-${startedAt.toISOString().replace(/[:.]/g, "-")}.json`));
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(evidence, null, 2)}\n`);
process.stdout.write(`${JSON.stringify({ status: "COMPLETED", verdict: evidence.verdict, summary: evidence.summary, evidence: out, evidenceDigest: evidence.evidenceDigest, contractDigest: frozen.digest, verifierDigest: verifier.digest }, null, 2)}\n`);
process.exit(evidence.verdict === "PASS" ? 0 : 1);
