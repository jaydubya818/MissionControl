import { describe, expect, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import { narrowAssignmentToProject } from "../governance/roleAssignments";
import { getOperatorRoles, requireWorkspaceAccess } from "../lib/companyAccess";

function world() {
  const tenant = { _id: "tenant-a" as Id<"tenants">, _creationTime: 1, name: "Company", slug: "company", active: true };
  const otherTenant = { _id: "tenant-b" as Id<"tenants">, _creationTime: 1, name: "Other", slug: "other", active: true };
  const ownerRole = { _id: "role-owner" as Id<"roles">, _creationTime: 2, tenantId: tenant._id, name: "Owner", permissions: ["settings.manage"] };
  const auditor = { _id: "role-auditor" as Id<"roles">, _creationTime: 2, tenantId: tenant._id, name: "Read-only Auditor", permissions: [] as string[] };
  const ownerWorkspace = { _id: "project-owner" as Id<"projects">, _creationTime: 3, tenantId: tenant._id, name: "Owner workspace", slug: "owner" };
  const testerWorkspace = { _id: "project-tester" as Id<"projects">, _creationTime: 3, tenantId: tenant._id, name: "Tester workspace", slug: "tester" };
  const foreignWorkspace = { _id: "project-foreign" as Id<"projects">, _creationTime: 3, tenantId: otherTenant._id, name: "Foreign", slug: "foreign" };
  const actor = { _id: "operator-admin" as Id<"operators">, _creationTime: 4, tenantId: tenant._id, name: "Admin", email: "a@x", authId: "auth-admin", active: true, createdAt: 1 };
  const principal = { _id: "operator-principal" as Id<"operators">, _creationTime: 4, tenantId: tenant._id, name: "Principal", email: "p@x", authId: "auth-principal", active: true, createdAt: 1 };
  const tenantScope = { type: "tenant" as const, id: tenant._id };
  const tables: Record<string, any[]> = {
    tenants: [tenant, otherTenant], roles: [ownerRole, auditor], projects: [ownerWorkspace, testerWorkspace, foreignWorkspace], operators: [actor, principal],
    roleAssignments: [
      { _id: "assignment-admin", _creationTime: 5, operatorId: actor._id, roleId: ownerRole._id, scope: tenantScope, assignedAt: 1 },
      { _id: "assignment-principal", _creationTime: 5, operatorId: principal._id, roleId: auditor._id, scope: tenantScope, assignedAt: 1 },
    ],
    activities: [], teamMemberships: [], orgMembers: [],
  };
  let identity: { subject: string; tokenIdentifier: string } | null = { subject: actor.authId, tokenIdentifier: `issuer|${actor.authId}` };
  const row = (id: string) => Object.values(tables).flat().find((r) => r._id === id) ?? null;
  const ctx: any = {
    auth: { getUserIdentity: async () => identity },
    db: {
      get: async (id: string) => row(id),
      patch: async (id: string, fields: Record<string, unknown>) => { Object.assign(row(id), fields); },
      insert: async (table: string, doc: Record<string, unknown>) => { const _id = `${table}-${tables[table].length}`; tables[table].push({ _id, ...doc }); return _id; },
      query: (table: string) => {
        let rows = [...(tables[table] ?? [])];
        const builder: any = {
          withIndex: (_: string, apply: (q: any) => any) => {
            const conditions: Array<[string, unknown]> = [];
            const q: any = { eq: (field: string, value: unknown) => { conditions.push([field, value]); return q; } };
            apply(q); rows = rows.filter((r) => conditions.every(([f, v]) => r[f] === v)); return builder;
          },
          collect: async () => rows,
          first: async () => rows[0] ?? null,
        };
        return builder;
      },
    },
  };
  const as = (authId: string | null) => { identity = authId ? { subject: authId, tokenIdentifier: `issuer|${authId}` } : null; };
  return { ctx, tables, tenant, principal, ownerWorkspace, testerWorkspace, foreignWorkspace, as };
}

describe("narrowing a recorded tenant assignment to one workspace", () => {
  it("moves the same row to the workspace, audits before/after, and leaves no tenant or other-workspace access", async () => {
    const w = world();
    const narrowed = await narrowAssignmentToProject(w.ctx, { assignmentId: "assignment-principal" as Id<"roleAssignments">, projectId: w.testerWorkspace._id });
    expect(narrowed).toMatchObject({ _id: "assignment-principal", roleId: "role-auditor", scope: { type: "project", id: "project-tester" } });
    expect(w.tables.roleAssignments).toHaveLength(2);
    expect(w.tables.activities).toEqual([expect.objectContaining({ action: "COMPANY_ROLE_SCOPE_NARROWED", actorId: "operator-admin", targetId: "operator-principal",
      beforeState: { assignmentId: "assignment-principal", roleId: "role-auditor", scope: { type: "tenant", id: "tenant-a" } },
      afterState: { assignmentId: "assignment-principal", roleId: "role-auditor", scope: { type: "project", id: "project-tester" } } })]);
    expect(await getOperatorRoles(w.ctx, w.principal as any, w.tenant._id)).toEqual([]);
    expect((await getOperatorRoles(w.ctx, w.principal as any, w.tenant._id, { projectId: w.testerWorkspace._id })).map((r) => r.name)).toEqual(["Read-only Auditor"]);
    w.as("auth-principal");
    await expect(requireWorkspaceAccess(w.ctx, w.tenant._id, w.ownerWorkspace._id)).rejects.toThrow("Workspace is unavailable or unauthorized.");
    await expect(requireWorkspaceAccess(w.ctx, w.tenant._id, w.testerWorkspace._id)).resolves.toMatchObject({ project: { _id: "project-tester" } });
  });

  it("is a readback when repeated for the same workspace and refuses any other change", async () => {
    const w = world();
    const args = { assignmentId: "assignment-principal" as Id<"roleAssignments">, projectId: w.testerWorkspace._id };
    await narrowAssignmentToProject(w.ctx, args);
    await narrowAssignmentToProject(w.ctx, args);
    expect(w.tables.activities).toHaveLength(1);
    await expect(narrowAssignmentToProject(w.ctx, { ...args, projectId: w.ownerWorkspace._id })).rejects.toThrow("Only an exact tenant-scoped assignment can be narrowed.");
  });

  it("refuses foreign workspaces, owner/admin roles, and callers without member management", async () => {
    const w = world();
    await expect(narrowAssignmentToProject(w.ctx, { assignmentId: "assignment-principal" as Id<"roleAssignments">, projectId: w.foreignWorkspace._id }))
      .rejects.toThrow("Project role scope must belong to the operator company.");
    await expect(narrowAssignmentToProject(w.ctx, { assignmentId: "assignment-admin" as Id<"roleAssignments">, projectId: w.testerWorkspace._id }))
      .rejects.toThrow("Company owner and administrator roles cannot be narrowed.");
    w.as("auth-principal");
    await expect(narrowAssignmentToProject(w.ctx, { assignmentId: "assignment-principal" as Id<"roleAssignments">, projectId: w.testerWorkspace._id }))
      .rejects.toThrow("Your company role does not permit this action.");
    w.as(null);
    await expect(narrowAssignmentToProject(w.ctx, { assignmentId: "assignment-principal" as Id<"roleAssignments">, projectId: w.testerWorkspace._id }))
      .rejects.toThrow();
    expect(w.tables.roleAssignments.find((a) => a._id === "assignment-principal").scope).toEqual({ type: "tenant", id: "tenant-a" });
    expect(w.tables.activities).toHaveLength(0);
  });
});
