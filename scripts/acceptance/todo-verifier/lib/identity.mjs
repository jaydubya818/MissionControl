import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalDigest, sha256Hex } from "./contract.mjs";

export const VERIFIER_NAME = "mc-todo-acceptance-verifier";
export const VERIFIER_VERSION = "1.0.0";
export const VERIFIER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const REPOSITORY_ROOT = path.resolve(VERIFIER_ROOT, "../../..");
export const DEFAULT_CONTRACT = path.join(REPOSITORY_ROOT, "contracts/todo-acceptance/v1/acceptance-contract.json");
export const DEFAULT_LOCK = path.join(REPOSITORY_ROOT, "contracts/todo-acceptance/v1/contract-lock.json");

function sourceFiles(directory, relative = "") {
  const files = [];
  for (const name of readdirSync(directory).sort()) {
    if (name === "__tests__" || name === "node_modules" || name.startsWith(".")) continue;
    const absolute = path.join(directory, name);
    const child = relative ? `${relative}/${name}` : name;
    if (statSync(absolute).isDirectory()) files.push(...sourceFiles(absolute, child));
    else files.push(child);
  }
  return files;
}

/** Digest over every verifier source file (tests and fixtures excluded), path-qualified. */
export function verifierIdentity(root = VERIFIER_ROOT) {
  const files = sourceFiles(root).map((file) => ({ path: file, sha256: `sha256:${sha256Hex(readFileSync(path.join(root, file)))}` }));
  return { name: VERIFIER_NAME, version: VERIFIER_VERSION, digest: canonicalDigest("mc.todo-acceptance-verifier/v1", files), files };
}

export function sourceRevision() {
  const git = (...args) => execFileSync("git", args, { cwd: REPOSITORY_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  try {
    const commit = git("rev-parse", "HEAD");
    const dirty = git("status", "--porcelain", "--", "scripts/acceptance/todo-verifier", "contracts/todo-acceptance").length > 0;
    return { repository: "jaydubya818/MissionControl", commit, verifierPathsDirty: dirty };
  } catch {
    return { repository: "jaydubya818/MissionControl", commit: null, verifierPathsDirty: null };
  }
}

export function toolVersions() {
  const require = createRequire(import.meta.url);
  // Resolve the package entry, then walk up to its own package.json (works with "exports" maps).
  const versionOf = (specifier, from) => {
    try {
      const resolver = from ? createRequire(require.resolve(from)) : require;
      let directory = path.dirname(resolver.resolve(specifier));
      while (directory !== path.dirname(directory)) {
        const manifest = path.join(directory, "package.json");
        try {
          const parsed = JSON.parse(readFileSync(manifest, "utf8"));
          if (parsed.name === specifier) return parsed.version;
        } catch { /* keep walking */ }
        directory = path.dirname(directory);
      }
      return null;
    } catch {
      return null;
    }
  };
  return {
    node: process.version,
    platform: `${process.platform}-${process.arch}`,
    playwright: versionOf("playwright-core", "@playwright/test") ?? versionOf("@playwright/test"),
    axeCorePlaywright: versionOf("@axe-core/playwright"),
    axeCore: versionOf("axe-core", "@axe-core/playwright"),
  };
}
