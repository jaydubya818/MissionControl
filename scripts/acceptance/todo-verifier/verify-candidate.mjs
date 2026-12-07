#!/usr/bin/env node
/**
 * Runs the frozen to-do acceptance verifier against the candidate checked out in the
 * current working directory, as a single exit-coded command a Verification Attempt can
 * execute through its normal command check.
 *
 *   cd <candidate worktree> && node <MissionControl>/scripts/acceptance/todo-verifier/verify-candidate.mjs
 *
 * Builds the candidate (npm run build), digests dist/, serves it on loopback, runs verify.mjs
 * and then check-evidence.mjs bound to the same commit, repository and artifact digest.
 * Exit 0 only when the frozen contract verdict is PASS and the evidence is CURRENT.
 * Evidence is written outside the candidate tree so the candidate stays clean.
 */
import { execFile, spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { contentTypeFor, parseRepository, resolveStaticPath } from "./lib/candidate-run.mjs";

const execFileAsync = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const candidate = process.cwd();
const dist = path.join(candidate, "dist");

async function run(command, args, options = {}) {
  return await new Promise((resolve) => {
    const child = spawn(command, args, { cwd: candidate, stdio: ["ignore", "pipe", "pipe"], ...options });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; process.stderr.write(chunk); });
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

const git = async (...args) => (await execFileAsync("git", args, { cwd: candidate })).stdout.trim();
const scratch = await mkdtemp(path.join(tmpdir(), "todo-candidate-acceptance-"));
let server;
try {
  const commit = await git("rev-parse", "HEAD");
  const repo = parseRepository(await git("remote", "get-url", "origin"));
  const build = await run("npm", ["run", "build"]);
  if (build.code !== 0) throw new Error(`Candidate build failed (exit ${build.code}).`);

  const digestRun = await run("node", [path.join(here, "artifact-digest.mjs"), "--dir", dist]);
  if (digestRun.code !== 0) throw new Error("Candidate artifact digest failed.");
  const { artifactDigest } = JSON.parse(digestRun.stdout);

  server = createServer(async (request, response) => {
    const file = resolveStaticPath(dist, request.url ?? "/");
    try {
      if (!file) throw new Error("outside root");
      const body = await readFile(file);
      response.writeHead(200, { "content-type": contentTypeFor(file), "cache-control": "no-store" });
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const evidence = path.join(scratch, "evidence.json");

  const verify = await run("node", [path.join(here, "verify.mjs"), "--url", url, "--repo", repo, "--commit", commit,
    "--artifact-digest", artifactDigest, "--out", evidence]);
  const check = await run("node", [path.join(here, "check-evidence.mjs"), "--evidence", evidence, "--repo", repo,
    "--commit", commit, "--artifact-digest", artifactDigest, "--url", url]);
  const verdict = { commit, repo, artifactDigest, verifyExit: verify.code, checkEvidenceExit: check.code,
    verifier: safeJson(verify.stdout), evidenceGate: safeJson(check.stdout) };
  process.stdout.write(`${JSON.stringify(verdict, null, 2)}\n`);
  process.exitCode = verify.code === 0 && check.code === 0 ? 0 : 1;
} catch (error) {
  process.stderr.write(`candidate acceptance fault: ${error.message}\n`);
  process.exitCode = 70;
} finally {
  await new Promise((resolve) => (server ? server.close(resolve) : resolve()));
  await rm(scratch, { recursive: true, force: true });
}

function safeJson(text) {
  try { return JSON.parse(text); } catch { return { unparsed: text.slice(-2000) }; }
}
