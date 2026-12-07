import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import schema from "../schema";
import { EVENT_TYPES } from "../factory/attempts";

const schemaSource = readFileSync(new URL("../schema.ts", import.meta.url), "utf8");
const workflowRunSource = readFileSync(new URL("../workflowRuns.ts", import.meta.url), "utf8");

describe("run event schema contract", () => {
  it("keeps every current recovery and publication writer event in the schema", () => {
    for (const eventType of [
      "CANCELLATION_REQUESTED",
      "PULL_REQUEST_CREATED",
      "RUN_QUARANTINED",
      "STALE_RUN_RECOVERED",
    ]) {
      expect(workflowRunSource).toContain(`v.literal("${eventType}")`);
      expect(schemaSource).toContain(`v.literal("${eventType}")`);
    }
  });

  it("can store every event type a Factory worker is allowed to report", () => {
    const storable = new Set((schema as any).tables.runEvents.validator.fields.eventType.members.map((member: any) => member.value));
    expect([...EVENT_TYPES].filter((eventType) => !storable.has(eventType))).toEqual([]);
  });
});
