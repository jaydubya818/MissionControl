// Clean-repeat guard: the repeat run must start from a workspace that provably does not contain the first run's
// completed application, and must generate its own Mission, plan, WorkOrders, assignments and implementation.
// Pure evaluation only; git/file observation lives in scripts/qualification/clean-repeat.mjs (read-only git commands).
// Plan: docs/qualification/clean-repeat-plan.md
import { summarizeInterventions } from "./reliability-drill.mjs";

export const RUN1_SCHEMA = "mc.clean-repeat-run1/v1";
export const DEFAULT_SEED_ALLOW = Object.freeze(["README.md", "LICENSE", ".gitignore", ".gitkeep", ".gitattributes"]);

export function parseRepeatArguments(argv) {
  const options = { command: "plan", repo: undefined, run1: undefined, run2: undefined, repoRoot: undefined, repeatRoot: undefined, repeatRepo: undefined,
    baseline: undefined, out: undefined, mode: "new-repo", seedAllow: [...DEFAULT_SEED_ALLOW], maxCommits: 3 };
  const args = [...argv];
  if (args[0] && !args[0].startsWith("--")) options.command = args.shift();
  for (let index = 0; index < args.length; index++) {
    const value = args[index];
    const next = () => { if (index + 1 >= args.length) throw new Error(`${value} needs a value`); return args[++index]; };
    if (value === "--repo") options.repo = next();
    else if (value === "--run1") options.run1 = next();
    else if (value === "--run2") options.run2 = next();
    else if (value === "--repo-root") options.repoRoot = next();
    else if (value === "--repeat-root") options.repeatRoot = next();
    else if (value === "--repeat-repo") options.repeatRepo = next();
    else if (value === "--baseline") options.baseline = next();
    else if (value === "--out") options.out = next();
    else if (value === "--mode") options.mode = next();
    else if (value === "--seed-allow") options.seedAllow = next().split(",").map((item) => item.trim()).filter(Boolean);
    else if (value === "--max-commits") options.maxCommits = Number(next());
    else throw new Error(`Unknown argument: ${value}`);
  }
  if (!["plan", "capture-run1", "check", "independence", "compare"].includes(options.command)) throw new Error(`Unknown command ${options.command}`);
  if (!["new-repo", "same-baseline"].includes(options.mode)) throw new Error("--mode must be new-repo or same-baseline");
  return options;
}

export function cleanRepeatRefusal(options) {
  const need = (flag, value) => (value ? null : `${flag} is required for ${options.command}.`);
  if (options.command === "capture-run1") return need("--repo-root", options.repoRoot) ?? need("--baseline", options.baseline) ?? need("--out", options.out);
  if (options.command === "check") return need("--run1", options.run1) ?? need("--repeat-root", options.repeatRoot) ?? need("--repeat-repo", options.repeatRepo);
  if (options.command === "independence" || options.command === "compare") return need("--run1", options.run1) ?? need("--run2", options.run2);
  return null;
}

const check = (id, pass, detail) => ({ id, pass: Boolean(pass), detail });
const matchesSeed = (path, seedAllow) => seedAllow.includes(path);

/**
 * observation = { headSha, headTree, commitCount, files: [{path, blob}], status: string[] (porcelain --ignored lines),
 *   worktreeCount, remotes: string[], gitCommonDir, realRoot, run1ObjectPresent, run1IsAncestor }
 */
export function evaluateRepeatWorkspace(run1, observation, options = {}) {
  const mode = options.mode ?? "new-repo";
  const seedAllow = options.seedAllow ?? DEFAULT_SEED_ALLOW;
  const maxCommits = options.maxCommits ?? 3;
  const o = observation ?? {};
  const results = [];
  const appBlobs = new Set((run1?.appFiles ?? []).map((file) => file.blob));
  const appPaths = new Set((run1?.appFiles ?? []).map((file) => file.path));
  const files = o.files ?? [];

  results.push(check("run1-record", run1?.schema === RUN1_SCHEMA && Boolean(run1.repo) && Boolean(run1.baseSha) && Boolean(run1.finalSha)
    && Array.isArray(run1.appFiles) && run1.appFiles.length > 0,
  "run-1 record must carry repo, baseSha, finalSha and a non-empty appFiles manifest"));
  results.push(check("observed", Boolean(o.headSha && o.headTree), "repeat checkout HEAD and tree were observed"));

  if (mode === "new-repo") {
    results.push(check("different-repository", options.repeatRepo !== run1?.repo && !(o.remotes ?? []).some((url) => String(url).includes(String(run1?.repo))),
      `repeat repo ${options.repeatRepo} vs run-1 ${run1?.repo}; remotes must not reference the run-1 repository`));
    results.push(check("different-base", o.headSha !== run1?.baseSha && o.headSha !== run1?.finalSha,
      `repeat base ${o.headSha} must differ from run-1 base ${run1?.baseSha} and run-1 final ${run1?.finalSha}`));
  } else {
    results.push(check("same-baseline", o.headSha === run1?.baseSha && o.headTree === run1?.baseTree,
      `same-baseline mode: base ${o.headSha} / tree ${o.headTree} must equal run-1 baseline ${run1?.baseSha} / ${run1?.baseTree}`));
  }
  results.push(check("not-run1-result", o.headSha !== run1?.finalSha && o.headTree !== run1?.finalTree,
    "repeat base commit and tree must not be run-1's completed result"));
  results.push(check("no-prior-app-objects", o.run1ObjectPresent === false && o.run1IsAncestor === false,
    "run-1's final commit must be absent from the repeat repository's object store and not an ancestor of HEAD"));
  const unexpected = files.filter((file) => !matchesSeed(file.path, seedAllow));
  results.push(check("empty-of-application", unexpected.length === 0,
    unexpected.length ? `non-seed files present: ${unexpected.slice(0, 10).map((file) => file.path).join(", ")}${unexpected.length > 10 ? ", ..." : ""}` : `only seed files: ${files.map((file) => file.path).join(", ") || "(none)"}`));
  const overlap = files.filter((file) => appBlobs.has(file.blob) || appPaths.has(file.path));
  results.push(check("no-run1-content", overlap.length === 0,
    overlap.length ? `files matching run-1 application content: ${overlap.slice(0, 10).map((file) => file.path).join(", ")}` : "no path or blob matches the run-1 application manifest"));
  results.push(check("clean-working-tree", (o.status ?? []).length === 0,
    (o.status ?? []).length ? `git status --porcelain --ignored is not empty: ${(o.status ?? []).slice(0, 5).join(" | ")}` : "no tracked, untracked or ignored changes"));
  results.push(check("single-worktree", o.worktreeCount === 1, `git worktree list shows ${o.worktreeCount ?? "?"} entries`));
  results.push(check("shallow-history", Number.isSafeInteger(o.commitCount) && o.commitCount <= maxCommits, `commit count ${o.commitCount} (max ${maxCommits})`));
  results.push(check("not-run1-storage", Boolean(o.gitCommonDir) && o.gitCommonDir !== run1?.gitCommonDir
    && !(run1?.repoRoot && String(o.realRoot ?? "").startsWith(run1.repoRoot)),
  "repeat checkout must not share a git directory with, or live inside, the run-1 repository"));

  const failed = results.filter((result) => !result.pass).map((result) => result.id);
  return { verdict: failed.length ? "REFUSED" : "CLEAN", failed, results };
}

const idsOf = (rows) => (rows ?? []).map((row) => String(row._id ?? row));

/**
 * run2 = { missionId, startedAt, repeatBaseSha, plans, workOrders, assignments, attempts } (captured read-only from Convex).
 * Proves the repeat generated everything itself and consumed nothing from run 1.
 */
export function evaluateIndependence(run1, run2) {
  const seen = new Set([run1?.missionId, ...(run1?.planIds ?? []), ...(run1?.workOrderIds ?? []), ...(run1?.assignmentIds ?? []), ...(run1?.attemptIds ?? [])].filter(Boolean).map(String));
  const all = [...idsOf(run2?.plans), ...idsOf(run2?.workOrders), ...idsOf(run2?.assignments), ...idsOf(run2?.attempts)];
  const created = (rows) => (rows ?? []).every((row) => row._creationTime >= run2.startedAt);
  const results = [
    check("new-mission", Boolean(run2?.missionId) && String(run2.missionId) !== String(run1?.missionId), `run-2 mission ${run2?.missionId} vs run-1 ${run1?.missionId}`),
    check("own-plan", (run2?.plans ?? []).length > 0 && created(run2?.plans) && (run2?.plans ?? []).every((plan) => String(plan.missionId) === String(run2.missionId))
      && (run2?.plans ?? []).some((plan) => plan.revisionNumber === 1), "run 2 has its own plan, created after the repeat start, starting at revision 1"),
    check("own-work-orders", (run2?.workOrders ?? []).length > 0 && created(run2?.workOrders)
      && (run2?.workOrders ?? []).every((row) => String(row.missionId) === String(run2.missionId)), "every WorkOrder belongs to the run-2 Mission and was created after the repeat start"),
    check("own-assignments", (run2?.assignments ?? []).length > 0 && created(run2?.assignments), "run 2 generated its own assignments after the repeat start"),
    check("own-attempts", (run2?.attempts ?? []).length > 0 && created(run2?.attempts)
      && (run2?.attempts ?? []).every((row) => !row.metadata?.retryOfWorkflowRunId || !seen.has(String(row.metadata.retryOfWorkflowRunId))),
    "every Attempt was created after the repeat start and none retries a run-1 Attempt"),
    check("no-shared-ids", all.every((id) => !seen.has(id)), "no run-2 record shares an ID with run 1"),
    check("attempt-base", (run2?.attempts ?? []).every((row) => !row.baseSha || row.baseSha === run2.repeatBaseSha) && Boolean(run2?.repeatBaseSha)
      && run2.repeatBaseSha !== run1?.finalSha, "every Attempt's base is the repeat base and not run-1's result"),
  ];
  const failed = results.filter((result) => !result.pass).map((result) => result.id);
  return { verdict: failed.length ? "NOT_INDEPENDENT" : "INDEPENDENT", failed, results };
}

/** Intervention comparison for the qualification record. Lower is better; the target is zero unplanned interventions. */
export function compareInterventions(run1, run2) {
  const a = run1?.interventions ?? summarizeInterventions([]);
  const b = run2?.interventions ?? summarizeInterventions([]);
  const kinds = [...new Set([...Object.keys(a.byKind ?? {}), ...Object.keys(b.byKind ?? {})])].sort();
  const rows = [
    { metric: "humanInterventions", run1: a.humanInterventions ?? 0, run2: b.humanInterventions ?? 0 },
    { metric: "requiredApprovals", run1: a.requiredApprovals ?? 0, run2: b.requiredApprovals ?? 0 },
    { metric: "supervisorRestarts", run1: a.supervisorRestarts ?? 0, run2: b.supervisorRestarts ?? 0 },
    ...kinds.map((kind) => ({ metric: `kind:${kind}`, run1: a.byKind?.[kind] ?? 0, run2: b.byKind?.[kind] ?? 0 })),
  ].map((row) => ({ ...row, delta: row.run2 - row.run1 }));
  const humans = rows[0];
  const verdict = humans.run2 < humans.run1 ? "IMPROVED" : humans.run2 === humans.run1 ? "SAME" : "REGRESSED";
  const markdown = ["| metric | run 1 | run 2 | delta |", "| --- | ---: | ---: | ---: |",
    ...rows.map((row) => `| ${row.metric} | ${row.run1} | ${row.run2} | ${row.delta > 0 ? "+" : ""}${row.delta} |`)].join("\n");
  return { verdict, zeroInterventionRepeat: humans.run2 === 0, rows, markdown };
}
