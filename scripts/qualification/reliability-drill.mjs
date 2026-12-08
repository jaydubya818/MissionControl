#!/usr/bin/env node
// Reliability recovery drill driver. DRY RUN by default: prints the plan and the exact proof for each step.
// --execute (run command only) sends the scenario's POSIX signals to one verified factory-worker PID and reads
// Convex strictly through `npx convex data` / `npx convex logs` (read-only). It never writes to Convex, never
// deploys, never dispatches. Runbook: docs/qualification/reliability-drill-runbook.md
//
//   node scripts/qualification/reliability-drill.mjs plan --deployment <name|local> --scenario <id>
//   node scripts/qualification/reliability-drill.mjs run --deployment <name> --scenario <id> --worker-pid <pid> \
//        --target-run <workflowRuns _id> --out-dir <dir> --execute [--i-own-this-workload]
//   node scripts/qualification/reliability-drill.mjs evaluate --bundle <dir>/bundle.json
//   node scripts/qualification/reliability-drill.mjs intervene --ledger <file> --kind <KIND> --reason <text> [--step <id>]
//   node scripts/qualification/reliability-drill.mjs summary --ledger <file>
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { SCENARIOS } from "../lib/recovery-scenario.mjs";
import {
  READ_ONLY_TABLES, drillRefusal, evaluateDrill, interventionEntry, parseDrillArguments, parseLedger, pickExecutionLogs, planDrill,
  projectSnapshot, summarizeInterventions,
} from "./lib/reliability-drill.mjs";

const WORKER_COMMAND = /orchestration-server|worker:implementation|factory-worker-launch|codex-factory-worker/;

export async function captureSnapshot(deps, tables = READ_ONLY_TABLES) {
  const snapshot = {};
  for (const table of tables) snapshot[table] = await deps.fetchTable(table);
  return projectSnapshot(snapshot);
}

/** Orchestrates one drill. Every side effect comes through `deps`, so it is fully testable with fakes. */
export async function runDrill(options, deps) {
  const plan = planDrill(options);
  if (!options.execute) return { plan, executed: false };
  if (!WORKER_COMMAND.test(deps.commandLine(options.workerPid))) {
    throw new Error(`refused: PID ${options.workerPid} is not a recognized factory worker process.`);
  }
  const before = await captureSnapshot(deps);
  const running = before.workflowRuns.filter((run) => run.status === "RUNNING");
  const target = running.find((run) => String(run._id) === options.targetRun);
  if (!target?.lease || target.lease.expiresAt <= deps.now()) {
    throw new Error("refused: --target-run is not a RUNNING Attempt with an unexpired lease.");
  }
  const sameWorker = running.filter((run) => run.lease?.workerId === target.lease.workerId);
  if (sameWorker.length !== 1) throw new Error(`refused: expected exactly one RUNNING Attempt for worker ${target.lease.workerId}, found ${sameWorker.length}.`);

  const scenario = SCENARIOS[options.scenario];
  const timeline = [];
  let frozen = false;
  const thaw = () => { if (frozen) { deps.signal(options.workerPid, "SIGCONT"); frozen = false; } };
  const injectedAt = deps.now();
  let elapsed = 0;
  try {
    for (const step of scenario.signals) {
      if (step.afterMs > elapsed) { await deps.sleep(step.afterMs - elapsed); elapsed = step.afterMs; }
      deps.signal(options.workerPid, step.signal);
      if (step.signal === "SIGSTOP") frozen = true;
      if (step.signal === "SIGCONT") frozen = false;
      timeline.push({ signal: step.signal, pid: options.workerPid, at: deps.now() });
    }
  } finally { thaw(); }

  // Observe: poll read-only until the chain (LOST -> retry -> verification) completes or the budget ends.
  const observeMs = options.observeMs ?? 45 * 60_000;
  const deadline = deps.now() + observeMs;
  const readyEnough = (snapshot) => {
    const attempt = snapshot.workflowRuns.find((run) => String(run._id) === String(target._id));
    const retry = snapshot.workflowRuns.find((run) => String(run.metadata?.retryOfWorkflowRunId ?? "") === String(target._id));
    const verification = retry && snapshot.workflowRuns.find((run) => run.attemptPurpose === "VERIFICATION"
      && String(run.verificationAttemptBinding?.sourceAttemptId ?? "") === String(retry._id) && run.status === "COMPLETED");
    return attempt?.status === "FAILED" && Boolean(verification);
  };
  let after = await captureSnapshot(deps);
  while (!readyEnough(after) && deps.now() < deadline) {
    await deps.sleep(options.pollMs);
    after = await captureSnapshot(deps);
  }
  const observedAt = deps.now();
  const logs = pickExecutionLogs(await deps.readLogs(), { fromMs: injectedAt - 60_000, toMs: observedAt });
  const interventions = deps.readLedger ? deps.readLedger() : [];
  const bundle = {
    schema: "mc.reliability-drill-bundle/v1",
    drillId: `${options.scenario}-${new Date(injectedAt).toISOString().replace(/[:.]/g, "-")}`,
    deployment: options.deployment, scenario: options.scenario, injectedAt, observedAt, timeline,
    target: { attemptId: String(target._id), runId: target.runId, leaseId: target.lease.leaseId, workerId: target.lease.workerId,
      workerSessionId: target.lease.workerSessionId, workerGeneration: target.lease.workerGeneration, leaseExpiresAt: target.lease.expiresAt },
    before, after, logs, interventions,
  };
  const evaluation = evaluateDrill(bundle);
  deps.writeBundle(bundle, evaluation);
  return { plan, executed: true, bundle, evaluation };
}

function convexFetch(deployment) {
  const target = deployment === "local" ? [] : ["--deployment", deployment];
  return (table) => {
    // `convex data` is read-only. No shell: arguments are passed as an array.
    const out = execFileSync("npx", ["convex", "data", table, "--limit", "1000", "--format", "jsonl", ...target], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
    return out.split("\n").filter((line) => line.startsWith("{")).map((line) => JSON.parse(line));
  };
}

function convexLogs(deployment) {
  const target = deployment === "local" ? [] : ["--deployment", deployment];
  return () => {
    try {
      // `convex logs --history` keeps streaming; a bounded run captures the history and exits on timeout.
      const out = execFileSync("npx", ["convex", "logs", "--history", "2000", "--success", "--jsonl", ...target],
        { encoding: "utf8", timeout: 60_000, maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
      return out.split("\n").filter((line) => line.startsWith("{")).map((line) => JSON.parse(line));
    } catch (error) {
      return String(error?.stdout ?? "").split("\n").filter((line) => line.startsWith("{")).map((line) => JSON.parse(line));
    }
  };
}

async function main() {
  let options;
  try { options = parseDrillArguments(process.argv.slice(2)); } catch (error) { console.error(String(error.message)); process.exit(2); }
  const reason = drillRefusal(options);
  if (reason) { console.error(`refused: ${reason}`); process.exit(2); }

  if (options.command === "intervene") {
    const entry = interventionEntry({ kind: options.kind, reason: options.reason, runbookStep: options.step });
    appendFileSync(options.ledger, `${JSON.stringify(entry)}\n`);
    console.log(JSON.stringify({ recorded: entry, totals: summarizeInterventions(parseLedger(readFileSync(options.ledger, "utf8"))) }, null, 2));
    return;
  }
  if (options.command === "summary") {
    console.log(JSON.stringify(summarizeInterventions(parseLedger(existsSync(options.ledger) ? readFileSync(options.ledger, "utf8") : "")), null, 2));
    return;
  }
  if (options.command === "evaluate") {
    const evaluation = evaluateDrill(JSON.parse(readFileSync(options.bundle, "utf8")));
    console.log(JSON.stringify(evaluation, null, 2));
    process.exit(evaluation.verdict === "PASS" ? 0 : 1);
  }

  const frozenPids = new Set();
  const ledgerPath = options.outDir ? join(options.outDir, "interventions.jsonl") : undefined;
  const deps = {
    fetchTable: convexFetch(options.deployment),
    readLogs: convexLogs(options.deployment),
    signal: (pid, signal) => { process.kill(pid, signal); if (signal === "SIGSTOP") frozenPids.add(pid); if (signal === "SIGCONT") frozenPids.delete(pid); console.log(`sent ${signal} to ${pid}`); },
    commandLine: (pid) => { try { return execFileSync("ps", ["-o", "command=", "-p", String(pid)], { encoding: "utf8" }).trim(); } catch { return ""; } },
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    readLedger: () => (ledgerPath && existsSync(ledgerPath) ? parseLedger(readFileSync(ledgerPath, "utf8")) : []),
    writeBundle: (bundle, evaluation) => {
      mkdirSync(options.outDir, { recursive: true });
      writeFileSync(join(options.outDir, "bundle.json"), `${JSON.stringify(bundle, null, 2)}\n`);
      writeFileSync(join(options.outDir, "evaluation.json"), `${JSON.stringify(evaluation, null, 2)}\n`);
    },
  };
  // Reversibility: never leave the worker frozen if this process is interrupted.
  const thaw = () => { for (const pid of frozenPids) { try { process.kill(pid, "SIGCONT"); } catch { /* gone */ } } };
  process.on("exit", thaw);
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => { thaw(); process.exit(130); });

  const result = await runDrill(options, deps);
  if (!result.executed) {
    console.log(JSON.stringify(result.plan, null, 2));
    return;
  }
  console.log(JSON.stringify({ drillId: result.bundle.drillId, verdict: result.evaluation.verdict, failed: result.evaluation.failed,
    interventions: result.evaluation.interventions, out: options.outDir }, null, 2));
  process.exit(result.evaluation.verdict === "PASS" ? 0 : 1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
