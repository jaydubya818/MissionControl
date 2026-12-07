import test from "node:test";
import assert from "node:assert/strict";
import { evaluateUsage, alertsFor } from "./convex-usage-monitor.mjs";

const entitlements = {
  teamMaxDatabaseBandwidth: 1024 ** 3,
  teamMaxFunctionCalls: 1_000_000,
  teamMaxDatabaseStorage: 512 * 1024 ** 2,
  teamMaxActionCompute: 20,
};
const period = { start: "2026-12-05", end: "2027-01-05" };
// [team, day, projectId, class, region, storage, io, calls, qmCompute, actConvex, actNode]
const row = (day, project, io, calls, storage = 1e6) => ["1", day, project, "s16", "us", String(storage), String(io), String(calls), "0", "0", "0"];

test("attributes I/O per project and projects the month linearly", () => {
  const rows = [row("2026-12-05", "a", 0.6 * 1024 ** 3, 1000), row("2026-12-06", "a", 0.4 * 1024 ** 3, 1000), row("2026-12-06", "b", 0, 10)];
  const r = evaluateUsage({ rows, entitlements, period, now: new Date("2026-12-07T00:00:00Z") });
  assert.equal(r.byProject.get("a").functionCalls, 2000);
  assert.ok(Math.abs(r.meters.databaseIO.fraction - 1) < 1e-9);
  // 1 GiB in 2 days -> ~15.5 GiB over 31 days -> ~14.5 GiB over at $0.22.
  assert.ok(r.projectedCostUsd > 3 && r.projectedCostUsd < 3.3, String(r.projectedCostUsd));
  assert.equal(r.meters.databaseStorage.used, 2e6);
});

test("alerts once per meter for the highest new threshold and never repeats", () => {
  const result = { meters: { databaseIO: { fraction: 1.1 } }, projectedCostUsd: 0 };
  const first = alertsFor(result, {}, {});
  assert.deepEqual(first.alerts, ["databaseIO at 110% of the included allowance"]);
  assert.deepEqual(alertsFor(result, {}, first.fired).alerts, []);
});

test("warns on spend and on a projected overage near the disable limit", () => {
  const result = { meters: {}, projectedCostUsd: 8.5 };
  const { alerts } = alertsFor(result, { warningThresholdCents: 500, disableThresholdCents: 1000, currentCents: 520 }, {});
  assert.equal(alerts.length, 2);
});
