// Convex function-call measurement harness (pure part). Reads `npx convex logs --history --success --jsonl`
// output, attributes calls to scenario categories and callers, and renders comparable before/after tables.
// Strictly read-only: it never calls a Convex function. Doc: docs/qualification/convex-resource-measurement.md

/** Recorded baseline from the qualification deployment (idle scenario, same method). */
export const RECORDED_BASELINE = Object.freeze({ scenario: "idle", beforePerMin: 84, afterPerMin: 13.8 });

/**
 * `caller` in Convex log lines: SyncWorker = browser/websocket client subscriptions, HttpApi = CLI and
 * workers calling over HTTP (including `npx convex data`/`run`), Action = function called from an action
 * or mutation, Cron = scheduled job, Scheduler = ctx.scheduler.
 */
export const CALLER_GROUPS = Object.freeze({ SyncWorker: "browser", HttpApi: "http-clients", Action: "internal", Cron: "scheduled", Scheduler: "scheduled" });

/** Ordered rules: first match wins. Patterns are matched against `module:function`. */
const CATEGORY_RULES = Object.freeze([
  ["lease-renewal", /^(serviceCommands:(renew|claimFactoryAttempt)|factory\/attempts:renewInternal|serviceCommands:renewFactoryAttempt)/],
  ["verification", /(verification|Verification)/],
  ["planning", /^(missionPlanning:|serviceCommands:claimMissionPlanningRun|planning)/],
  ["recovery", /(failLost|markSandboxOrphans|listFactorySandboxReconcile|listSandboxReconcile|reconcil|syncExecutionOutcome|recovery)/],
  ["worker-registration", /^(workspaceHostBindings:|factoryHostReporter|serviceCommands:(reportHost|registerWorker|heartbeat)|runtimeCompatibility:|featureFlags:)/],
  ["receipts", /^serviceCommands:(claim|complete|deny)$/],
  ["worker-execution", /^(factory\/attempts:|serviceCommands:|workflowRuns:|workOrders:|runEvents:)/],
]);

export function classifyFunction(identifier) {
  const name = String(identifier ?? "");
  for (const [category, pattern] of CATEGORY_RULES) if (pattern.test(name)) return category;
  return "other";
}

/**
 * Scenario catalog. `setup` is what the operator arranges (the harness does not create load); `expect` is what
 * the sample must show for the measurement to be valid; `forbid` are callers that must be absent (contamination).
 */
export const SCENARIOS = Object.freeze({
  idle: { title: "Idle control plane", setup: "No browser tabs open to the deployment, worker running and idle (no Attempt, no planning run).",
    expectCategories: ["worker-registration"], forbidCallers: ["SyncWorker"] },
  "active-execution": { title: "One Attempt executing", setup: "Exactly one Attempt RUNNING on one worker; no browser open.",
    expectCategories: ["lease-renewal", "worker-execution"], forbidCallers: ["SyncWorker"] },
  "browser-subscriptions": { title: "Browser subscriptions only", setup: "One mission-control-ui tab, hidden/visible as labelled in --note; worker idle; no Attempt.",
    expectCategories: [], requireCallers: ["SyncWorker"] },
  "multiple-workers": { title: "Multiple workers registered", setup: "Two or more workers registered and idle (state the count in --note); no browser.",
    expectCategories: ["worker-registration"], forbidCallers: ["SyncWorker"] },
  planning: { title: "Mission planning run", setup: "One planning run claimed and executing; no browser.", expectCategories: ["planning"], forbidCallers: ["SyncWorker"] },
  verification: { title: "Verification Attempt", setup: "One VERIFICATION Attempt running; no browser.", expectCategories: ["verification"], forbidCallers: ["SyncWorker"] },
  "worker-restart": { title: "Worker restart", setup: "Window spans one worker restart (registration + host reporting burst).", expectCategories: ["worker-registration"], forbidCallers: ["SyncWorker"] },
  "lease-renewal": { title: "Lease renewal steady state", setup: "One long-running Attempt, no other activity; window excludes claim and completion.",
    expectCategories: ["lease-renewal"], forbidCallers: ["SyncWorker"] },
  recovery: { title: "Lease expiry and recovery", setup: "Window spans a lease expiry, LOST closure and replacement Attempt (a recovery drill).", expectCategories: ["recovery"], forbidCallers: ["SyncWorker"] },
});

export function parseHarnessArguments(argv) {
  const options = { command: "scenarios", deployment: undefined, scenario: undefined, phase: undefined, set: undefined, fromFile: undefined,
    windowMs: 10 * 60_000, history: 5000, note: undefined, before: undefined, after: undefined };
  const args = [...argv];
  if (args[0] && !args[0].startsWith("--")) options.command = args.shift();
  for (let index = 0; index < args.length; index++) {
    const value = args[index];
    const next = () => { if (index + 1 >= args.length) throw new Error(`${value} needs a value`); return args[++index]; };
    if (value === "--deployment") options.deployment = next();
    else if (value === "--scenario") options.scenario = next();
    else if (value === "--phase") options.phase = next();
    else if (value === "--set") options.set = next();
    else if (value === "--from-file") options.fromFile = next();
    else if (value === "--window-ms") options.windowMs = Number(next());
    else if (value === "--history") options.history = Number(next());
    else if (value === "--note") options.note = next();
    else if (value === "--before") options.before = next();
    else if (value === "--after") options.after = next();
    else throw new Error(`Unknown argument: ${value}`);
  }
  if (!["scenarios", "sample", "table", "baseline"].includes(options.command)) throw new Error(`Unknown command ${options.command}`);
  return options;
}

export function harnessRefusal(options) {
  if (options.command === "sample") {
    if (!SCENARIOS[options.scenario]) return `--scenario must be one of: ${Object.keys(SCENARIOS).join(", ")}.`;
    if (!["before", "after"].includes(options.phase)) return "--phase must be before or after.";
    if (!options.set) return "--set <measurements.json> is required.";
    if (!options.fromFile && !options.deployment) return "--deployment <name|local> is required (or --from-file for offline analysis).";
    if (options.deployment && options.deployment !== "local" && !/^[a-z]+-[a-z]+-\d+$/.test(options.deployment)) return "Deployment name is invalid.";
    if (!(options.windowMs >= 60_000)) return "--window-ms must be at least 60000 (one minute).";
  }
  if (options.command === "table" && !options.set) return "--set <measurements.json> is required.";
  return null;
}

const round = (value, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits;

/** Summarize Completion events in the trailing window of the supplied log lines. */
export function summarizeLogs(lines, { windowMs = 10 * 60_000, scenario, historyLimit } = {}) {
  const events = lines.filter((line) => line && line.kind === "Completion" && Number.isFinite(line.timestamp) && typeof line.identifier === "string");
  if (events.length === 0) return { empty: true, scenario, totalCalls: 0, callsPerMin: 0, warnings: ["no Completion events in the supplied logs"] };
  const stamps = events.map((event) => event.timestamp * 1000);
  const newest = Math.max(...stamps);
  const oldest = Math.min(...stamps);
  const windowStart = Math.max(oldest, newest - windowMs);
  const inWindow = events.filter((event) => event.timestamp * 1000 >= windowStart);
  const spanMs = Math.max(newest - windowStart, 1);
  const minutes = spanMs / 60_000;
  const byCaller = {};
  const byCategory = {};
  const byFunction = new Map();
  let readBytes = 0;
  let cached = 0;
  for (const event of inWindow) {
    const caller = event.caller ?? "unknown";
    const category = classifyFunction(event.identifier);
    byCaller[caller] = (byCaller[caller] ?? 0) + 1;
    byCategory[category] = (byCategory[category] ?? 0) + 1;
    const key = `${event.udfType ?? "?"} ${event.identifier}`;
    const entry = byFunction.get(key) ?? { function: key, calls: 0, readBytes: 0, executionMs: 0, callers: {} };
    entry.calls++;
    entry.readBytes += event.usageStats?.databaseReadBytes ?? 0;
    entry.executionMs += (event.executionTime ?? 0) * 1000;
    entry.callers[caller] = (entry.callers[caller] ?? 0) + 1;
    byFunction.set(key, entry);
    readBytes += event.usageStats?.databaseReadBytes ?? 0;
    if (event.cachedResult === true) cached++;
  }
  const perMin = (count) => round(count / minutes);
  const warnings = [];
  // `--history N` returns the newest N events: if exactly N came back, older events were cut off and the rate is only
  // valid for the covered span. Otherwise the log simply does not reach back that far (retention or a short run).
  const covered = newest - oldest;
  const truncated = covered < windowMs * 0.95;
  if (historyLimit !== undefined && events.length >= historyLimit && truncated) {
    warnings.push(`history limit ${historyLimit} was reached after ${round(covered / 60_000)} min: older events were cut off; raise --history`);
  } else if (truncated) {
    warnings.push(`log history covers ${round(covered / 60_000)} min of the requested ${round(windowMs / 60_000)} min; rates use the covered span`);
  }
  if (minutes < 2) warnings.push("fewer than 2 minutes of data; the rate is not reliable");
  return {
    scenario, windowStart, windowEnd: newest, spanMin: round(minutes, 2), truncated, totalCalls: inWindow.length, callsPerMin: perMin(inWindow.length),
    executedPerMin: perMin(inWindow.length - cached), cachedShare: round(cached / inWindow.length, 3), readMBPerMin: round(readBytes / 1e6 / minutes, 2),
    byCaller: Object.fromEntries(Object.entries(byCaller).map(([name, count]) => [name, { calls: count, perMin: perMin(count) }])),
    byCategory: Object.fromEntries(Object.entries(byCategory).map(([name, count]) => [name, { calls: count, perMin: perMin(count) }])),
    topFunctions: [...byFunction.values()].sort((a, b) => b.calls - a.calls).slice(0, 15)
      .map((entry) => ({ function: entry.function, calls: entry.calls, perMin: perMin(entry.calls), readMBPerMin: round(entry.readBytes / 1e6 / minutes, 2), callers: entry.callers })),
    warnings,
  };
}

/** Validate a sample against its scenario definition: contaminated samples must not enter comparisons. */
export function validateSample(summary, scenarioId) {
  const scenario = SCENARIOS[scenarioId];
  const problems = [];
  if (!scenario) return ["unknown scenario"];
  if (summary.empty) return ["empty sample"];
  for (const caller of scenario.forbidCallers ?? []) {
    if ((summary.byCaller?.[caller]?.calls ?? 0) > 0) problems.push(`caller ${caller} present (${summary.byCaller[caller].perMin}/min): ${CALLER_GROUPS[caller] ?? caller} traffic contaminates this scenario`);
  }
  for (const caller of scenario.requireCallers ?? []) {
    if (!(summary.byCaller?.[caller]?.calls > 0)) problems.push(`caller ${caller} absent: no browser subscription traffic was observed`);
  }
  for (const category of scenario.expectCategories ?? []) {
    if (!(summary.byCategory?.[category]?.calls > 0)) problems.push(`expected category ${category} absent: the scenario may not have been exercised`);
  }
  return problems;
}

export function reduction(before, after) {
  if (!(before > 0)) return null;
  return round(((before - after) / before) * 100, 1);
}

/** The recorded idle baseline must reproduce the stated 83.6% reduction. */
export function baselineReduction() {
  return reduction(RECORDED_BASELINE.beforePerMin, RECORDED_BASELINE.afterPerMin);
}

/** Add one sample to a measurement set (immutable update). */
export function recordSample(set, { scenario, phase, summary, note, deployment, recordedAt }) {
  const next = structuredClone(set ?? { schema: "mc.convex-measurements/v1", scenarios: {} });
  next.scenarios[scenario] ??= {};
  next.scenarios[scenario][phase] = { summary, note: note ?? null, deployment: deployment ?? null, recordedAt, valid: validateSample(summary, scenario).length === 0,
    problems: validateSample(summary, scenario) };
  return next;
}

/** Comparable before/after table across every scenario in the set, with the recorded baseline for reference. */
export function renderTable(set) {
  const lines = ["| scenario | before calls/min | after calls/min | change | before MB read/min | after MB read/min | notes |", "| --- | ---: | ---: | ---: | ---: | ---: | --- |"];
  const idleBaseline = `recorded baseline ${RECORDED_BASELINE.beforePerMin} -> ${RECORDED_BASELINE.afterPerMin} (${baselineReduction()}% reduction)`;
  for (const [id, entry] of Object.entries(set?.scenarios ?? {})) {
    const b = entry.before; const a = entry.after;
    const rate = (sample) => (sample ? sample.summary.callsPerMin : "n/a");
    const mb = (sample) => (sample ? sample.summary.readMBPerMin : "n/a");
    const change = b && a ? (() => { const r = reduction(b.summary.callsPerMin, a.summary.callsPerMin); return r === null ? "n/a" : `${r > 0 ? "-" : "+"}${Math.abs(r)}%`; })() : "n/a";
    const notes = [];
    if (b && !b.valid) notes.push(`before INVALID: ${b.problems.join("; ")}`);
    if (a && !a.valid) notes.push(`after INVALID: ${a.problems.join("; ")}`);
    for (const sample of [b, a]) for (const warning of sample?.summary.warnings ?? []) notes.push(warning);
    if (id === RECORDED_BASELINE.scenario) notes.push(idleBaseline);
    lines.push(`| ${id} | ${rate(b)} | ${rate(a)} | ${change} | ${mb(b)} | ${mb(a)} | ${notes.join(" / ") || ""} |`);
  }
  return lines.join("\n");
}

/** Per-function drill-down for one scenario: which functions moved. */
export function renderFunctionDeltas(entry, limit = 10) {
  if (!entry?.before || !entry?.after) return "";
  const index = (sample) => new Map(sample.summary.topFunctions.map((fn) => [fn.function, fn]));
  const b = index(entry.before); const a = index(entry.after);
  const names = [...new Set([...b.keys(), ...a.keys()])];
  const rows = names.map((name) => ({ name, before: b.get(name)?.perMin ?? 0, after: a.get(name)?.perMin ?? 0 }))
    .sort((x, y) => Math.abs(y.after - y.before) - Math.abs(x.after - x.before)).slice(0, limit);
  return ["| function | before/min | after/min |", "| --- | ---: | ---: |", ...rows.map((row) => `| ${row.name} | ${row.before} | ${row.after} |`)].join("\n");
}
