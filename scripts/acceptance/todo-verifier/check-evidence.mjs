#!/usr/bin/env node
/**
 * Rejects stale or altered acceptance evidence before it is used to accept a candidate.
 *
 *   node scripts/acceptance/todo-verifier/check-evidence.mjs --evidence <file> \
 *     --repo <owner/name> --commit <sha> --artifact-digest sha256:<hex> \
 *     [--contract-digest sha256:<hex>] [--verifier-digest sha256:<hex> | --any-verifier] \
 *     [--url <candidate URL>] [--max-age-hours N]
 *
 * --contract-digest defaults to the frozen lock (after re-verifying the contract file);
 * --verifier-digest defaults to this checkout's verifier build.
 * Exit codes: 0 CURRENT and PASS (acceptable), 3 CURRENT but not PASS, 4 STALE, 5 INVALID, 2 usage/refusal.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { ContractRefusal, assertFrozenContract, readContractFiles } from "./lib/contract.mjs";
import { assessEvidence } from "./lib/evidence.mjs";
import { DEFAULT_CONTRACT, DEFAULT_LOCK, verifierIdentity } from "./lib/identity.mjs";

const { values } = parseArgs({
  options: {
    evidence: { type: "string" },
    repo: { type: "string" },
    commit: { type: "string" },
    "artifact-digest": { type: "string" },
    "contract-digest": { type: "string" },
    "verifier-digest": { type: "string" },
    "any-verifier": { type: "boolean", default: false },
    url: { type: "string" },
    "max-age-hours": { type: "string" },
    contract: { type: "string", default: DEFAULT_CONTRACT },
    lock: { type: "string", default: DEFAULT_LOCK },
  },
});

const fail = (status, reasons, code) => {
  process.stdout.write(`${JSON.stringify({ status, reasons }, null, 2)}\n`);
  process.exit(code);
};
if (!values.evidence || !values.repo || !values.commit || !values["artifact-digest"]) {
  fail("REFUSED", ["--evidence, --repo, --commit and --artifact-digest are required"], 2);
}

let files;
try {
  files = readContractFiles({ contractPath: path.resolve(values.contract), lockPath: path.resolve(values.lock) });
  assertFrozenContract(files, { expectedDigest: values["contract-digest"] });
} catch (error) {
  fail("REFUSED", error instanceof ContractRefusal ? error.details.reasons : [error.message], 2);
}

let evidence;
try {
  evidence = JSON.parse(readFileSync(path.resolve(values.evidence), "utf8"));
} catch (error) {
  fail("INVALID", [`evidence unreadable: ${error.message}`], 5);
}

const expected = {
  repo: values.repo,
  commit: values.commit,
  artifactDigest: values["artifact-digest"],
  contractDigest: values["contract-digest"] ?? files.digest,
  ...(values.url ? { url: values.url } : {}),
  ...(values["any-verifier"] ? {} : { verifierDigest: values["verifier-digest"] ?? verifierIdentity().digest }),
};
const maxAgeMs = values["max-age-hours"] ? Number(values["max-age-hours"]) * 3_600_000 : undefined;
const assessment = assessEvidence(evidence, expected, { contract: files.contract, maxAgeMs });
process.stdout.write(`${JSON.stringify({ ...assessment, evidenceDigest: evidence.evidenceDigest, expected }, null, 2)}\n`);
const codes = { INVALID: 5, STALE: 4 };
process.exit(codes[assessment.status] ?? (assessment.acceptable ? 0 : 3));
