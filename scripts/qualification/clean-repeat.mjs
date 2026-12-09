#!/usr/bin/env node
// Clean-repeat guard CLI. Read-only: git inspection and JSON files only. It never writes to a repository, to
// Convex, or to a worker, and never creates a Mission or deployment. Plan: docs/qualification/clean-repeat-plan.md
//
//   node scripts/qualification/clean-repeat.mjs capture-run1 --repo owner/name --repo-root <run-1 checkout> --baseline <sha> --out run1.json
//   node scripts/qualification/clean-repeat.mjs check --run1 run1.json --repeat-root <new checkout> --repeat-repo owner/name [--mode new-repo|same-baseline]
//   node scripts/qualification/clean-repeat.mjs independence --run1 run1.json --run2 run2-capture.json
//   node scripts/qualification/clean-repeat.mjs compare --run1 run1.json --run2 run2.json
import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  RUN1_SCHEMA, cleanRepeatRefusal, compareInterventions, evaluateIndependence, evaluateRepeatWorkspace, parseRepeatArguments,
} from "./lib/clean-repeat.mjs";

const git = (root, args, allowFail = false) => {
  try {
    return execFileSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch (error) {
    if (allowFail) return null;
    throw error;
  }
};
const parseTree = (text) => text.split("\n").filter(Boolean).map((line) => {
  const [meta, path] = line.split("\t");
  return { path, blob: meta.split(" ")[2] };
});

export function observeCheckout(root, run1) {
  const realRoot = realpathSync(root);
  const headSha = git(root, ["rev-parse", "HEAD"], true);
  const headTree = git(root, ["rev-parse", "HEAD^{tree}"], true);
  const files = headSha ? parseTree(git(root, ["ls-tree", "-r", "--full-tree", "HEAD"])) : [];
  const status = git(root, ["status", "--porcelain", "--ignored"], true)?.split("\n").filter(Boolean) ?? ["<git status failed>"];
  const worktrees = git(root, ["worktree", "list", "--porcelain"], true)?.split("\n").filter((line) => line.startsWith("worktree ")).length ?? 0;
  const remotes = git(root, ["remote", "-v"], true)?.split("\n").filter(Boolean).map((line) => line.split(/\s+/)[1]) ?? [];
  const commonDir = git(root, ["rev-parse", "--git-common-dir"], true);
  const finalPresent = run1?.finalSha ? git(root, ["cat-file", "-e", `${run1.finalSha}^{commit}`], true) !== null : false;
  const isAncestor = finalPresent && headSha ? git(root, ["merge-base", "--is-ancestor", run1.finalSha, "HEAD"], true) !== null : false;
  return {
    headSha, headTree, files, status, worktreeCount: worktrees, remotes, realRoot,
    commitCount: headSha ? Number(git(root, ["rev-list", "--count", "HEAD"], true) ?? Number.NaN) : Number.NaN,
    gitCommonDir: commonDir ? realpathSync(commonDir.startsWith("/") ? commonDir : `${root}/${commonDir}`) : undefined,
    run1ObjectPresent: finalPresent, run1IsAncestor: isAncestor,
  };
}

export function captureRun1(options) {
  const root = options.repoRoot;
  const finalSha = git(root, ["rev-parse", "HEAD"]);
  const baseFiles = new Map(parseTree(git(root, ["ls-tree", "-r", "--full-tree", options.baseline])).map((file) => [file.path, file.blob]));
  const appFiles = parseTree(git(root, ["ls-tree", "-r", "--full-tree", "HEAD"])).filter((file) => baseFiles.get(file.path) !== file.blob);
  const commonDir = git(root, ["rev-parse", "--git-common-dir"]);
  return {
    schema: RUN1_SCHEMA, repo: options.repo ?? null, baseSha: git(root, ["rev-parse", options.baseline]), baseTree: git(root, ["rev-parse", `${options.baseline}^{tree}`]),
    finalSha, finalTree: git(root, ["rev-parse", "HEAD^{tree}"]), appFiles, repoRoot: realpathSync(root),
    gitCommonDir: realpathSync(commonDir.startsWith("/") ? commonDir : `${root}/${commonDir}`), capturedAt: Date.now(),
    note: "Fill repo, missionId, planIds, workOrderIds, assignmentIds, attemptIds and interventions (from the drill ledger summary) before the repeat.",
  };
}

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

async function main() {
  let options;
  try { options = parseRepeatArguments(process.argv.slice(2)); } catch (error) { console.error(String(error.message)); process.exit(2); }
  const reason = cleanRepeatRefusal(options);
  if (reason) { console.error(`refused: ${reason}`); process.exit(2); }
  if (options.command === "plan") {
    console.log(JSON.stringify({ mode: "PLAN_ONLY", steps: ["capture-run1 (read-only git) after run 1 is accepted", "create the repeat repository/checkout OUT OF BAND with only seed files",
      "check --run1 ... --repeat-root ... (must print CLEAN before the repeat Mission is created)", "run the repeat through the canonical intake; capture its records read-only",
      "independence --run1 ... --run2 ...", "compare --run1 ... --run2 ..."], doc: "docs/qualification/clean-repeat-plan.md" }, null, 2));
    return;
  }
  if (options.command === "capture-run1") {
    const record = captureRun1(options);
    writeFileSync(options.out, `${JSON.stringify(record, null, 2)}\n`);
    console.log(JSON.stringify({ out: options.out, baseSha: record.baseSha, finalSha: record.finalSha, appFiles: record.appFiles.length }, null, 2));
    return;
  }
  if (options.command === "check") {
    const run1 = readJson(options.run1);
    const result = evaluateRepeatWorkspace(run1, observeCheckout(options.repeatRoot, run1), options);
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.verdict === "CLEAN" ? 0 : 1);
  }
  if (options.command === "independence") {
    const result = evaluateIndependence(readJson(options.run1), readJson(options.run2));
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.verdict === "INDEPENDENT" ? 0 : 1);
  }
  const result = compareInterventions(readJson(options.run1), readJson(options.run2));
  console.log(result.markdown);
  console.log(JSON.stringify({ verdict: result.verdict, zeroInterventionRepeat: result.zeroInterventionRepeat }));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
