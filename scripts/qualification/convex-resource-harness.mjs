#!/usr/bin/env node
// Convex resource measurement harness CLI. READ-ONLY: it only runs `npx convex logs --history ...` (log reads) or
// analyzes a saved JSONL file. It never calls a Convex function, never writes to a deployment, never starts load.
// Doc: docs/qualification/convex-resource-measurement.md
//
//   node scripts/qualification/convex-resource-harness.mjs scenarios
//   node scripts/qualification/convex-resource-harness.mjs sample --deployment <name> --scenario idle --phase before --set m.json [--window-ms 600000] [--note "..."]
//   node scripts/qualification/convex-resource-harness.mjs sample --from-file logs.jsonl --scenario idle --phase after --set m.json
//   node scripts/qualification/convex-resource-harness.mjs table --set m.json
//   node scripts/qualification/convex-resource-harness.mjs baseline
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  RECORDED_BASELINE, SCENARIOS, baselineReduction, harnessRefusal, parseHarnessArguments, recordSample, renderFunctionDeltas, renderTable, summarizeLogs,
  validateSample,
} from "./lib/convex-resource-harness.mjs";
import { FORBIDDEN_DEPLOYMENTS } from "../lib/recovery-scenario.mjs";

const parseJsonl = (text) => text.split("\n").filter((line) => line.startsWith("{")).flatMap((line) => { try { return [JSON.parse(line)]; } catch { return []; } });

export function readLogHistory(deployment, history, run = execFileSync) {
  const target = deployment === "local" ? [] : ["--deployment", deployment];
  try {
    // `convex logs --history` prints the history and then keeps streaming; the timeout ends it and the partial stdout is the sample.
    return parseJsonl(run("npx", ["convex", "logs", "--history", String(history), "--success", "--jsonl", ...target],
      { encoding: "utf8", timeout: 60_000, maxBuffer: 512 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] }));
  } catch (error) {
    return parseJsonl(String(error?.stdout ?? ""));
  }
}

async function main() {
  let options;
  try { options = parseHarnessArguments(process.argv.slice(2)); } catch (error) { console.error(String(error.message)); process.exit(2); }
  const reason = harnessRefusal(options);
  if (reason) { console.error(`refused: ${reason}`); process.exit(2); }
  if (options.deployment && FORBIDDEN_DEPLOYMENTS.includes(options.deployment)) { console.error(`refused: ${options.deployment} is outside this workload's authority.`); process.exit(2); }

  if (options.command === "scenarios") {
    console.log(JSON.stringify(SCENARIOS, null, 2));
    return;
  }
  if (options.command === "baseline") {
    console.log(JSON.stringify({ ...RECORDED_BASELINE, reductionPercent: baselineReduction() }, null, 2));
    return;
  }
  if (options.command === "table") {
    const set = JSON.parse(readFileSync(options.set, "utf8"));
    console.log(renderTable(set));
    for (const [id, entry] of Object.entries(set.scenarios)) {
      const deltas = renderFunctionDeltas(entry);
      if (deltas) console.log(`\n### ${id}: function deltas\n\n${deltas}`);
    }
    return;
  }
  const lines = options.fromFile ? parseJsonl(readFileSync(options.fromFile, "utf8")) : readLogHistory(options.deployment, options.history);
  const summary = summarizeLogs(lines, { windowMs: options.windowMs, scenario: options.scenario, historyLimit: options.fromFile ? undefined : options.history });
  const set = existsSync(options.set) ? JSON.parse(readFileSync(options.set, "utf8")) : undefined;
  const next = recordSample(set, { scenario: options.scenario, phase: options.phase, summary, note: options.note, deployment: options.deployment, recordedAt: Date.now() });
  writeFileSync(options.set, `${JSON.stringify(next, null, 2)}\n`);
  console.log(JSON.stringify({ scenario: options.scenario, phase: options.phase, callsPerMin: summary.callsPerMin, spanMin: summary.spanMin,
    problems: validateSample(summary, options.scenario), warnings: summary.warnings, set: options.set }, null, 2));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
