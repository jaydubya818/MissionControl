import { fixtureProcessFailure, openFixtureBackendLog, runFixtureCommand } from './fixture-process-diagnostics.mjs';
import { captureCompletedResultFunctionTiming, createOwnerResultFunctionTimingCapture, readFixtureFunctionLogPage } from './fixture-function-timing.mjs';
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile, copyFile, symlink, cp, rm, appendFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, dirname, join } from "node:path";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { ConvexHttpClient, ConvexClient } from "convex/browser";

export async function startFixtureDatabase(repo, { canonicalAccounting = false, nativeExecution = false, installedPermits = false } = {}) {
  const binary = process.env.MC_COMPATIBILITY_CONVEX_BINARY;
  if (!binary) throw Error("MC_COMPATIBILITY_CONVEX_BINARY must identify a local Convex backend binary");
  const port = Number(process.env.MC_COMPATIBILITY_PORT ?? 3390);
  if (!Number.isSafeInteger(port) || port < 1024 || port > 65533) throw Error("Invalid local fixture port");
  const root = await mkdtemp(join(tmpdir(), "mc-enterprise-1b-"));
  const audit = status => process.env.MC_GOLDEN_DATABASE_AUDIT ? appendFile(process.env.MC_GOLDEN_DATABASE_AUDIT, JSON.stringify({ root, status }) + "\n") : Promise.resolve();
  await audit("CREATED");
  const name = "enterprise-compatibility-fixture", secret = randomBytes(32).toString("hex");
  let key;
  const url = `http://127.0.0.1:${port}`;
  let backend;
  let backendLog;
  let destruction;
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, CI: "1", CONVEX_TELEMETRY_DISABLED: "1",
    CONVEX_SELF_HOSTED_URL: url };
  async function start() {
    backendLog = await openFixtureBackendLog(root);
    const startedAt = performance.now();
    try {
      backend = spawn(binary, ["--interface", "127.0.0.1", "--port", String(port), "--site-proxy-port", String(port + 1),
      "--instance-name", name, "--instance-secret", secret, "--disable-beacon", "--local-storage", join(root, "storage"), join(root, "db.sqlite3")],
      { env, stdio: ["ignore", "ignore", backendLog.fd] });
      await once(backend, "spawn");
    } catch (error) { throw fixtureProcessFailure("BACKEND_START", error, performance.now() - startedAt); }
    finally { await backendLog.close(); }
    for (let i = 0; i < 100; i++) {
      if (backend.exitCode !== null || backend.signalCode !== null) throw Error(`${fixtureProcessFailure("BACKEND_START", { status: backend.exitCode, signal: backend.signalCode }, performance.now() - startedAt).message}; backend: ${JSON.stringify(await backendLog.diagnostic())}`);
      try { if ((await fetch(`${url}/version`)).ok) return; } catch {}
      await new Promise(r => setTimeout(r, 100));
    }
    throw Error(`Disposable backend startup timeout: ${JSON.stringify(await backendLog.diagnostic())}`);
  }
  async function stop() {
    try { if (backend?.pid && backend.exitCode === null && backend.signalCode === null) { const exited = once(backend, "exit"); backend.kill("SIGTERM"); await exited; } }
    finally { await backendLog?.close(); backendLog = undefined; }
  }
  function destroy() {
    return destruction ??= (async () => {
      try { await stop(); } finally { await rm(root, { recursive: true, force: true }); }
      await audit("DESTROYED");
    })();
  }
  const copied = new Set();
  async function copyClosure(relative) {
    if (copied.has(relative)) return; copied.add(relative);
    const source = join(repo, relative), target = join(root, relative);
    await mkdir(dirname(target), { recursive: true }); await copyFile(source, target);
    const text = await readFile(source, "utf8");
    for (const match of text.matchAll(/(?:from|import)\s*["'](\.[^"']+)["']/g)) {
      let file = resolve(dirname(source), match[1]);
      let chosen;
      for (const candidate of [file, `${file}.ts`, `${file}.js`, file.replace(/\.js$/, ".ts"), `${file}.d.ts`]) {
        try { await readFile(candidate); chosen = candidate; break; } catch {}
      }
      if (chosen) await copyClosure(chosen.slice(repo.length + 1));
    }
  }
  try {
    key = runFixtureCommand("KEYGEN", binary, ["keygen", "admin-key", "--instance-name", name, "--instance-secret", secret], { encoding: "utf8" }).trim();
    env.CONVEX_SELF_HOSTED_ADMIN_KEY = key;
    await mkdir(join(root, "convex"));
    await symlink(join(repo, "node_modules"), join(root, "node_modules"));
    await writeFile(join(root, "package.json"), '{"type":"module","dependencies":{"convex":"1.42.3"}}');
    await writeFile(join(root, "convex.json"), '{}');
    await copyClosure("convex/schema.ts");
    await copyClosure("convex/factory/enterpriseCompatibility.ts");
    await copyFile(join(repo, "scripts/enterprise-compatibility/seed.js"), join(root, "convex/fixtureSeed.js"));
    if (nativeExecution || installedPermits) {
      // Include canonical dynamic internal references used by real workers and
      // scheduled verification. No recurring jobs, HTTP ingress or external auth.
      await cp(join(repo, "convex"), join(root, "convex"), { recursive: true, filter: source =>
        !source.includes("/__tests__") && !/\/(crons|http|auth.config)\.[jt]s$/.test(source) });
      await copyClosure("convex/lib/serviceCommandAuth.ts");
      await copyClosure("convex/sofieEnterprise.ts");
      await copyClosure("convex/lib/factoryMemory.ts");
      await copyFile(join(repo, "scripts/qualification/native-fixture.js"), join(root, "convex/nativeFixture.js"));
      await copyFile(join(repo, "scripts/enterprise-golden-journey/isolation-fixture.js"), join(root, "convex/isolationFixture.js"));
    }
    if (nativeExecution || installedPermits) {
      // Both modes copy these handlers. Retain their shared-source closure and
      // package context even when installed permit fixtures stay disabled.
      await copyClosure("convex/sofieExecutionPermits.ts");
      await copyClosure("convex/sofieFactoryResults.ts");
      await copyClosure("convex/sofiePermitControlDelivery.ts");
      await copyFile(join(repo,"packages/shared/package.json"),join(root,"packages/shared/package.json"));
      await symlink(join(repo,"packages/shared/node_modules"),join(root,"packages/shared/node_modules"));
      await copyClosure("convex/sofieExecutionPermitState.ts");
    }
    if (installedPermits) {
      await copyFile(join(repo,"scripts/qualification/installed-permit-fixture.js"),join(root,"convex/installedPermitFixture.js"));
    }
    if (canonicalAccounting) {
      await copyClosure("convex/lib/offlineAttemptBudget.ts");
      await copyClosure("convex/lib/companyAccess.ts");
      await copyFile(join(repo, "scripts/enterprise-compatibility/accounting-fixture.js"), join(root, "convex/accountingFixture.js"));
    }
    await start();
    const cli = join(repo, "node_modules/convex/bin/main.js");
    try {
      runFixtureCommand("PREPARE_FUNCTIONS", process.execPath, [cli, "dev", "--once", "--typecheck", "disable", "--url", url, "--admin-key", key],
        { cwd: root, env, encoding: "utf8", timeout: 60000, stdio: "pipe" });
      runFixtureCommand("ENABLE_FIXTURES", process.execPath, [cli, "env", "set", "MC_ENTERPRISE_COMPATIBILITY_FIXTURES", "1", "--url", url, "--admin-key", key],
        { cwd: root, env, encoding: "utf8", timeout: 20000, stdio: "pipe" });
      if (canonicalAccounting) runFixtureCommand("ENABLE_ACCOUNTING", process.execPath, [cli, "env", "set", "MC_ENTERPRISE_CANONICAL_ACCOUNTING", "1", "--url", url, "--admin-key", key],
        { cwd: root, env, encoding: "utf8", timeout: 20000, stdio: "pipe" });
      if (nativeExecution) runFixtureCommand("ENABLE_NATIVE", process.execPath, [cli, "env", "set", "MC_NATIVE_SUCCESSOR_QUALIFICATION", "1", "--url", url, "--admin-key", key],
        { cwd: root, env, encoding: "utf8", timeout: 20000, stdio: "pipe" });
    } catch (error) { throw Error(`${error.message}; backend: ${JSON.stringify(await backendLog.diagnostic())}`); }
    function client(subject) {
      const c = new ConvexHttpClient(url);
      c.setAdminAuth(key, { subject, issuer: "https://fixture.example.test", email: `${subject}@example.test`, ...(installedPermits ? {aud:"convex",azp:"https://mc.example.test"} : {}) });
      return c;
    }
    const ownerSubject = nativeExecution ? "user_SyntheticHandoffQualification" : "fixture-owner";
    const owner = client(ownerSubject), other = client("fixture-other");
    const maintenance = new ConvexHttpClient(url); maintenance.setAdminAuth(key);
    const seed = await owner.mutation(nativeExecution ? "nativeFixture:seed" : "fixtureSeed:seed", {});
    return { root, seed, ownerSubject, maintenance, owner, other, peer: client("fixture-peer"), anonymous: new ConvexHttpClient(url), stop,
      ...(nativeExecution || installedPermits ? { client, runLegacyWorkflowSeeder() {
        return runFixtureCommand("SEED_LEGACY_WORKFLOWS", process.execPath, ["--import", "tsx", join(repo, "scripts/seed-workflows.ts")],
          { cwd: repo, env, encoding: "utf8", timeout: 60000, stdio: "pipe" });
      }, captureCompletedResultTiming(operation, retain) {
        return captureCompletedResultFunctionTiming(cursor => readFixtureFunctionLogPage(url, key, cursor), operation, retain);
      }, createOwnerResultTimingCapture(retain) {
        return createOwnerResultFunctionTimingCapture(cursor => readFixtureFunctionLogPage(url, key, cursor), retain);
      }, localBrowserCredentials() {
        // Only this disposable loopback fixture exposes synthetic browser auth.
        return {url,key,subject:ownerSubject,projectId:seed.projectId};
      }, subscription(subject) {
        const c = new ConvexClient(url);
        c.setAdminAuth(key, { subject, issuer: "https://fixture.example.test", email: `${subject}@example.test` });
        return c;
      }, setEnvironment(name, value) {
        const installedFields=installedPermits?["MC_SOFIE_FACTORY_RESULT_PINS","MC_SOFIE_INSTALLED_ORIGINS","MC_SOFIE_CONNECTION_SECRETS","MC_SOFIE_PERMIT_SIGNING_KEYS","MC_CAPABILITY_ENVIRONMENT","MC_CAPABILITY_INSTALLATION_ID","MC_CAPABILITY_BINDINGS_JSON","MC_CAPABILITY_RECEIVER_RECOVERY_STATE","MC_CAPABILITY_RECEIVER_EPOCH"]:[];
        if (![...installedFields,"MC_LOCAL_DELEGATION_QUALIFICATION", "MC_LOCAL_REPOSITORY_ADMISSION", "MC_OFFLINE_QUALIFICATION_ENVIRONMENT_ID", "MISSION_CONTROL_SERVICE_ID", "MISSION_CONTROL_SERVICE_COMMAND_SECRET", "MC_SOFIE_READINESS_ENVIRONMENT_ID", "MC_SOFIE_APPLICATION_SECRET", "MC_SOFIE_APPLICATION_KEY_ID", "MC_SOFIE_APPLICATION_OWNER_ID", "MC_CAPABILITY_CONTROL_ENABLED", "MC_CAPABILITY_ENVIRONMENT", "MC_CAPABILITY_INSTALLATION_ID"].includes(name)) throw Error("Unapproved native fixture environment field");
        runFixtureCommand("SET_ENVIRONMENT", process.execPath, [cli, "env", "set", name, value, "--url", url, "--admin-key", key],
          { cwd: root, env, encoding: "utf8", timeout: 20000, stdio: "pipe" });
      } } : {}),
      destroy,
      restart: async () => {
        if (destruction) throw Error("Disposable fixture has already been destroyed.");
        await stop(); await start();
      }, copied: [...copied] };
  } catch (error) { await destroy(); throw error; }
}
