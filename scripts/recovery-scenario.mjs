#!/usr/bin/env node
// Controlled recovery-scenario helper. Dry-run by default; prints the plan,
// expected authoritative transitions and read-only evidence commands.
// --execute only sends the listed POSIX signals to an explicit, verified
// factory worker PID. It never calls Convex, never mutates data, never deploys.
// Runbook: docs/qualification/recovery-runbook.md
//
//   node scripts/recovery-scenario.mjs --deployment <name|local> --scenario <id> [--worker-pid <pid>] [--execute] [--i-own-this-workload]
import { execFileSync } from "node:child_process";
import { parseArguments, plan, refusal } from "./lib/recovery-scenario.mjs";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function workerCommandLine(pid) {
  try {
    return execFileSync("ps", ["-o", "command=", "-p", String(pid)], { encoding: "utf8" }).trim();
  } catch {
    return "";
  }
}

async function main() {
  let options;
  try {
    options = parseArguments(process.argv.slice(2));
  } catch (error) {
    console.error(String(error.message));
    process.exit(2);
  }
  const reason = refusal(options);
  if (reason) {
    console.error(`refused: ${reason}`);
    process.exit(2);
  }
  const selected = plan(options);
  if (!options.execute) {
    console.log(JSON.stringify(selected, null, 2));
    console.log("\nDRY RUN: nothing was sent. Re-run with --execute --worker-pid <pid> to inject the signals above.");
    return;
  }
  const command = workerCommandLine(options.workerPid);
  if (!/orchestration-server|worker:implementation|factory-worker-launch|codex-factory-worker/.test(command)) {
    console.error(`refused: PID ${options.workerPid} is not a recognized factory worker process.`);
    process.exit(2);
  }
  const timeline = [];
  let elapsed = 0;
  // Reversibility: never leave the worker frozen if this helper is interrupted.
  let frozen = false;
  const thaw = () => { if (frozen) { try { process.kill(options.workerPid, "SIGCONT"); } catch {} frozen = false; } };
  process.on("exit", thaw);
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => { thaw(); process.exit(130); });
  for (const step of selected.injections) {
    if (step.afterMs > elapsed) {
      await sleep(step.afterMs - elapsed);
      elapsed = step.afterMs;
    }
    process.kill(options.workerPid, step.signal);
    if (step.signal === "SIGSTOP") frozen = true;
    if (step.signal === "SIGCONT") frozen = false;
    timeline.push({ signal: step.signal, pid: options.workerPid, at: new Date().toISOString() });
    console.log(`sent ${step.signal} to ${options.workerPid}`);
  }
  console.log(JSON.stringify({ ...selected, timeline }, null, 2));
}

await main();
