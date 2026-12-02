#!/usr/bin/env node
/**
 * Reproducible digest of a built candidate artifact directory (e.g. the to-do app's dist/),
 * for the --artifact-digest binding. Independent of tar/zip metadata and file timestamps.
 *
 *   node scripts/acceptance/todo-verifier/artifact-digest.mjs --dir <built output directory>
 *
 * artifactDigest = canonicalDigest("mc.todo-candidate-artifact/v1", [{ path, sha256 }...]) over
 * every regular file, paths POSIX-relative and sorted. `rootDocumentSha256` (index.html) can be
 * compared with the verifier's TODO-TRACE-01 observation to show the served page came from it.
 */
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { canonicalDigest, sha256Hex } from "./lib/contract.mjs";

const { values } = parseArgs({ options: { dir: { type: "string" } } });
if (!values.dir) {
  process.stderr.write("--dir is required\n");
  process.exit(2);
}
const root = path.resolve(values.dir);
const files = [];
const walk = (directory) => {
  for (const name of readdirSync(directory)) {
    const absolute = path.join(directory, name);
    const stat = lstatSync(absolute);
    if (stat.isSymbolicLink()) throw new Error(`symbolic links are not allowed in a candidate artifact: ${absolute}`);
    if (stat.isDirectory()) walk(absolute);
    else if (stat.isFile()) files.push({ path: path.relative(root, absolute).split(path.sep).join("/"), sha256: `sha256:${sha256Hex(readFileSync(absolute))}` });
  }
};
walk(root);
files.sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
const index = files.find((file) => file.path === "index.html");
process.stdout.write(`${JSON.stringify({
  artifactDigest: canonicalDigest("mc.todo-candidate-artifact/v1", files),
  fileCount: files.length,
  rootDocumentSha256: index?.sha256 ?? null,
}, null, 2)}\n`);
