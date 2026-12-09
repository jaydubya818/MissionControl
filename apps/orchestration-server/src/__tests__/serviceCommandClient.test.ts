import { createHmac } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { canonicalServiceCommand } from "@mission-control/shared";
import { createSignedServiceCommand } from "../serviceCommandClient.js";

describe("service command client", () => {
  afterEach(() => {
    delete process.env.MISSION_CONTROL_SERVICE_COMMAND_SECRET;
    delete process.env.MISSION_CONTROL_SERVICE_ID;
  });

  it("fails closed when the outbound signing secret is absent", () => {
    expect(() => createSignedServiceCommand({
      capability: "workorders.dispatch",
      projectId: "project-1",
      repositoryId: "repository-1",
      payload: { workOrderId: "work-order-1" },
    })).toThrow(/SERVICE_COMMAND_SECRET/);
  });

  it("signs identity, capability, scope, freshness, command ID, and payload digest", () => {
    process.env.MISSION_CONTROL_SERVICE_COMMAND_SECRET = "test-secret";
    const result = createSignedServiceCommand({
      capability: "receipts.ingest",
      projectId: "project-1",
      repositoryId: "repository-1",
      commandId: "command-1",
      now: 1_800_000_000_000,
      payload: { workOrderId: "work-order-1", receipts: [] },
    });
    const expected = `sha256=${createHmac("sha256", "test-secret")
      .update(canonicalServiceCommand(result.envelope))
      .digest("hex")}`;

    expect(result.envelope).toMatchObject({
      serviceId: "orchestration-server",
      capability: "receipts.ingest",
      projectId: "project-1",
      repositoryId: "repository-1",
      commandId: "command-1",
      issuedAt: 1_800_000_000_000,
      expiresAt: 1_800_000_060_000,
    });
    expect(result.envelope.signature).toBe(expected);
    expect(result.payloadJson).not.toContain("test-secret");
  });

  describe("secret file (restart-free re-authentication)", () => {
    let dir: string;
    const sign = () => createSignedServiceCommand({
      capability: "hosts.report", projectId: "p", repositoryId: "r", commandId: "c", now: 1_800_000_000_000, payload: {},
    });
    const expectedSignature = (secret: string) => {
      const { envelope } = sign();
      return `sha256=${createHmac("sha256", secret).update(canonicalServiceCommand(envelope)).digest("hex")}`;
    };
    beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "mc-secret-")); });
    afterEach(() => {
      delete process.env.MISSION_CONTROL_SERVICE_COMMAND_SECRET_FILE;
      rmSync(dir, { recursive: true, force: true });
    });

    it("signs with the file content when only the file is configured", () => {
      const file = join(dir, "secret");
      writeFileSync(file, "file-secret-1\n");
      process.env.MISSION_CONTROL_SERVICE_COMMAND_SECRET_FILE = file;
      expect(sign().envelope.signature).toBe(expectedSignature("file-secret-1"));
    });

    it("picks up a rotated file on the next command without a restart", () => {
      const file = join(dir, "secret");
      writeFileSync(file, "old-secret-value");
      process.env.MISSION_CONTROL_SERVICE_COMMAND_SECRET_FILE = file;
      expect(sign().envelope.signature).toBe(expectedSignature("old-secret-value"));
      writeFileSync(file, "new-secret-value-longer");
      expect(sign().envelope.signature).toBe(expectedSignature("new-secret-value-longer"));
    });

    it("falls back to the startup environment value when the file is unreadable or empty", () => {
      const file = join(dir, "secret");
      writeFileSync(file, "   \n");
      process.env.MISSION_CONTROL_SERVICE_COMMAND_SECRET_FILE = file;
      process.env.MISSION_CONTROL_SERVICE_COMMAND_SECRET = "env-secret";
      expect(sign().envelope.signature).toBe(expectedSignature("env-secret"));
      process.env.MISSION_CONTROL_SERVICE_COMMAND_SECRET_FILE = join(dir, "missing");
      expect(sign().envelope.signature).toBe(expectedSignature("env-secret"));
    });

    it("fails closed without leaking the path when neither source yields a secret", () => {
      process.env.MISSION_CONTROL_SERVICE_COMMAND_SECRET_FILE = join(dir, "missing");
      expect(() => sign()).toThrow("MISSION_CONTROL_SERVICE_COMMAND_SECRET is required for service commands.");
    });
  });

  it("signs durable execution reports with the same scoped service identity", () => {
    process.env.MISSION_CONTROL_SERVICE_COMMAND_SECRET = "test-secret";
    const result = createSignedServiceCommand({
      capability: "executions.report",
      projectId: "project-1",
      repositoryId: "repository-1",
      payload: { workflowRunId: "run-1", packetId: "packet-1", events: [] },
    });
    expect(result.envelope.capability).toBe("executions.report");
    expect(result.envelope.projectId).toBe("project-1");
    expect(result.envelope.repositoryId).toBe("repository-1");
  });
});
