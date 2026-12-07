import { describe, expect, it } from "vitest";
import { bindMissionOwnerHandler } from "../migrations/bindMissionOwner";

function fixture(overrides: { mission?: any; operator?: any; project?: any } = {}) {
  const rows: Record<string, any> = {
    m1: { _id: "m1", tenantId: "t1", projectId: "p1", owner: "Jarrett West", ...overrides.mission },
    o1: { _id: "o1", tenantId: "t1", active: true, ...overrides.operator },
    p1: { _id: "p1", tenantId: "t1", ...overrides.project },
  };
  const patches: any[] = []; const inserts: any[] = [];
  const ctx = { db: {
    get: async (id: string) => rows[id] ?? null,
    patch: async (id: string, value: any) => { patches.push([id, value]); },
    insert: async (table: string, value: any) => { inserts.push([table, value]); },
  } };
  return { ctx, patches, inserts };
}
const args = { missionId: "m1", operatorId: "o1", reason: "qualification Mission owned by sole operator" };

describe("bindMissionOwner (legacy Mission ownership)", () => {
  it("is a dry run unless apply is true", async () => {
    const f = fixture();
    expect(await bindMissionOwnerHandler(f.ctx, args)).toMatchObject({ apply: false, operatorId: "o1" });
    expect(f.patches).toEqual([]); expect(f.inserts).toEqual([]);
  });
  it("binds only ownerOperatorId and writes an audit activity when applied", async () => {
    const f = fixture();
    await bindMissionOwnerHandler(f.ctx, { ...args, apply: true });
    expect(f.patches).toEqual([["m1", { ownerOperatorId: "o1" }]]);
    expect(f.inserts[0][0]).toBe("activities");
    expect(f.inserts[0][1]).toMatchObject({ action: "MISSION_OWNER_BOUND", metadata: { missionId: "m1", operatorId: "o1", previousOwnerLabel: "Jarrett West" } });
  });
  it("refuses an existing owner, a foreign or inactive operator, a short reason and a cross-tenant project", async () => {
    await expect(bindMissionOwnerHandler(fixture({ mission: { ownerOperatorId: "o9" } }).ctx, { ...args, apply: true })).rejects.toThrow(/already has/);
    await expect(bindMissionOwnerHandler(fixture({ operator: { tenantId: "t2" } }).ctx, { ...args, apply: true })).rejects.toThrow(/active in the Mission's tenant/);
    await expect(bindMissionOwnerHandler(fixture({ operator: { active: false } }).ctx, { ...args, apply: true })).rejects.toThrow(/active in the Mission's tenant/);
    await expect(bindMissionOwnerHandler(fixture().ctx, { ...args, reason: "short", apply: true })).rejects.toThrow(/reason/);
    await expect(bindMissionOwnerHandler(fixture({ project: { tenantId: "t2" } }).ctx, { ...args, apply: true })).rejects.toThrow(/project/);
  });
});
