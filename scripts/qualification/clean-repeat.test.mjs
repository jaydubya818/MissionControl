import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { captureRun1, observeCheckout } from "./clean-repeat.mjs";
import { cleanRepeatRefusal, compareInterventions, evaluateIndependence, evaluateRepeatWorkspace, parseRepeatArguments } from "./lib/clean-repeat.mjs";
import { interventionEntry, summarizeInterventions } from "./lib/reliability-drill.mjs";

const git = (cwd, ...args) => execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" }).trim();
let root; let run1Dir; let run1;

function initRepo(dir, files) {
  mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q", "-b", "main");
  for (const [path, content] of Object.entries(files)) { mkdirSync(join(dir, path, ".."), { recursive: true }); writeFileSync(join(dir, path), content); }
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "init");
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "clean-repeat-"));
  run1Dir = join(root, "run1");
  initRepo(run1Dir, { "README.md": "# seed\n" });
  const baseline = git(run1Dir, "rev-parse", "HEAD");
  writeFileSync(join(run1Dir, "index.html"), "<h1>To-do</h1>\n");
  mkdirSync(join(run1Dir, "src"));
  writeFileSync(join(run1Dir, "src/app.js"), "console.log('todo');\n");
  git(run1Dir, "add", "-A");
  git(run1Dir, "commit", "-q", "-m", "app");
  run1 = { ...captureRun1({ repoRoot: run1Dir, baseline, repo: "owner/todo-run1" }), missionId: "mission-1",
    interventions: summarizeInterventions([interventionEntry({ kind: "MANUAL_DISPATCH", reason: "x" }), interventionEntry({ kind: "WORKSPACE_EDIT", reason: "y" })]) };
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const evaluate = (dir, extra = {}) => evaluateRepeatWorkspace(run1, observeCheckout(dir, run1), { repeatRepo: "owner/todo-run2", ...extra });

describe("clean-repeat workspace guard (real git)", () => {
  it("captures the run-1 application manifest relative to the baseline", () => {
    expect(run1.appFiles.map((file) => file.path).sort()).toEqual(["index.html", "src/app.js"]);
    expect(run1.finalSha).not.toBe(run1.baseSha);
  });

  it("accepts a fresh repository containing only a seed README", () => {
    const dir = join(root, "fresh");
    initRepo(dir, { "README.md": "# repeat\n" });
    const result = evaluate(dir);
    expect(result.failed).toEqual([]);
    expect(result.verdict).toBe("CLEAN");
  });

  it("refuses a clone of the run-1 repository (completed application present, shared history)", () => {
    const dir = join(root, "clone");
    execFileSync("git", ["clone", "-q", run1Dir, dir]);
    const result = evaluate(dir);
    expect(result.verdict).toBe("REFUSED");
    expect(result.failed).toEqual(expect.arrayContaining(["different-base", "not-run1-result", "no-prior-app-objects", "empty-of-application", "no-run1-content"]));
  });

  it("refuses a fresh repository into which the completed application was copied and committed (renamed paths still match by content)", () => {
    const dir = join(root, "injected");
    initRepo(dir, { "README.md": "# repeat\n", "site/home.html": readFileSync(join(run1Dir, "index.html"), "utf8") });
    const result = evaluate(dir);
    expect(result.verdict).toBe("REFUSED");
    expect(result.failed).toEqual(expect.arrayContaining(["empty-of-application", "no-run1-content"]));
  });

  it("refuses uncommitted or ignored application files in the working tree", () => {
    const dir = join(root, "dirty");
    initRepo(dir, { "README.md": "# repeat\n", ".gitignore": "dist/\n" });
    mkdirSync(join(dir, "dist"));
    writeFileSync(join(dir, "dist/index.html"), "<h1>To-do</h1>\n");
    expect(evaluate(dir).failed).toContain("clean-working-tree");
  });

  it("refuses a second worktree and a long history", () => {
    const dir = join(root, "multi");
    initRepo(dir, { "README.md": "# repeat\n" });
    git(dir, "worktree", "add", "-q", join(root, "multi-wt"), "-b", "other");
    expect(evaluate(dir).failed).toContain("single-worktree");
    for (let i = 0; i < 4; i++) git(dir, "commit", "-q", "--allow-empty", "-m", `c${i}`);
    expect(evaluate(dir).failed).toContain("shallow-history");
  });

  it("refuses a repeat nested inside the run-1 repository", () => {
    const dir = join(run1Dir, "nested-repeat");
    initRepo(dir, { "README.md": "# repeat\n" });
    expect(evaluate(dir).failed).toContain("not-run1-storage");
  });

  it("same-baseline mode requires the exact run-1 baseline commit and tree, and still forbids the app", () => {
    const dir = join(root, "same");
    execFileSync("git", ["clone", "-q", run1Dir, dir]);
    git(dir, "checkout", "-q", "--detach", run1.baseSha);
    const result = evaluate(dir, { mode: "same-baseline" });
    expect(result.results.find((entry) => entry.id === "same-baseline").pass).toBe(true);
    expect(result.results.find((entry) => entry.id === "empty-of-application").pass).toBe(true);
    expect(result.failed).toContain("no-prior-app-objects"); // the clone still holds run 1's final commit object
  });

  it("an incomplete run-1 record or unobserved checkout can never be CLEAN", () => {
    expect(evaluateRepeatWorkspace({}, {}, {}).verdict).toBe("REFUSED");
  });
});

describe("independence and comparison", () => {
  const run1Ids = { ...run1Like(), missionId: "m1", planIds: ["p1"], workOrderIds: ["w1"], assignmentIds: ["a1"], attemptIds: ["t1"] };
  function run1Like() { return { finalSha: "f".repeat(40) }; }
  const good = { missionId: "m2", startedAt: 1000, repeatBaseSha: "b".repeat(40),
    plans: [{ _id: "p2", missionId: "m2", revisionNumber: 1, _creationTime: 1100 }],
    workOrders: [{ _id: "w2", missionId: "m2", _creationTime: 1200 }], assignments: [{ _id: "a2", _creationTime: 1300 }],
    attempts: [{ _id: "t2", _creationTime: 1400, baseSha: "b".repeat(40) }] };

  it("accepts a repeat that generated everything itself", () => {
    expect(evaluateIndependence(run1Ids, good).verdict).toBe("INDEPENDENT");
  });

  it.each([
    ["reuses the run-1 Mission", { missionId: "m1" }, "new-mission"],
    ["reuses a run-1 WorkOrder id", { workOrders: [{ _id: "w1", missionId: "m2", _creationTime: 1200 }] }, "no-shared-ids"],
    ["has a WorkOrder older than the repeat start", { workOrders: [{ _id: "w9", missionId: "m2", _creationTime: 10 }] }, "own-work-orders"],
    ["retries a run-1 Attempt", { attempts: [{ _id: "t2", _creationTime: 1400, metadata: { retryOfWorkflowRunId: "t1" } }] }, "own-attempts"],
    ["uses run 1's result as the base", { repeatBaseSha: "f".repeat(40), attempts: [] }, "attempt-base"],
    ["has no plan", { plans: [] }, "own-plan"],
  ])("rejects a repeat that %s", (_name, patch, failedId) => {
    const result = evaluateIndependence(run1Ids, { ...good, ...patch });
    expect(result.verdict).toBe("NOT_INDEPENDENT");
    expect(result.failed).toContain(failedId);
  });

  it("compares intervention counts and flags a regression", () => {
    const one = { interventions: summarizeInterventions([interventionEntry({ kind: "MANUAL_RETRY", reason: "a" }), interventionEntry({ kind: "DATA_FIX", reason: "b" })]) };
    expect(compareInterventions(one, { interventions: summarizeInterventions([]) })).toMatchObject({ verdict: "IMPROVED", zeroInterventionRepeat: true });
    expect(compareInterventions(one, one).verdict).toBe("SAME");
    const worse = compareInterventions({ interventions: summarizeInterventions([]) }, one);
    expect(worse.verdict).toBe("REGRESSED");
    expect(worse.markdown).toContain("| humanInterventions | 0 | 2 | +2 |");
  });

  it("parses arguments and refuses missing inputs", () => {
    expect(cleanRepeatRefusal(parseRepeatArguments(["check", "--run1", "r.json"]))).toMatch(/--repeat-root/);
    expect(cleanRepeatRefusal(parseRepeatArguments(["plan"]))).toBeNull();
    expect(() => parseRepeatArguments(["check", "--mode", "weird"])).toThrow(/--mode/);
    expect(() => parseRepeatArguments(["--bogus"])).toThrow(/Unknown argument/);
  });
});
