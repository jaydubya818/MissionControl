#!/usr/bin/env node
/**
 * Governed continuous improvement: turn ledger entries into candidate records shaped for `metaLoopSuggestions`.
 *
 *   node scripts/qualification/file-improvement-candidates.mjs [--ledger path] [--json]
 *
 * DRY RUN ONLY. It prints the candidates and writes nothing: no Convex call, no network. Every candidate has status
 * OPEN (pending human approval), acceptanceAuthority false and proposalOnly true. There is deliberately no --apply:
 * the only existing creation path (factoryMemory proposal mutation) is human-authorized and requires a Context Package;
 * a service-authorized ingest would be a new governed mutation and is a design decision for the owner.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_LEDGER = path.resolve(here, "../../docs/qualification/continuous-improvement-ledger.json");
const KINDS = new Set(["VERIFIER", "SKILL_UPDATE", "EVAL_SCENARIO", "MAINTENANCE", "RULE_RETIRE", "DELEGATION"]);
const CANDIDATE_TYPES = new Set(["ADD_DETERMINISTIC_GATE", "MODIFY_GATE", "UPDATE_PROMPT", "UPDATE_AGENT_RULE", "ADD_OR_UPDATE_SKILL", "UPDATE_CONTEXT_POLICY",
  "CHANGE_RECIPE", "CHANGE_RETRY_POLICY", "CHANGE_MODEL_ROUTING", "CHANGE_TOOL_CONFIG", "REPLACE_AGENT_WITH_CODE", "ADD_DOCUMENTATION"]);
const RISKS = new Set(["LOW", "MEDIUM", "HIGH", "CRITICAL"]);
const EFFORTS = new Set(["SMALL", "MEDIUM", "LARGE"]);

export function toCandidates(ledger) {
  if (ledger?.schema !== "continuous-improvement-ledger/v1" || !Array.isArray(ledger.entries)) throw new Error("Unsupported ledger schema.");
  const seen = new Set();
  return ledger.entries.map((entry) => {
    if (seen.has(entry.id)) throw new Error(`Duplicate ledger id: ${entry.id}`);
    seen.add(entry.id);
    if (!KINDS.has(entry.kind) || !CANDIDATE_TYPES.has(entry.candidateType) || !RISKS.has(entry.risk) || !EFFORTS.has(entry.estimatedEffort)) {
      throw new Error(`Invalid classification for ${entry.id}`);
    }
    const commits = entry.evidence?.commits ?? [];
    const tests = entry.evidence?.tests ?? [];
    const docs = entry.evidence?.docs ?? [];
    if (entry.status === "FIXED" && commits.length === 0 && tests.length === 0) throw new Error(`FIXED entry ${entry.id} has no evidence`);
    const sourceLinks = [...commits.map((c) => `commit:${c}`), ...tests.map((t) => `test:${t}`), ...docs.map((d) => `doc:${d}`)];
    const dedupeKey = `sha256:${createHash("sha256").update(`qualification-ledger:${entry.id}`).digest("hex")}`;
    return {
      // Shape of convex/schema.ts `metaLoopSuggestions`; no _id/createdAt: the control plane assigns them.
      kind: entry.kind,
      title: entry.title.slice(0, 500),
      summary: [entry.problem, entry.fix ? `Fix: ${entry.fix}` : null, entry.remainingGap ? `Remaining gap: ${entry.remainingGap}` : null].filter(Boolean).join(" ").slice(0, 5000),
      status: "OPEN",
      sourceRef: `qualification-ledger:${entry.id}`,
      sourceLinks,
      dedupeKey,
      candidateType: entry.candidateType,
      problemStatement: entry.problem,
      proposedChange: entry.fix ?? entry.remainingGap,
      risk: entry.risk,
      estimatedEffort: entry.estimatedEffort,
      acceptanceAuthority: false,
      payload: { proposalOnly: true, ledgerId: entry.id, ledgerStatus: entry.status, measurements: entry.evidence?.measurements ?? [] },
    };
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.includes("--apply")) {
    console.error("--apply is not supported: filing requires a governed, human-authorized path. This tool is dry-run only.");
    process.exit(2);
  }
  const at = args.indexOf("--ledger");
  const ledgerPath = at >= 0 ? path.resolve(args[at + 1]) : DEFAULT_LEDGER;
  const candidates = toCandidates(JSON.parse(readFileSync(ledgerPath, "utf8")));
  if (args.includes("--json")) console.log(JSON.stringify(candidates, null, 2));
  else {
    console.log(`DRY RUN: ${candidates.length} candidate(s); nothing was written. Each would be filed as status OPEN (pending human approval).`);
    for (const c of candidates) console.log(`- [${c.risk}] ${c.sourceRef} ${c.candidateType} :: ${c.title}`);
  }
}
