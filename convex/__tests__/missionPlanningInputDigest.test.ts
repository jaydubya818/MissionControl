import { describe, expect, it } from "vitest";
import { computeCanonicalHash } from "../lib/genomeHash";
import { planningInputSnapshotForStorage } from "../missionPlanning";

// Convex drops object fields whose value is undefined when it stores a document.
function storedByConvex<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

describe("Mission planning input digest", () => {
  it("binds the digest to the snapshot exactly as Convex stores it when optional Mission fields are absent", () => {
    const snapshot = planningInputSnapshotForStorage({
      schema: "mission-planning-input/v1",
      mission: { missionId: "mission-1", title: "T", objective: "O", context: undefined, budgetUsd: 5 },
      workflows: [{ workflowId: "w", steps: [{ id: "s", timeoutMinutes: undefined }] }],
    });
    const digest = `sha256:${computeCanonicalHash(snapshot)}`;
    expect(`sha256:${computeCanonicalHash(storedByConvex(snapshot))}`).toBe(digest);
    expect(snapshot.mission).not.toHaveProperty("context");
    expect(snapshot.mission.budgetUsd).toBe(5);
  });
});
