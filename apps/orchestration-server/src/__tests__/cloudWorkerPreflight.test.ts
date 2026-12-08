import { describe, expect, it } from "vitest";
import { cloudWorkerPreflight } from "../cloudWorkerPreflight.js";

const secret = "s".repeat(40);
const base = {
  CONVEX_URL: "https://example-deployment.convex.cloud",
  MISSION_CONTROL_SERVICE_ID: "cloud-worker-1",
  MISSION_CONTROL_SERVICE_COMMAND_SECRET: secret,
  ORCHESTRATION_API_TOKEN: secret + "t",
  CODEX_WORKER_HOST_ID: "cloud-worker-aws-1",
  MISSION_CONTROL_ACCOUNTING_JOURNAL_DIR: "/var/lib/mc-worker/journal",
};
const linux = { platform: "linux", arch: "x64" };

describe("cloudWorkerPreflight", () => {
  it("accepts a complete outbound-only worker configuration", () => {
    const r = cloudWorkerPreflight(base, linux);
    expect(r).toMatchObject({ ok: true, errors: [], identity: { workerId: "cloud-worker-aws-1" } });
  });

  it("reports every missing required variable by name only", () => {
    const r = cloudWorkerPreflight({}, linux);
    expect(r.ok).toBe(false);
    expect(r.errors).toEqual(expect.arrayContaining([
      "MISSING:CONVEX_URL", "MISSING:MISSION_CONTROL_SERVICE_COMMAND_SECRET", "MISSING:ORCHESTRATION_API_TOKEN",
      "MISSING:CODEX_WORKER_HOST_ID", "MISSING:MISSION_CONTROL_ACCOUNTING_JOURNAL_DIR"]));
  });

  it("never echoes secret values in any output field", () => {
    const r = cloudWorkerPreflight({ ...base, ORCHESTRATION_API_TOKEN: "short-secret-value" }, linux); // secret-scan: allow-fixture
    expect(r.errors).toContain("TOO_SHORT:ORCHESTRATION_API_TOKEN");
    expect(JSON.stringify(r)).not.toContain("short-secret-value");
    expect(JSON.stringify(cloudWorkerPreflight(base, linux))).not.toContain(secret);
  });

  it("rejects placeholders, plaintext http to a remote control plane and URL credentials", () => {
    expect(cloudWorkerPreflight({ ...base, MISSION_CONTROL_SERVICE_ID: "changeme" }, linux).errors).toContain("PLACEHOLDER:MISSION_CONTROL_SERVICE_ID");
    expect(cloudWorkerPreflight({ ...base, CONVEX_URL: "http://example.convex.cloud" }, linux).errors).toContain("INSECURE_TRANSPORT:CONVEX_URL");
    expect(cloudWorkerPreflight({ ...base, CONVEX_URL: "https://u:p@example.convex.cloud" }, linux).errors).toContain("CREDENTIALS_IN_URL:CONVEX_URL");
    expect(cloudWorkerPreflight({ ...base, CONVEX_URL: "http://127.0.0.1:3210" }, linux).ok).toBe(true);
  });

  it("requires a stable worker identity that survives container restarts", () => {
    expect(cloudWorkerPreflight({ ...base, CODEX_WORKER_HOST_ID: "3f2a9c1b7d4e" }, linux).errors).toContain("EPHEMERAL_IDENTITY:CODEX_WORKER_HOST_ID");
    expect(cloudWorkerPreflight({ ...base, CODEX_WORKER_HOST_ID: "orchestration:3f2a9c1b7d4e" }, linux).errors).toContain("EPHEMERAL_IDENTITY:CODEX_WORKER_HOST_ID");
  });

  it("requires the accounting journal on an absolute, non-tmp (persistent) path", () => {
    expect(cloudWorkerPreflight({ ...base, MISSION_CONTROL_ACCOUNTING_JOURNAL_DIR: "journal" }, linux).errors).toContain("RELATIVE_PATH:MISSION_CONTROL_ACCOUNTING_JOURNAL_DIR");
    expect(cloudWorkerPreflight({ ...base, MISSION_CONTROL_ACCOUNTING_JOURNAL_DIR: "/tmp/j" }, linux).errors).toContain("NON_PERSISTENT_PATH:MISSION_CONTROL_ACCOUNTING_JOURNAL_DIR");
  });

  it("refuses non-loopback binds: the worker is outbound-only", () => {
    expect(cloudWorkerPreflight({ ...base, ORCHESTRATION_HOST: "0.0.0.0" }, linux).errors).toContain("NON_LOOPBACK_BIND:ORCHESTRATION_HOST");
    expect(cloudWorkerPreflight({ ...base, ORCHESTRATION_HOST: "127.0.0.1" }, linux).ok).toBe(true);
  });

  it("fails closed when the Codex executor is enabled on a platform with no pinned digest", () => {
    const codex = { ...base, CODEX_FACTORY_WORKER_ENABLED: "true", CODEX_WORKER_PROJECT_ID: "p", CODEX_WORKER_REPOSITORY_ID: "r", CODEX_WORKER_CHECKOUT_ROOT: "/work" };
    expect(cloudWorkerPreflight(codex, linux).errors).toContain("CODEX_RUNTIME_NOT_QUALIFIED_FOR_PLATFORM:linux-x64");
    expect(cloudWorkerPreflight(codex, { platform: "linux", arch: "arm64" }).errors).toContain("CODEX_RUNTIME_NOT_QUALIFIED_FOR_PLATFORM:linux-arm64");
    expect(cloudWorkerPreflight(codex, { platform: "darwin", arch: "arm64" }).ok).toBe(true);
    expect(cloudWorkerPreflight({ ...base, CODEX_FACTORY_WORKER_ENABLED: "true" }, { platform: "darwin", arch: "arm64" }).errors)
      .toEqual(expect.arrayContaining(["MISSING:CODEX_WORKER_PROJECT_ID", "MISSING:CODEX_WORKER_REPOSITORY_ID", "MISSING:CODEX_WORKER_CHECKOUT_ROOT"]));
  });

  it("flags paid capabilities as an explicit operator decision", () => {
    expect(cloudWorkerPreflight({ ...base, CODEX_WORKER_REMOTE_SANDBOX_ENABLED: "1" }, linux).warnings).toContain("PAID_CAPABILITY_ENABLED:CODEX_WORKER_REMOTE_SANDBOX_ENABLED");
  });
});
