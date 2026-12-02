import { execFile } from "node:child_process";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertFactoryCandidateUnchanged,
  captureVerificationDocument,
  assertPlanningWorktreeUnchanged,
  commitFactoryChanges,
  ensureFactoryWorktree,
  ensurePlanningWorktree,
  ensureVerificationWorktree,
  inspectCandidateChange,
  inspectFactoryCandidateHygiene,
  listChangedFiles,
  prepareFactoryDependencies,
  releasePlanningWorktree,
} from "../factoryGitRuntime.js";

const execFileAsync = promisify(execFile);
const cleanup: string[] = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(cleanup.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("Factory Git runtime", () => {
  it("captures immutable document bytes and rejects symlinks, invalid UTF-8 and changed trees", async () => {
    const repository = await mkdtemp(path.join(tmpdir(), "mc-verifier-blob-")); cleanup.push(repository);
    await git(repository, ["init", "-b", "main"]);
    await git(repository, ["config", "user.name", "Synthetic Test"]);
    await git(repository, ["config", "user.email", "synthetic@example.test"]);
    await writeFile(path.join(repository, "document.md"), "# Synthetic original\n");
    await writeFile(path.join(repository, "invalid.md"), Buffer.from([0xff]));
    await writeFile(path.join(repository, "bom.md"), Buffer.from("\ufeff# Synthetic BOM\n", "utf8"));
    await symlink("document.md", path.join(repository, "link.md"));
    await git(repository, ["add", "."]); await git(repository, ["commit", "-m", "Synthetic verification subject"]);
    const candidateSha = (await git(repository, ["rev-parse", "HEAD"])).stdout.trim();
    const treeSha = (await git(repository, ["rev-parse", "HEAD^{tree}"])).stdout.trim();
    const input = { repositoryRoot: repository, candidateSha, treeSha, path: "document.md" };
    await writeFile(path.join(repository, "document.md"), "Uncommitted substitution\n");
    expect(await captureVerificationDocument(input)).toMatchObject({ content: "# Synthetic original\n", candidateSha, treeSha });
    expect((await captureVerificationDocument({ ...input, path: "bom.md" })).content).toBe("\ufeff# Synthetic BOM\n");
    await expect(captureVerificationDocument({ ...input, path: "invalid.md" })).rejects.toThrow();
    await expect(captureVerificationDocument({ ...input, path: "link.md" })).rejects.toThrow("document blob");
    await expect(captureVerificationDocument({ ...input, treeSha: "0".repeat(40) })).rejects.toThrow("tree changed");
    await expect(captureVerificationDocument({ ...input, path: "../document.md" })).rejects.toThrow("identity");
  });
  it("creates and reconciles the exact worktree branch across retries", async () => {
    const repository = await mkdtemp(path.join(tmpdir(), "mc-factory-git-test-"));
    cleanup.push(repository);
    await git(repository, ["init", "-b", "main"]);
    await git(repository, ["config", "user.name", "Test"]);
    await git(repository, ["config", "user.email", "test@example.com"]);
    await mkdir(path.join(repository, "apps", "ui"), { recursive: true });
    await writeFile(path.join(repository, "apps", "ui", "App.tsx"), "export const value = 1;\n");
    await git(repository, ["add", "."]);
    await git(repository, ["commit", "-m", "Initial"]);
    const baseSha = (await git(repository, ["rev-parse", "HEAD"])).stdout.trim();

    const worktree = path.join(repository, ".mission-control", "worktrees", "attempt-1");
    await ensureFactoryWorktree({ checkoutRoot: repository, worktree, branch: "mc/attempt-1", baseSha });
    await writeFile(path.join(worktree, "apps", "ui", "App.tsx"), "export const value = 2;\n");
    expect(await listChangedFiles(worktree, baseSha)).toEqual(["apps/ui/App.tsx"]);
    const firstHead = await commitFactoryChanges({ worktree, changedFiles: ["apps/ui/App.tsx"], title: "Update app" });
    expect((await git(worktree, ["show", "-s", "--format=%an <%ae>", firstHead])).stdout.trim())
      .toBe("Test <test@example.com>");
    const candidate = await inspectCandidateChange(worktree, baseSha);
    expect(candidate).toMatchObject({ sourceRevision: baseSha, candidateRevision: firstHead, changedFiles: ["apps/ui/App.tsx"], linesAdded: 1, linesDeleted: 1 });
    await mkdir(path.join(worktree, ".mission-control", "skills", "delivery"), { recursive: true });
    await writeFile(path.join(worktree, ".mission-control", "skills", "delivery", "SKILL.md"), "# Delivery\n");
    await expect(assertFactoryCandidateUnchanged(worktree, firstHead)).resolves.toBeUndefined();
    await expect(assertFactoryCandidateUnchanged(worktree, firstHead)).resolves.toBeUndefined();

    await writeFile(path.join(repository, "README.md"), "moving default branch\n");
    await git(repository, ["add", "README.md"]);
    await git(repository, ["commit", "-m", "Advance main"]);
    // A moved non-ancestor default branch cannot silently replace the frozen base.
    await expect(inspectCandidateChange(worktree, "main")).rejects.toThrow();
    const exactBase = await inspectCandidateChange(worktree, "main", candidate.sourceRevision);
    expect(exactBase).toMatchObject({
      sourceRevision: candidate.sourceRevision,
      candidateRevision: candidate.candidateRevision,
      treeRevision: candidate.treeRevision,
    });

    const verificationWorktree = path.join(repository, ".mission-control", "worktrees", "verification-1");
    await expect(ensureVerificationWorktree({
      checkoutRoot: repository,
      worktree: verificationWorktree,
      candidateSha: candidate.candidateRevision,
      treeSha: candidate.treeRevision,
    })).resolves.toBe(verificationWorktree);
    await writeFile(path.join(verificationWorktree, "verification-output.tmp"), "untrusted side effect\n");
    await expect(ensureVerificationWorktree({
      checkoutRoot: repository,
      worktree: verificationWorktree,
      candidateSha: candidate.candidateRevision,
      treeSha: candidate.treeRevision,
    })).rejects.toThrow(/does not match the immutable candidate commit and tree/);
    await rm(path.join(verificationWorktree, "verification-output.tmp"));

    await writeFile(path.join(worktree, "verification-output.tmp"), "untrusted side effect\n");
    await expect(assertFactoryCandidateUnchanged(worktree, firstHead)).rejects.toThrow(/left repository changes behind/);
    await rm(path.join(worktree, "verification-output.tmp"));

    await ensureFactoryWorktree({ checkoutRoot: repository, worktree, branch: "mc/attempt-1", baseSha });
    expect(await listChangedFiles(worktree, baseSha)).toEqual(["apps/ui/App.tsx"]);
    expect(await commitFactoryChanges({ worktree, changedFiles: ["apps/ui/App.tsx"], title: "Update app" })).toBe(firstHead);
  });

  it("prepares frozen dependencies without changing source state", async () => {
    const repository = await mkdtemp(path.join(tmpdir(), "mc-factory-dependencies-"));
    cleanup.push(repository);
    await git(repository, ["init", "-b", "main"]);
    await git(repository, ["config", "user.name", "Test"]);
    await git(repository, ["config", "user.email", "test@example.com"]);
    await writeFile(path.join(repository, ".gitignore"), "node_modules/\n");
    await writeFile(path.join(repository, "package.json"), '{"private":true}\n');
    await writeFile(path.join(repository, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
    await git(repository, ["add", "."]);
    await git(repository, ["commit", "-m", "Initial"]);
    const baseSha = (await git(repository, ["rev-parse", "HEAD"])).stdout.trim();
    const worktree = path.join(repository, ".mission-control", "worktrees", "attempt-dependencies");
    await ensureFactoryWorktree({ checkoutRoot: repository, worktree, branch: "mc/attempt-dependencies", baseSha });

    await expect(prepareFactoryDependencies({ worktree }, async (root) => {
      await mkdir(path.join(root, "node_modules"), { recursive: true });
      await writeFile(path.join(root, "node_modules", ".prepared"), "offline\n");
    })).resolves.toEqual({ status: "PREPARED", packageManager: "pnpm" });
    expect((await git(worktree, ["status", "--porcelain=v1"])).stdout).toBe("");

    await expect(prepareFactoryDependencies({ worktree }, async (root) => {
      await writeFile(path.join(root, "package.json"), '{"private":false}\n');
    })).rejects.toThrow(/changed repository source state/);
  });

  it("never loads candidate pnpm hooks or lifecycle scripts during offline preparation", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "mc-dependency-hooks-")); cleanup.push(root);
    const store = await mkdtemp(path.join(tmpdir(), "mc-dependency-store-")); cleanup.push(store);
    vi.stubEnv("MISSION_CONTROL_FACTORY_PNPM_STORE_DIR", store);
    await git(root, ["init", "-b", "main"]); await git(root, ["config", "user.name", "Test"]); await git(root, ["config", "user.email", "fixture@example.invalid"]);
    await writeFile(path.join(root, "package.json"), JSON.stringify({ private: true, scripts: { preinstall: "node -e \"throw Error('lifecycle executed')\"" } }));
    await writeFile(path.join(root, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n\nsettings:\n  autoInstallPeers: true\n  excludeLinksFromLockfile: false\n\nimporters:\n\n  .: {}\n");
    await writeFile(path.join(root, ".pnpmfile.cjs"), "throw new Error('candidate pnpmfile executed');\n");
    await writeFile(path.join(root, ".npmrc"), "ignore-scripts=false\nignore-pnpmfile=false\nglobal-pnpmfile=.pnpmfile.cjs\n");
    await writeFile(path.join(root, ".gitignore"), "node_modules/\n");
    await git(root, ["add", "."]); await git(root, ["commit", "-m", "Synthetic preparation fixture"]);
    await expect(prepareFactoryDependencies({ worktree: root })).resolves.toMatchObject({ status: "PREPARED" });
    expect((await git(root, ["status", "--porcelain=v1"])).stdout).toBe("");
  });

  it("rejects a worktree root symlink that escapes the canonical checkout", async () => {
    const repository = await mkdtemp(path.join(tmpdir(), "mc-factory-git-symlink-"));
    const escapedRoot = await mkdtemp(path.join(tmpdir(), "mc-factory-git-escaped-"));
    cleanup.push(repository, escapedRoot);
    await git(repository, ["init", "-b", "main"]);
    await git(repository, ["config", "user.name", "Test"]);
    await git(repository, ["config", "user.email", "test@example.com"]);
    await writeFile(path.join(repository, "README.md"), "safe\n");
    await git(repository, ["add", "."]);
    await git(repository, ["commit", "-m", "Initial"]);
    const baseSha = (await git(repository, ["rev-parse", "HEAD"])).stdout.trim();
    await mkdir(path.join(repository, ".mission-control"));
    await symlink(escapedRoot, path.join(repository, ".mission-control", "worktrees"));

    await expect(ensureFactoryWorktree({
      checkoutRoot: repository,
      worktree: path.join(repository, ".mission-control", "worktrees", "attempt-escape"),
      branch: "mc/attempt-escape",
      baseSha,
    })).rejects.toThrow(/symbolic link|resolve inside/);
  });

  it("binds planning to a detached exact SHA and rejects any repository change", async () => {
    const repository = await mkdtemp(path.join(tmpdir(), "mc-planning-git-test-"));
    cleanup.push(repository);
    await git(repository, ["init", "-b", "main"]);
    await git(repository, ["config", "user.name", "Test"]);
    await git(repository, ["config", "user.email", "test@example.com"]);
    await writeFile(path.join(repository, "README.md"), "planning baseline\n");
    await git(repository, ["add", "."]);
    await git(repository, ["commit", "-m", "Planning baseline"]);
    const planningRepositorySha = (await git(repository, ["rev-parse", "HEAD"])).stdout.trim();
    const worktree = path.join(repository, ".mission-control", "worktrees", "planning-run-1");

    await expect(ensurePlanningWorktree({ checkoutRoot: repository, worktree, planningRepositorySha }))
      .resolves.toBe(worktree);
    expect((await git(worktree, ["branch", "--show-current"])).stdout.trim()).toBe("");
    await expect(assertPlanningWorktreeUnchanged(worktree, planningRepositorySha)).resolves.toBeUndefined();

    await writeFile(path.join(worktree, "planner-output.tmp"), "unauthorized write\n");
    await expect(assertPlanningWorktreeUnchanged(worktree, planningRepositorySha))
      .rejects.toThrow(/Read-only planning left repository changes behind/);
    await rm(path.join(worktree, "planner-output.tmp"));

    await expect(releasePlanningWorktree({ checkoutRoot: repository, worktree, planningRepositorySha }))
      .resolves.toBeUndefined();
  });
});

describe("Factory candidate hygiene after verification", () => {
  async function candidateRepository() {
    const repository = await mkdtemp(path.join(tmpdir(), "mc-candidate-hygiene-")); cleanup.push(repository);
    await git(repository, ["init", "-b", "main"]);
    await git(repository, ["config", "user.name", "Synthetic Test"]);
    await git(repository, ["config", "user.email", "synthetic@example.test"]);
    await writeFile(path.join(repository, ".gitignore"), "node_modules/\n");
    await writeFile(path.join(repository, "index.ts"), "export const value = 1;\n");
    await git(repository, ["add", "."]); await git(repository, ["commit", "-m", "Synthetic candidate"]);
    return { repository, head: (await git(repository, ["rev-parse", "HEAD"])).stdout.trim() };
  }

  it("reports a clean candidate as CLEAN and ignores factory-owned and ignored paths", async () => {
    const { repository, head } = await candidateRepository();
    await mkdir(path.join(repository, "node_modules"), { recursive: true });
    await writeFile(path.join(repository, "node_modules", "ignored.js"), "ignored\n");
    await mkdir(path.join(repository, ".mission-control"), { recursive: true });
    await writeFile(path.join(repository, ".mission-control", "owned.json"), "{}\n");
    await expect(inspectFactoryCandidateHygiene(repository, head)).resolves.toEqual({ status: "CLEAN" });
    await expect(assertFactoryCandidateUnchanged(repository, head)).resolves.toBeUndefined();
  });

  it("names bounded offending paths without file contents when the candidate leaves changes behind", async () => {
    const { repository, head } = await candidateRepository();
    await mkdir(path.join(repository, "dist"), { recursive: true });
    for (let index = 0; index < 24; index += 1) {
      await writeFile(path.join(repository, "dist", `chunk-${String(index).padStart(2, "0")}.js`), "SECRET-LOOKING-CONTENT\n");
    }
    await writeFile(path.join(repository, "index.ts"), "export const value = 2;\n");
    const hygiene = await inspectFactoryCandidateHygiene(repository, head);
    expect(hygiene).toMatchObject({ status: "DIRTY", totalEntries: 25, truncated: true });
    if (hygiene.status !== "DIRTY") throw new Error("expected dirty hygiene");
    expect(hygiene.entries).toHaveLength(20);
    expect(hygiene.entries).toContain(" M index.ts");
    expect(hygiene.entries).toContain("?? dist/chunk-00.js");
    expect(JSON.stringify(hygiene)).not.toContain("SECRET-LOOKING-CONTENT");

    const failure = await assertFactoryCandidateUnchanged(repository, head).catch((error: Error) => error);
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toMatch(/^Verification left repository changes behind \(25 paths:  M index\.ts, \?\? dist\/chunk-00\.js, /);
    expect((failure as Error).message).toContain("?? dist/chunk-00.js");
    expect((failure as Error).message).toContain("and 5 more");
    expect((failure as Error).message).not.toContain("SECRET-LOOKING-CONTENT");
    expect((failure as Error).message.length).toBeLessThanOrEqual(2_000);
  });

  it("keeps a changed candidate HEAD a hard integrity failure even when the tree is also dirty", async () => {
    const { repository, head } = await candidateRepository();
    await writeFile(path.join(repository, "index.ts"), "export const value = 3;\n");
    await git(repository, ["commit", "-am", "Verifier-authored commit"]);
    await writeFile(path.join(repository, "leftover.tmp"), "x\n");
    await expect(inspectFactoryCandidateHygiene(repository, head)).rejects.toThrow(/Verification changed the candidate commit/);
    await expect(assertFactoryCandidateUnchanged(repository, head)).rejects.toThrow(/Verification changed the candidate commit/);
  });

  it("bounds and sanitizes hostile path names", async () => {
    const { repository, head } = await candidateRepository();
    const deep = path.join(repository, "a".repeat(200), "b".repeat(200));
    await mkdir(deep, { recursive: true });
    await writeFile(path.join(deep, "escape\u001b[31m.txt"), "x\n");
    const hygiene = await inspectFactoryCandidateHygiene(repository, head);
    if (hygiene.status !== "DIRTY") throw new Error("expected dirty hygiene");
    expect(hygiene.entries[0].length).toBeLessThanOrEqual(200);
    expect(hygiene.entries[0]).not.toMatch(/[\u0000-\u001f\u007f]/);
  });
});

async function git(cwd: string, args: string[]) {
  return await execFileAsync("git", args, { cwd });
}
