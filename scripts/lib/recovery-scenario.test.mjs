import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "vitest";
import { FORBIDDEN_DEPLOYMENTS, SCENARIOS, parseArguments, plan, refusal } from "./recovery-scenario.mjs";

const cli = fileURLToPath(new URL("../recovery-scenario.mjs", import.meta.url));
const run = (args) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });

test("requires an explicit deployment", () => {
  assert.match(refusal(parseArguments(["--scenario", "stop-worker-mid-attempt"])), /explicit --deployment/);
});

test("refuses the live qualification deployment without the ownership flag", () => {
  const options = parseArguments(["--deployment", "adept-goldfish-756", "--scenario", "stop-worker-mid-attempt"]);
  assert.match(refusal(options), /--i-own-this-workload/);
  assert.equal(refusal({ ...options, owned: true }), null);
});

test("always refuses hosted deployments outside this workload", () => {
  for (const deployment of FORBIDDEN_DEPLOYMENTS) {
    assert.match(refusal({ deployment, owned: true, scenario: "stop-worker-mid-attempt" }), /outside this workload/);
  }
});

test("defaults to dry run and requires a worker PID to execute signal injections", () => {
  const options = parseArguments(["--deployment", "local", "--scenario", "kill-worker-mid-attempt"]);
  assert.equal(refusal(options), null);
  assert.equal(plan(options).mode, "DRY_RUN");
  assert.match(refusal({ ...options, execute: true }), /--worker-pid/);
  assert.equal(refusal({ ...options, execute: true, workerPid: 4242 }), null);
});

test("plans only read-only evidence commands bound to the named deployment", () => {
  for (const scenario of Object.keys(SCENARIOS)) {
    const selected = plan({ deployment: "fixture-deployment-1", scenario, execute: false });
    assert.ok(selected.expected.length > 0);
    for (const command of selected.evidence) assert.match(command, /^npx convex data \w+ --limit 50 --format jsonl --deployment fixture-deployment-1$/);
  }
  const partition = plan({ deployment: "local", scenario: "partition-worker-past-lease", execute: false });
  assert.deepEqual(partition.injections.map((step) => step.signal), ["SIGSTOP", "SIGCONT"]);
  assert.ok(partition.injections[1].afterMs > 120_000);
});

test("CLI exits 2 on refusal and sends nothing in dry run", () => {
  const refused = run(["--deployment", "adept-goldfish-756", "--scenario", "kill-worker-mid-attempt", "--execute", "--worker-pid", "4242"]);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /refused/);
  const dry = run(["--deployment", "local", "--scenario", "kill-worker-mid-attempt"]);
  assert.equal(dry.status, 0);
  assert.match(dry.stdout, /DRY RUN: nothing was sent/);
});

test("CLI refuses to signal a PID that is not a factory worker", () => {
  const result = run(["--deployment", "local", "--scenario", "kill-worker-mid-attempt", "--execute", "--worker-pid", String(process.pid)]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /not a recognized factory worker/);
});
