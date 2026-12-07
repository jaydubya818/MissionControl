#!/usr/bin/env node
// Lightweight Convex usage monitor (#262 follow-up).
//
// Reads the team's month-to-date usage from the Convex dashboard API (the same data as the Usage page), attributes it
// to projects and the top functions, projects the month-end bill at Starter rates, and alerts once per threshold
// crossing (50%, 80% and 100% of each included allowance, the spend-limit warning, and a projected overage near
// the disable limit).
//
// Cost: a handful of dashboard API calls per run. It never touches a deployment, so it adds no function calls or
// database I/O to any project.
//
// Usage: node scripts/ops/convex-usage-monitor.mjs [--team <slug>] [--state <file>] [--json]
// Auth: the Convex CLI login token in ~/.convex/config.json (never printed). Exit code 2 = an alert fired.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const API = "https://api.convex.dev/api/dashboard";
// Dashboard query ids (npm-packages/dashboard/src/hooks/usageMetrics.ts in get-convex/convex-backend).
const SUMMARY_BY_DAY = "45c7e1d6-4f9b-478e-8a8e-72427d1929ab";
const FUNCTION_BREAKDOWN = "76c86baa-418e-4d7f-ac21-46f397030595";
// Starter pay-as-you-go overage rates (USD per GiB / per million calls / per GB-hour).
const RATES = { databaseIO: 0.22, functionCalls: 2.2, databaseStorage: 0.22, actionCompute: 0.33 };
const GiB = 1024 ** 3;

/** Pure: month-to-date totals, per-project attribution and a straight-line month-end projection. */
export function evaluateUsage({ rows, entitlements, period, now = new Date() }) {
  const totals = { databaseIO: 0, functionCalls: 0, databaseStorage: 0, actionCompute: 0 };
  const byProject = new Map();
  let lastDay = null;
  for (const r of rows) {
    const [, day, projectId, , , storage, io, calls, , actConvex, actNode] = r;
    const io_ = Number(io) || 0;
    const calls_ = Number(calls) || 0;
    totals.databaseIO += io_;
    totals.functionCalls += calls_;
    totals.actionCompute += ((Number(actConvex) || 0) + (Number(actNode) || 0)) / 3600;
    if (!lastDay || day > lastDay) lastDay = day;
    if (projectId) {
      const p = byProject.get(projectId) ?? { databaseIO: 0, functionCalls: 0, storage: 0 };
      p.databaseIO += io_;
      p.functionCalls += calls_;
      p.storage = Math.max(p.storage, Number(storage) || 0);
      byProject.set(projectId, p);
    }
  }
  // Storage is a level, not a flow: the latest day's sum across projects.
  totals.databaseStorage = rows.filter((r) => r[1] === lastDay && r[2]).reduce((s, r) => s + (Number(r[5]) || 0), 0);
  const included = {
    databaseIO: entitlements.teamMaxDatabaseBandwidth,
    functionCalls: entitlements.teamMaxFunctionCalls,
    databaseStorage: entitlements.teamMaxDatabaseStorage,
    actionCompute: entitlements.teamMaxActionCompute,
  };
  const start = Date.parse(`${period.start}T00:00:00Z`);
  const end = Date.parse(`${period.end}T23:59:59Z`);
  const elapsed = Math.max(1, (now.getTime() - start) / 86_400_000);
  const days = (end - start) / 86_400_000;
  const meters = {};
  let projectedCostUsd = 0;
  for (const key of Object.keys(totals)) {
    const used = totals[key];
    const projected = key === "databaseStorage" ? used : (used / elapsed) * days;
    const unit = key === "databaseIO" || key === "databaseStorage" ? GiB : key === "functionCalls" ? 1e6 : 1;
    const cost = (Math.max(0, projected - included[key]) / unit) * RATES[key];
    projectedCostUsd += cost;
    meters[key] = { used, included: included[key], fraction: included[key] ? used / included[key] : 0, projected, projectedCostUsd: cost };
  }
  return { meters, byProject, projectedCostUsd };
}

/** Pure: alerts fire once per threshold per billing period (state carries what already fired). */
export function alertsFor(result, spend, previous = {}) {
  const alerts = [];
  const fired = { ...previous };
  for (const [key, m] of Object.entries(result.meters)) {
    // One alert per meter for the highest newly crossed threshold.
    const crossed = [0.5, 0.8, 1].filter((t) => m.fraction >= t && !previous[`${key}:${t}`]);
    for (const t of crossed) fired[`${key}:${t}`] = true;
    if (crossed.length) alerts.push(`${key} at ${(m.fraction * 100).toFixed(0)}% of the included allowance`);
  }
  if (spend?.warningThresholdCents != null && spend.currentCents >= spend.warningThresholdCents && !previous.spendWarning) {
    alerts.push(`spend $${(spend.currentCents / 100).toFixed(2)} reached the $${(spend.warningThresholdCents / 100).toFixed(2)} warning`);
    fired.spendWarning = true;
  }
  if (spend?.disableThresholdCents && result.projectedCostUsd * 100 >= spend.disableThresholdCents * 0.8 && !previous.projectedDisable) {
    alerts.push(`projected month-end overage $${result.projectedCostUsd.toFixed(2)} is within 20% of the $${(spend.disableThresholdCents / 100).toFixed(2)} disable limit`);
    fired.projectedDisable = true;
  }
  return { alerts, fired };
}

async function main() {
  const teamSlug = arg("--team", "jaydubya818");
  const stateFile = arg("--state", `${homedir()}/.mission-control/convex-usage-monitor.json`);
  const token = JSON.parse(readFileSync(`${homedir()}/.convex/config.json`, "utf8")).accessToken;
  const get = async (path) => {
    const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}`, Origin: "https://dashboard.convex.dev" } });
    if (!res.ok) throw new Error(`${path.split("?")[0]}: HTTP ${res.status}`);
    return res.json();
  };
  const team = (await get("/teams")).find((t) => t.slug === teamSlug);
  if (!team) throw new Error(`team ${teamSlug} is not visible to this login`);
  const base = `/teams/${team.id}`;
  const [period, entitlements, limits, spend, projects, usageState] = await Promise.all([
    get(`${base}/usage/current_billing_period`),
    get(`${base}/get_entitlements`),
    get(`${base}/get_spending_limits`),
    get(`${base}/get_current_spend`),
    get(`${base}/projects`),
    get(`${base}/usage/team_usage_state`),
  ]);
  const q = (id, extra = "") => get(`${base}/usage/query?queryId=${id}&from=${period.start}&to=${period.end}${extra}`);
  const result = evaluateUsage({ rows: await q(SUMMARY_BY_DAY), entitlements, period });
  const names = new Map(projects.map((p) => [String(p.id), p.slug]));
  const topProjects = [...result.byProject.entries()].sort((a, b) => b[1].databaseIO - a[1].databaseIO).slice(0, 3);
  const topFunctions = topProjects.length
    ? (await q(FUNCTION_BREAKDOWN, `&projectId=${topProjects[0][0]}`))
        .sort((a, b) => Number(b[5]) - Number(a[5])).slice(0, 5)
        .map((r) => ({ fn: r[1], calls: Number(r[3]), databaseIOMB: Number((Number(r[5]) / 1e6).toFixed(1)) }))
    : [];
  let previous = {};
  try { previous = JSON.parse(readFileSync(stateFile, "utf8")); } catch {}
  if (previous.period !== period.start) previous = { period: period.start };
  const { alerts, fired } = alertsFor(result, { ...limits, currentCents: spend.totalCents }, previous);
  if (usageState.usageState !== "Default") alerts.unshift(`team usage state is ${usageState.usageState}`);
  mkdirSync(dirname(stateFile), { recursive: true });
  writeFileSync(stateFile, JSON.stringify({ ...fired, period: period.start, checkedAt: new Date().toISOString() }));
  const report = {
    team: teamSlug,
    period,
    usageState: usageState.usageState,
    spendUsd: spend.totalCents / 100,
    limits,
    projectedOverageUsd: Number(result.projectedCostUsd.toFixed(2)),
    meters: Object.fromEntries(Object.entries(result.meters).map(([k, m]) => [k, {
      used: m.used, included: m.included, percent: Number((m.fraction * 100).toFixed(1)), projected: m.projected,
    }])),
    topProjects: topProjects.map(([id, p]) => ({ project: names.get(id) ?? id, databaseIOGB: Number((p.databaseIO / 1e9).toFixed(3)), functionCalls: p.functionCalls })),
    topFunctions,
    alerts,
  };
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    const io = report.meters.databaseIO;
    console.log(`Convex ${teamSlug} ${period.start}..${period.end}: ${report.usageState}, spend $${report.spendUsd.toFixed(2)}, projected overage $${report.projectedOverageUsd}`);
    console.log(`  database I/O ${(io.used / GiB).toFixed(2)}/${(io.included / GiB).toFixed(0)} GiB (${io.percent}%), function calls ${report.meters.functionCalls.used}/${report.meters.functionCalls.included}`);
    for (const p of report.topProjects) console.log(`  ${p.project}: ${p.databaseIOGB} GB I/O, ${p.functionCalls} calls`);
    for (const f of report.topFunctions) console.log(`    ${f.fn}: ${f.databaseIOMB} MB over ${f.calls} calls`);
    for (const a of alerts) console.log(`ALERT ${a}`);
  }
  process.exitCode = alerts.length ? 2 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => { console.error(`convex-usage-monitor: ${error.message}`); process.exitCode = 1; });
}
