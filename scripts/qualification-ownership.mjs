#!/usr/bin/env node
/**
 * Deployment ownership for the shared qualification deployment (adept-goldfish-756).
 * One owner at a time, tracked in $MC_QUALIFICATION_HOME/deploy-owner.json (default
 * ~/.mission-control/qualification-20261128). Existing infrastructure only: a JSON file, an
 * append-only history log, and the directory lock already used by qualification-convex-deploy.sh.
 *
 *   MC_DEPLOY_SESSION=<id> node scripts/qualification-ownership.mjs <command>
 *
 *   status                          print owner, last activity, staleness, lock state
 *   claim                           become owner (only if you already are; otherwise see --takeover)
 *   claim --takeover --reason "..." take over from an owner that has been inactive > STALE minutes
 *   heartbeat                       record activity (the deploy script does this automatically)
 *   handoff --to <id> --note "..."  hand ownership to another session (owner only); the note is the continuation
 *   assert-owner                    exit 0 only if MC_DEPLOY_SESSION is the owner (used by the deploy script)
 *
 * STALE minutes: MC_OWNER_STALE_MINUTES (default 30). A takeover is refused while the owner is active,
 * while the deploy lock is held, or without a reason. Every change is appended to ownership-history.log.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

const ROOT = process.env.MC_QUALIFICATION_HOME ?? path.join(homedir(), ".mission-control", "qualification-20261128");
const OWNER_FILE = path.join(ROOT, "deploy-owner.json");
const HISTORY = path.join(ROOT, "ownership-history.log");
const LOCK = path.join(ROOT, "convex-deploy.lock");
const DEPLOY_LOG = path.join(ROOT, "deploy-history.log");
const STALE_MS = Number(process.env.MC_OWNER_STALE_MINUTES ?? 30) * 60_000;
const IMPLICIT_OWNER = "qualification-session";

const [command, ...rest] = process.argv.slice(2);
const flags = {};
for (let i = 0; i < rest.length; i += 1) {
  if (rest[i].startsWith("--")) {
    const key = rest[i].slice(2);
    flags[key] = rest[i + 1] && !rest[i + 1].startsWith("--") ? rest[++i] : true;
  }
}
const me = process.env.MC_DEPLOY_SESSION;
const now = Date.now();
const iso = (ms) => new Date(ms).toISOString();

function fail(message, code = 2) {
  console.error(message);
  process.exit(code);
}

/** The recorded owner, or the implicit pre-file owner whose activity is the last deploy. */
function currentOwner() {
  if (existsSync(OWNER_FILE)) return JSON.parse(readFileSync(OWNER_FILE, "utf8"));
  const lastActivityAt = existsSync(DEPLOY_LOG) ? statSync(DEPLOY_LOG).mtimeMs : 0;
  return { owner: IMPLICIT_OWNER, implicit: true, claimedAt: iso(lastActivityAt), lastActivityAt: iso(lastActivityAt), note: "implicit owner per docs/operations/qualification-deployment-ownership.md rule 1" };
}

function write(next, event) {
  mkdirSync(ROOT, { recursive: true });
  writeFileSync(OWNER_FILE, `${JSON.stringify(next, null, 2)}\n`);
  appendFileSync(HISTORY, `${JSON.stringify({ at: iso(now), event, ...next })}\n`);
}

function describe(owner) {
  const idleMs = now - Date.parse(owner.lastActivityAt);
  return { ...owner, idleMinutes: Math.round(idleMs / 60_000), stale: idleMs > STALE_MS, staleAfterMinutes: STALE_MS / 60_000, deployLockHeld: existsSync(LOCK) };
}

function requireSession() {
  if (!me) fail("MC_DEPLOY_SESSION is required (a stable id for this session, e.g. claude-missioncontrol-execution).");
}

const owner = currentOwner();
switch (command) {
  case "status": {
    console.log(JSON.stringify(describe(owner), null, 2));
    break;
  }
  case "claim": {
    requireSession();
    if (owner.owner === me) {
      const { implicit, ...recorded } = owner;
      write({ ...recorded, lastActivityAt: iso(now) }, "reclaim");
      console.log(`${me} already owns the deployment; activity recorded.`);
      break;
    }
    const state = describe(owner);
    if (!flags.takeover) fail(`refused: owned by ${owner.owner} (idle ${state.idleMinutes} min). Use --takeover --reason "..." only if it is inactive.`, 3);
    if (typeof flags.reason !== "string" || flags.reason.length < 10) fail("refused: --takeover needs --reason (>= 10 chars) recording why the owner is inactive.", 2);
    if (!state.stale) fail(`refused: ${owner.owner} was active ${state.idleMinutes} min ago (stale after ${state.staleAfterMinutes}).`, 3);
    if (state.deployLockHeld) fail(`refused: a deploy holds ${LOCK}.`, 3);
    write({ owner: me, claimedAt: iso(now), lastActivityAt: iso(now), previousOwner: { owner: owner.owner, lastActivityAt: owner.lastActivityAt }, takeoverReason: flags.reason }, "takeover");
    console.log(`${me} now owns the deployment (previous: ${owner.owner}, idle ${state.idleMinutes} min).`);
    break;
  }
  case "heartbeat": {
    requireSession();
    if (owner.owner !== me) fail(`refused: ${owner.owner} owns the deployment, not ${me}.`, 3);
    const { implicit, ...recorded } = owner;
    write({ ...recorded, lastActivityAt: iso(now) }, "heartbeat");
    break;
  }
  case "handoff": {
    requireSession();
    if (owner.owner !== me) fail(`refused: only the owner (${owner.owner}) can hand off.`, 3);
    if (typeof flags.to !== "string") fail("refused: --to <session id> is required.", 2);
    if (existsSync(LOCK)) fail(`refused: a deploy holds ${LOCK}.`, 3);
    write({ owner: flags.to, claimedAt: iso(now), lastActivityAt: iso(now), previousOwner: { owner: me, lastActivityAt: owner.lastActivityAt }, handoffNote: typeof flags.note === "string" ? flags.note : "" }, "handoff");
    console.log(`Ownership handed to ${flags.to}.`);
    break;
  }
  case "assert-owner": {
    // Until an explicit claim exists, the legacy owner (any caller without a session id) keeps deploying unchanged.
    if (owner.implicit && !me) break;
    requireSession();
    if (owner.owner !== me) fail(`refused: ${owner.owner} owns the qualification deployment, not ${me}. Claim it with scripts/qualification-ownership.mjs.`, 3);
    break;
  }
  default:
    fail("usage: qualification-ownership.mjs status|claim|heartbeat|handoff|assert-owner");
}
