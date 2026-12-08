import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SCRIPT = new URL("./qualification-ownership.mjs", import.meta.url).pathname;

function home({ lastDeployAgoMinutes = 120 } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), "mc-owner-"));
  const log = path.join(root, "deploy-history.log");
  writeFileSync(log, "2026-12-07T18:22:43Z integration/qualification-20261207 b4ccca7\n");
  const when = new Date(Date.now() - lastDeployAgoMinutes * 60_000);
  utimesSync(log, when, when);
  return root;
}

function run(root, session, ...args) {
  const env = { ...process.env, MC_QUALIFICATION_HOME: root };
  if (session) env.MC_DEPLOY_SESSION = session; else delete env.MC_DEPLOY_SESSION;
  const result = spawnSync("node", [SCRIPT, ...args], { env, encoding: "utf8" });
  return { code: result.status, out: result.stdout, err: result.stderr };
}

describe("qualification deployment ownership", () => {
  it("treats the pre-existing owner as implicit and refuses a plain claim", () => {
    const root = home();
    expect(JSON.parse(run(root, "me", "status").out)).toMatchObject({ owner: "qualification-session", stale: true });
    expect(run(root, "me", "claim").code).toBe(3);
    expect(run(root, "me", "assert-owner").code).toBe(3);
    expect(run(root, undefined, "assert-owner").code).toBe(0);
    expect(run(root, "qualification-session", "assert-owner").code).toBe(0);
  });

  it("takes over only from a stale owner, with a reason, and records it", () => {
    const root = home();
    expect(run(root, "me", "claim", "--takeover").code).toBe(2);
    expect(run(root, "me", "claim", "--takeover", "--reason", "short").code).toBe(2);
    expect(run(root, "me", "claim", "--takeover", "--reason", "owner idle 120 minutes, no deploy lock").code).toBe(0);
    expect(run(root, "me", "assert-owner").code).toBe(0);
    expect(run(root, "qualification-session", "assert-owner").code).toBe(3);
    const history = readFileSync(path.join(root, "ownership-history.log"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
    expect(history.at(-1)).toMatchObject({ event: "takeover", owner: "me", previousOwner: { owner: "qualification-session" } });
  });

  it("refuses a takeover while the owner is active or a deploy lock is held", () => {
    const active = home({ lastDeployAgoMinutes: 2 });
    expect(run(active, "me", "claim", "--takeover", "--reason", "trying to take an active owner").code).toBe(3);
    const locked = home();
    mkdirSync(path.join(locked, "convex-deploy.lock"));
    expect(run(locked, "me", "claim", "--takeover", "--reason", "owner idle 120 minutes").code).toBe(3);
  });

  it("lets only the owner heartbeat and hand off, and the receiver continues", () => {
    const root = home();
    run(root, "me", "claim", "--takeover", "--reason", "owner idle 120 minutes, no deploy lock");
    expect(run(root, "other", "heartbeat").code).toBe(3);
    expect(run(root, "other", "handoff", "--to", "other").code).toBe(3);
    expect(run(root, "me", "heartbeat").code).toBe(0);
    expect(run(root, "me", "handoff", "--to", "next", "--note", "deploy dafba7a then run WO-002").code).toBe(0);
    expect(run(root, "next", "assert-owner").code).toBe(0);
    expect(run(root, "me", "assert-owner").code).toBe(3);
    expect(JSON.parse(run(root, "next", "status").out)).toMatchObject({ owner: "next", handoffNote: "deploy dafba7a then run WO-002", stale: false });
  });

  it("requires a session id", () => {
    expect(run(home(), undefined, "claim").code).toBe(2);
  });
});
