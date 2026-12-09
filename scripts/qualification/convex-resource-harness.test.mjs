import { describe, expect, it } from "vitest";
import { readLogHistory } from "./convex-resource-harness.mjs";
import {
  RECORDED_BASELINE, SCENARIOS, baselineReduction, classifyFunction, harnessRefusal, parseHarnessArguments, recordSample, reduction, renderFunctionDeltas,
  renderTable, summarizeLogs, validateSample,
} from "./lib/convex-resource-harness.mjs";

const START = 1_800_000_000; // seconds
let sequence = 0;
const event = (secondsFromStart, identifier, caller = "HttpApi", extra = {}) => ({
  kind: "Completion", udfType: extra.udfType ?? "Query", identifier, caller, timestamp: START + secondsFromStart, cachedResult: extra.cached ?? false,
  executionTime: 0.01, executionId: `e${++sequence}`, usageStats: { databaseReadBytes: extra.bytes ?? 1000 },
});
/** n events spread evenly over `minutes` minutes. */
const spread = (n, minutes, identifier, caller, extra) => Array.from({ length: n }, (_, i) => event((i / n) * minutes * 60, identifier, caller, extra));

describe("summarizeLogs", () => {
  it("computes calls/min over the covered window and attributes callers and categories", () => {
    const lines = [
      ...spread(60, 10, "serviceCommands:claim", "Action", { udfType: "Mutation" }),
      ...spread(30, 10, "runtimeCompatibility:get", "SyncWorker", { cached: true, bytes: 0 }),
      ...spread(10, 10, "missionPlanning:claimInternal", "Action", { udfType: "Mutation" }),
      event(600, "workflowRuns:list"),
    ];
    const summary = summarizeLogs(lines, { windowMs: 10 * 60_000 });
    expect(summary.totalCalls).toBe(101);
    expect(summary.callsPerMin).toBeCloseTo(10.1, 1);
    expect(summary.byCaller.SyncWorker.calls).toBe(30);
    expect(summary.byCategory.planning.calls).toBe(10);
    expect(summary.cachedShare).toBeCloseTo(30 / 101, 2);
    expect(summary.topFunctions[0]).toMatchObject({ function: "Mutation serviceCommands:claim", calls: 60 });
    expect(summary.warnings).toEqual([]);
    expect(summarizeLogs(lines, { windowMs: 10 * 60_000, historyLimit: 101 }).warnings).toEqual([]);
  });

  it("uses only the trailing window and flags truncated history instead of inventing a rate", () => {
    const old = spread(100, 5, "old:fn");
    const recent = Array.from({ length: 20 }, (_, i) => event(3600 + i * 30, "recent:fn"));
    const windowed = summarizeLogs([...old, ...recent], { windowMs: 10 * 60_000 });
    expect(windowed.byCategory.other.calls).toBe(20);
    const short = summarizeLogs(spread(30, 3, "a:b"), { windowMs: 10 * 60_000 });
    expect(short.truncated).toBe(true);
    expect(short.warnings.join(" ")).toMatch(/covers 2\.9 min of the requested 10 min/);
    const capped = summarizeLogs(spread(30, 3, "a:b"), { windowMs: 10 * 60_000, historyLimit: 30 });
    expect(capped.warnings.join(" ")).toMatch(/history limit 30 was reached/);
  });

  it("ignores non-completion lines and reports an empty sample explicitly", () => {
    const summary = summarizeLogs([{ kind: "Progress", timestamp: START, identifier: "x:y" }, null, {}]);
    expect(summary).toMatchObject({ empty: true, totalCalls: 0 });
    expect(validateSample(summary, "idle")).toEqual(["empty sample"]);
  });
});

describe("scenario validation", () => {
  const worker = [...spread(40, 10, "workspaceHostBindings:report", "HttpApi", { udfType: "Mutation" })];
  it("accepts an idle sample with only worker traffic", () => {
    expect(validateSample(summarizeLogs(worker), "idle")).toEqual([]);
  });
  it("rejects an idle sample contaminated by browser subscriptions", () => {
    const problems = validateSample(summarizeLogs([...worker, ...spread(20, 10, "agents:listAll", "SyncWorker")]), "idle");
    expect(problems.join(" ")).toMatch(/SyncWorker present/);
  });
  it("requires browser traffic for the browser scenario and expected categories for execution scenarios", () => {
    expect(validateSample(summarizeLogs(worker), "browser-subscriptions").join(" ")).toMatch(/SyncWorker absent/);
    expect(validateSample(summarizeLogs(worker), "active-execution").join(" ")).toMatch(/lease-renewal absent/);
    const exec = [...worker, ...spread(20, 10, "factory/attempts:renewInternal", "Action", { udfType: "Mutation" }), ...spread(5, 10, "factory/attempts:reportInternal", "Action", { udfType: "Mutation" })];
    expect(validateSample(summarizeLogs(exec), "active-execution")).toEqual([]);
  });
  it("covers every scenario named in the qualification brief", () => {
    expect(Object.keys(SCENARIOS)).toEqual(expect.arrayContaining(["idle", "active-execution", "browser-subscriptions", "multiple-workers", "planning",
      "verification", "worker-restart", "lease-renewal", "recovery"]));
  });
  it.each([
    ["serviceCommands:renewFactoryAttempt", "lease-renewal"], ["factory/attempts:renewInternal", "lease-renewal"],
    ["missionPlanning:claimInternal", "planning"], ["factory/attempts:markSandboxOrphansInternal", "recovery"],
    ["runtimeCompatibility:get", "worker-registration"], ["serviceCommands:claim", "receipts"], ["workflowRuns:list", "worker-execution"], ["tasks:listAll", "other"],
  ])("classifies %s as %s", (name, category) => expect(classifyFunction(name)).toBe(category));
});

describe("before/after tables", () => {
  it("reproduces the recorded 84 -> 13.8 idle baseline as an 83.6% reduction", () => {
    expect(RECORDED_BASELINE).toMatchObject({ beforePerMin: 84, afterPerMin: 13.8 });
    expect(baselineReduction()).toBe(83.6);
    expect(reduction(0, 5)).toBeNull();
  });

  it("renders comparable rows, marks invalid samples, and shows function deltas", () => {
    const before = summarizeLogs([...spread(84 * 10, 10, "agents:listAll", "SyncWorker"), ...spread(20, 10, "workspaceHostBindings:report", "HttpApi")]);
    const after = summarizeLogs(spread(138, 10, "workspaceHostBindings:report", "HttpApi"));
    let set = recordSample(undefined, { scenario: "idle", phase: "before", summary: before, note: "browser open", recordedAt: 1 });
    set = recordSample(set, { scenario: "idle", phase: "after", summary: after, recordedAt: 2 });
    const table = renderTable(set);
    expect(table).toMatch(/\| idle \| 86\.\d \| 13\.\d \| -83\.\d% \|/);
    expect(table).toContain("before INVALID");
    expect(table).toContain("recorded baseline 84 -> 13.8 (83.6% reduction)");
    expect(renderFunctionDeltas(set.scenarios.idle)).toContain("Query agents:listAll");
    expect(set.scenarios.idle.after.valid).toBe(true);
  });

  it("a scenario with only one phase renders n/a rather than inventing a comparison", () => {
    const set = recordSample(undefined, { scenario: "planning", phase: "before", summary: summarizeLogs(spread(40, 10, "missionPlanning:claimInternal", "Action")), recordedAt: 1 });
    expect(renderTable(set)).toMatch(/\| planning \| 4\.\d \| n\/a \| n\/a \|/);
  });
});

describe("CLI parsing and read-only log reading", () => {
  it("refuses incomplete sample requests", () => {
    expect(harnessRefusal(parseHarnessArguments(["sample", "--scenario", "nope", "--phase", "before", "--set", "m.json", "--deployment", "local"]))).toMatch(/--scenario/);
    expect(harnessRefusal(parseHarnessArguments(["sample", "--scenario", "idle", "--phase", "during", "--set", "m.json", "--deployment", "local"]))).toMatch(/--phase/);
    expect(harnessRefusal(parseHarnessArguments(["sample", "--scenario", "idle", "--phase", "before", "--set", "m.json"]))).toMatch(/--deployment/);
    expect(harnessRefusal(parseHarnessArguments(["sample", "--scenario", "idle", "--phase", "before", "--set", "m.json", "--deployment", "local", "--window-ms", "1000"]))).toMatch(/at least 60000/);
    expect(harnessRefusal(parseHarnessArguments(["sample", "--scenario", "idle", "--phase", "before", "--set", "m.json", "--from-file", "x.jsonl"]))).toBeNull();
    expect(() => parseHarnessArguments(["--write"])).toThrow(/Unknown argument/);
  });

  it("only ever invokes `convex logs --history`, keeping partial output when the stream is stopped by the timeout", () => {
    const calls = [];
    const run = (command, args) => {
      calls.push([command, ...args]);
      const error = new Error("timed out");
      error.stdout = `Watching logs\n${JSON.stringify(event(0, "a:b"))}\n${JSON.stringify(event(60, "a:c"))}\n`;
      throw error;
    };
    const lines = readLogHistory("adept-goldfish-756", 500, run);
    expect(lines).toHaveLength(2);
    expect(calls).toEqual([["npx", "convex", "logs", "--history", "500", "--success", "--jsonl", "--deployment", "adept-goldfish-756"]]);
  });
});
