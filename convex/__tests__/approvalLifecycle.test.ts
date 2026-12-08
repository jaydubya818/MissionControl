import "./support/domainFunctions.fixture";
import { describe, expect, it } from "vitest";
import {
  approveWorkOrderRevision,
  decideApprovalDecision,
  requestApprovalDecision,
  requestWorkOrderRevisionHandler,
} from "../workOrders";
import { discoverValidatorHandoffs } from "../lib/validatorHandoff";

/**
 * One governance decision, one approval: an authenticated human approving a WorkOrder revision also records the
 * CHANGE_REVIEW it covers (same verified operator) and advances the WorkOrder, while distinct approval types
 * (RISK_REVIEW, HUMAN_REVIEW, ...) still require their own decision.
 */
type Row = Record<string, any>;
const SHA = "b".repeat(40);
const SERVICE = "service:orchestration-server";

const contract = {
  schemaVersion: 2,
  enforcementMode: "ENFORCED",
  checks: [{
    id: "mission:independent-verification", name: "Independent verification", category: "UNIT_TEST", verifierId: "factory-command/v1",
    mandatory: true, acceptanceCriterionIds: ["ASSERT-001"], evidenceCategory: "TEST_RESULT",
    command: { executable: "npm", args: ["test"], commandClass: "TEST", timeoutMs: 120_000 },
  }],
  requiredRisks: [],
  requireHumanReview: false,
  independence: { required: true, minimumBoundary: "SEPARATE_ATTEMPT" },
};
const changeBudget = { maxFilesChanged: 1, maxLinesChanged: 1, allowedPaths: [], deniedPaths: [], allowedCommandClasses: ["TEST"], prohibitedCommandClasses: [] };

function fixture(opts: { permissions?: string[]; authenticated?: boolean; workOrder?: Row; approvals?: Row[] } = {}) {
  let sequence = 1;
  const tables: Record<string, Row[]> = {
    tenants: [{ _id: "tenant-1", active: true }],
    projects: [{ _id: "project-1", tenantId: "tenant-1" }],
    operators: [{ _id: "operator-1", tenantId: "tenant-1", active: true, authId: "fixture-user" }],
    orgMembers: [{ _id: "member-1", operatorId: "operator-1", tenantId: "tenant-1", active: true, projectAccess: [{ projectId: "project-1" }] }],
    roles: [{ _id: "role-1", tenantId: "tenant-1", name: "Approver", permissions: opts.permissions ?? ["workorders.write", "approvals.decide"] }],
    roleAssignments: [{ _id: "assignment-1", operatorId: "operator-1", roleId: "role-1", scope: { type: "tenant", id: "tenant-1" } }],
    workOrders: [{
      _id: "wo-2", tenantId: "tenant-1", projectId: "project-1", repositoryId: "repo-1", state: "READY", releasedAt: 1,
      currentRevisionNumber: 2, approvalStatus: "NOT_REQUIRED", verificationStatus: "PENDING", riskLevel: "MEDIUM",
      title: "Validate", desiredOutcome: "Verify the candidate", priority: 3, requiredApprovals: [], requirements: [],
      acceptanceCriteria: [{ id: "ASSERT-001", title: "t", requirementIds: [] }], dependencies: [], ownerMemberId: "member-1",
      qualityContractDigest: `sha256:${"d".repeat(64)}`,
      ...(opts.workOrder ?? {}),
    }],
    approvalDecisions: (opts.approvals ?? []).map((row, index) => ({ workOrderId: "wo-2", createdAt: 100 + index, ...row })),
  };
  const find = (id: string) => Object.values(tables).flat().find((row) => row._id === id);
  const db = {
    get: async (id: string) => structuredClone(find(id) ?? null),
    insert: async (table: string, value: Row) => {
      const id = value._id ?? `${table}-${sequence++}`;
      (tables[table] ??= []).push(structuredClone({ ...value, _id: id, _creationTime: sequence }));
      return id;
    },
    patch: async (id: string, value: Row) => Object.assign(find(id)!, structuredClone(value)),
    query: (table: string) => {
      let rows = [...(tables[table] ?? [])];
      const query: any = {
        withIndex: (_name: string, select: (q: any) => unknown) => {
          const predicates: Array<[string, unknown]> = [];
          const index: any = { eq: (field: string, value: unknown) => { predicates.push([field, value]); return index; } };
          select(index);
          rows = rows.filter((row) => predicates.every(([field, value]) => row[field] === value));
          return query;
        },
        collect: async () => structuredClone(rows),
        first: async () => structuredClone(rows[0] ?? null),
        unique: async () => structuredClone(rows[0] ?? null),
        take: async (count: number) => structuredClone(rows.slice(0, count)),
        filter: (select: (q: any) => (row: Row) => boolean) => {
          const predicate = select({ field: (name: string) => (row: Row) => row[name],
            eq: (field: (row: Row) => unknown, value: unknown) => (row: Row) => field(row) === value });
          rows = rows.filter(predicate); return query;
        },
        order: (direction: "asc" | "desc") => { if (direction === "desc") rows.reverse(); return query; },
      };
      return query;
    },
  };
  const ctx: any = {
    db,
    auth: { getUserIdentity: async () => (opts.authenticated === false ? null : { subject: "fixture-user" }) },
    scheduler: { runAfter: async () => undefined, runAt: async () => undefined },
    runMutation: async () => undefined,
  };
  // Mutations are transactional: a thrown error leaves no partial writes.
  const invoke = async (mutation: any, args: any) => {
    const before = structuredClone(tables), beforeSequence = sequence;
    try { return await mutation._handler(ctx, args); }
    catch (error) {
      for (const key of Object.keys(tables)) delete tables[key];
      Object.assign(tables, before); sequence = beforeSequence;
      throw error;
    }
  };
  const fileServiceContractRevision = async () => (await requestWorkOrderRevisionHandler(ctx, {
    workOrderId: "wo-2" as any, idempotencyKey: "svc-key", patch: { verificationContract: contract, changeBudget },
    changeSummary: "freeze contract", reason: "validator contract",
  }, SERVICE)).revision;
  const fileHumanRevision = async (patch: Row = { title: "Revised title" }) => (await requestWorkOrderRevisionHandler(ctx, {
    workOrderId: "wo-2" as any, idempotencyKey: "human-key", patch, changeSummary: "s", reason: "r", requestedBy: "operator-1",
  })).revision;
  const approvals = (type?: string) => tables.approvalDecisions.filter((row) => !type || row.approvalType === type);
  const events = (type: string) => tables.workOrderEvents?.filter((row) => row.eventType === type) ?? [];
  return { ctx, db, tables, invoke, fileServiceContractRevision, fileHumanRevision, approvals, events };
}

type Fixture = ReturnType<typeof fixture>;

/** The READY validator the dispatcher discovers: mission scaffolding is added after the lifecycle ran. */
async function discover(f: Fixture) {
  await f.db.patch("wo-2", { missionId: "mission-1", missionRole: "VALIDATOR", dependencies: ["wo-1"] });
  Object.assign(f.tables, {
    missions: [{ _id: "mission-1", tenantId: "tenant-1", projectId: "project-1", state: "AWAITING_VALIDATION", executionPolicy: "SERIAL_MUTATIONS",
      currentPlanId: "plan-1", correctiveIterations: 0, maxCorrectiveIterations: 2, budgetUsd: 10, spentUsd: 1 }],
    missionPlans: [{ _id: "plan-1", status: "APPROVED" }],
    missionHandoffs: [{ _id: "h-1", missionId: "mission-1", workOrderId: "wo-1", outcome: "COMPLETE", incompleteAssertionIds: [], unknownAssertionIds: [] }],
    factoryDefinitions: [{ _id: "def-ver", repositoryId: "repo-1", status: "ACTIVE", purpose: "VERIFICATION", activeVersionId: "ver-1" }],
    factoryDefinitionVersions: [{ _id: "ver-1" }],
  });
  f.tables.workOrders.push({ _id: "wo-1", tenantId: "tenant-1", projectId: "project-1", repositoryId: "repo-1", missionId: "mission-1",
    missionRole: "WORKER", state: "DONE", acceptedRevisionNumber: 5, currentRevisionNumber: 5 });
  f.tables.workflowRuns = [{ _id: "source-1", workOrderId: "wo-1", attemptPurpose: "IMPLEMENTATION", status: "COMPLETED", workOrderRevisionNumber: 5,
    headSha: SHA, candidateReadyAt: 100, startedAt: 10, verificationSubject: { kind: "GIT_CANDIDATE", version: 2 } }];
  return discoverValidatorHandoffs(f.db, { projectId: "project-1", repositoryId: "repo-1" });
}

describe("approving a revision is one governance decision", () => {
  it("applies the revision, records CHANGE_REVIEW as APPROVED by the verified operator, readies the WorkOrder and lets the validator dispatch", async () => {
    const f = fixture();
    const revision = await f.fileServiceContractRevision();
    expect(revision).toMatchObject({ status: "PENDING_APPROVAL", requestedBy: SERVICE, requiresReapproval: true, impactedApprovals: ["CHANGE_REVIEW"] });
    expect(f.approvals()).toHaveLength(0);

    // A caller-supplied approver is ignored: the identity is the verified membership's operator id.
    const result = await f.invoke(approveWorkOrderRevision, { workOrderRevisionId: revision._id, approvedBy: "someone-else" });

    expect(result.revision).toMatchObject({ status: "APPLIED", approvedBy: "operator-1" });
    expect(result.workOrder).toMatchObject({ state: "READY", approvalStatus: "APPROVED", currentRevisionNumber: 3, requiredApprovals: ["CHANGE_REVIEW"] });
    // Exactly one approval for one governance decision, none pending.
    expect(f.approvals()).toHaveLength(1);
    expect(f.approvals("CHANGE_REVIEW")[0]).toMatchObject({
      status: "APPROVED", decision: "APPROVE", approver: "operator-1", workOrderRevisionNumber: 3,
      requestedAction: "Approve revision 3", metadata: { source: "revision-approval", revisionId: revision._id },
    });
    expect(f.approvals().filter((row) => row.status === "PENDING")).toEqual([]);
    expect(f.events("APPROVAL_REQUESTED")).toEqual([]);

    // Audit provenance: the service asked, the human approved, applied and reviewed.
    expect(f.events("REVISION_REQUESTED")[0]).toMatchObject({ actorType: "SYSTEM", actorId: SERVICE });
    expect(f.events("REVISION_APPROVED")).toEqual([expect.objectContaining({ actorType: "HUMAN", actorId: "operator-1" })]);
    expect(f.events("APPROVAL_APPROVED")).toEqual([expect.objectContaining({ actorType: "HUMAN", actorId: "operator-1" })]);
    expect(f.events("REVISION_APPLIED")).toEqual([expect.objectContaining({
      actorType: "HUMAN", actorId: "operator-1", toState: "AWAITING_APPROVAL",
      metadata: expect.objectContaining({ authority: "HUMAN_APPROVAL", requestedBy: SERVICE }),
    })]);

    // The READY validator is now eligible for automatic dispatch.
    const handoffs = await discover(f);
    expect(handoffs.eligible).toEqual([expect.objectContaining({ workOrderId: "wo-2", validatorRevisionNumber: 3 })]);
  });

  it("is idempotent: approving again records and changes nothing", async () => {
    const f = fixture();
    const revision = await f.fileServiceContractRevision();
    await f.invoke(approveWorkOrderRevision, { workOrderRevisionId: revision._id });
    const approvalsBefore = structuredClone(f.approvals());
    const eventCount = f.tables.workOrderEvents.length;
    const workOrderBefore = structuredClone(f.tables.workOrders[0]);

    const again = await f.invoke(approveWorkOrderRevision, { workOrderRevisionId: revision._id });

    expect(again).toMatchObject({ alreadyApplied: true, revision: { status: "APPLIED" } });
    expect(f.approvals()).toEqual(approvalsBefore);
    expect(f.tables.workOrderEvents).toHaveLength(eventCount);
    expect(f.tables.workOrders[0]).toEqual(workOrderBefore);
  });

  it("refuses a decision on the CHANGE_REVIEW once approval recorded it, without duplicating or corrupting state", async () => {
    const f = fixture();
    const revision = await f.fileServiceContractRevision();
    await f.invoke(approveWorkOrderRevision, { workOrderRevisionId: revision._id });
    const [changeReview] = f.approvals("CHANGE_REVIEW");
    const snapshot = structuredClone(f.tables);

    await expect(f.invoke(decideApprovalDecision, { approvalDecisionId: changeReview._id, decision: "APPROVE", reason: "again" }))
      .rejects.toThrow(/cannot transition from APPROVED/);

    expect(f.tables).toEqual(snapshot);
    expect(f.approvals("CHANGE_REVIEW")).toHaveLength(1);
  });

  it("rejects an unauthenticated caller and a caller without approval authority, recording nothing", async () => {
    for (const options of [{ authenticated: false }, { permissions: ["workorders.write"] }]) {
      const f = fixture();
      const revision = await f.fileServiceContractRevision();
      Object.assign(f.ctx.auth, { getUserIdentity: async () => (options.authenticated === false ? null : { subject: "fixture-user" }) });
      if (options.permissions) f.tables.roles[0].permissions = options.permissions;
      const snapshot = structuredClone(f.tables);

      await expect(f.invoke(approveWorkOrderRevision, { workOrderRevisionId: revision._id, approvedBy: "operator-1" })).rejects.toThrow();

      expect(f.tables).toEqual(snapshot);
      expect(f.approvals()).toHaveLength(0);
      expect(f.tables.workOrderRevisions[0]).toMatchObject({ status: "PENDING_APPROVAL" });
    }
  });

  it("fails closed when the membership carries no operator identity instead of recording an anonymous approver", async () => {
    const f = fixture();
    const revision = await f.fileServiceContractRevision();
    delete f.tables.orgMembers[0].operatorId;
    const snapshot = structuredClone(f.tables);
    await expect(f.invoke(approveWorkOrderRevision, { workOrderRevisionId: revision._id, approvedBy: "operator" })).rejects.toThrow();
    expect(f.tables).toEqual(snapshot);
  });
});

describe("distinct approvals are preserved", () => {
  it("revokes and re-requests HUMAN_REVIEW while CHANGE_REVIEW is satisfied by the revision approval", async () => {
    const f = fixture({
      workOrder: { requiredApprovals: ["CHANGE_REVIEW", "HUMAN_REVIEW"], approvalStatus: "APPROVED" },
      approvals: [
        { _id: "old-change", approvalType: "CHANGE_REVIEW", status: "APPROVED", workOrderRevisionNumber: 2, approver: "operator-1" },
        { _id: "old-human", approvalType: "HUMAN_REVIEW", status: "APPROVED", workOrderRevisionNumber: 2, approver: "operator-1" },
      ],
    });
    const revision = await f.fileHumanRevision();
    expect(revision.impactedApprovals).toEqual(["CHANGE_REVIEW", "HUMAN_REVIEW"]);

    const result = await f.invoke(approveWorkOrderRevision, { workOrderRevisionId: revision._id });

    expect(result.workOrder).toMatchObject({ state: "AWAITING_APPROVAL", approvalStatus: "PENDING" });
    const byId = (id: string) => f.tables.approvalDecisions.find((row) => row._id === id)!;
    expect(byId("old-change")).toMatchObject({ status: "REVOKED" });
    expect(byId("old-human")).toMatchObject({ status: "REVOKED" });
    const current = f.approvals().filter((row) => !["old-change", "old-human"].includes(row._id));
    expect(current.map((row) => [row.approvalType, row.status]).sort()).toEqual([["CHANGE_REVIEW", "APPROVED"], ["HUMAN_REVIEW", "PENDING"]]);
    expect(current.find((row) => row.approvalType === "CHANGE_REVIEW")).toMatchObject({ approver: "operator-1", workOrderRevisionNumber: 3 });
    expect(f.events("APPROVAL_REQUESTED")).toEqual([expect.objectContaining({ metadata: expect.objectContaining({ approvalType: "HUMAN_REVIEW" }) })]);

    // The distinct HUMAN_REVIEW still needs its own decision, then the WorkOrder is READY.
    const pending = current.find((row) => row.approvalType === "HUMAN_REVIEW")!;
    await f.invoke(decideApprovalDecision, { approvalDecisionId: pending._id, decision: "APPROVE", reason: "Publication reviewed." });
    expect(f.tables.workOrders[0]).toMatchObject({ state: "READY", approvalStatus: "APPROVED" });
  });

  it("keeps RISK_REVIEW pending for a high-risk WorkOrder; the revision approval does not stand in for it", async () => {
    const f = fixture({ workOrder: { riskLevel: "HIGH", isMutating: true, approvalStatus: "APPROVED" },
      approvals: [{ _id: "old-risk", approvalType: "RISK_REVIEW", status: "APPROVED", workOrderRevisionNumber: 2, approver: "operator-1" }] });
    const revision = await f.fileHumanRevision();
    expect(revision.impactedApprovals).toEqual(["RISK_REVIEW"]);

    const result = await f.invoke(approveWorkOrderRevision, { workOrderRevisionId: revision._id });

    expect(result.workOrder).toMatchObject({ state: "AWAITING_APPROVAL", approvalStatus: "PENDING" });
    expect(f.approvals("CHANGE_REVIEW")).toHaveLength(0);
    expect(f.approvals("RISK_REVIEW").map((row) => row.status).sort()).toEqual(["PENDING", "REVOKED"]);
  });

  it("does not let an Automation's requester self-approve its CHANGE_REVIEW through the revision approval", async () => {
    const f = fixture({ workOrder: { requestedBy: "operator-1", metadata: { automationDefinitionId: "automation-1" } } });
    const revision = await f.fileHumanRevision();
    const result = await f.invoke(approveWorkOrderRevision, { workOrderRevisionId: revision._id });
    expect(result.workOrder).toMatchObject({ state: "AWAITING_APPROVAL" });
    expect(f.approvals("CHANGE_REVIEW")).toEqual([expect.objectContaining({ status: "PENDING" })]);
  });
});

describe("deciding the CHANGE_REVIEW directly", () => {
  it("approves and applies the pending revision it is filed against, with one approval", async () => {
    const f = fixture();
    const revision = await f.fileHumanRevision();
    const { approvalDecision } = await f.invoke(requestApprovalDecision, {
      workOrderId: "wo-2", approvalType: "CHANGE_REVIEW", requestedAction: "Approve revision 3", requestedBy: "operator-1",
      metadata: { revisionId: revision._id },
    });
    expect(f.tables.workOrderRevisions[0]).toMatchObject({ status: "PENDING_APPROVAL" });

    const decided = await f.invoke(decideApprovalDecision, { approvalDecisionId: approvalDecision._id, decision: "APPROVE", reason: "Reviewed the change." });

    expect(decided).toMatchObject({ status: "APPROVED", approver: "operator-1", workOrderRevisionNumber: 3 });
    expect(f.tables.workOrderRevisions[0]).toMatchObject({ status: "APPLIED", approvedBy: "operator-1" });
    expect(f.tables.workOrders[0]).toMatchObject({ state: "READY", approvalStatus: "APPROVED", currentRevisionNumber: 3 });
    expect(f.approvals("CHANGE_REVIEW")).toHaveLength(1);
    expect(f.events("REVISION_APPROVED")).toEqual([expect.objectContaining({
      actorType: "HUMAN", actorId: "operator-1", metadata: expect.objectContaining({ approvalDecisionId: approvalDecision._id }),
    })]);

    // The revision is already applied, so approving it again is a no-op.
    await expect(f.invoke(approveWorkOrderRevision, { workOrderRevisionId: revision._id })).resolves.toMatchObject({ alreadyApplied: true });
    expect(f.approvals("CHANGE_REVIEW")).toHaveLength(1);
  });

  it("leaves the revision pending when the CHANGE_REVIEW is rejected", async () => {
    const f = fixture();
    const revision = await f.fileHumanRevision();
    const { approvalDecision } = await f.invoke(requestApprovalDecision, {
      workOrderId: "wo-2", approvalType: "CHANGE_REVIEW", requestedAction: "Approve revision 3", metadata: { revisionId: revision._id },
    });
    await f.invoke(decideApprovalDecision, { approvalDecisionId: approvalDecision._id, decision: "REJECT", reason: "Not this change." });
    expect(f.tables.workOrderRevisions[0]).toMatchObject({ status: "PENDING_APPROVAL" });
    expect(f.tables.workOrders[0]).toMatchObject({ currentRevisionNumber: 2 });
  });

  it("still decides a CHANGE_REVIEW opened by an already-applied revision (decisions that predate this lifecycle)", async () => {
    const f = fixture({
      workOrder: { state: "AWAITING_APPROVAL", approvalStatus: "PENDING", currentRevisionNumber: 4, requiredApprovals: ["CHANGE_REVIEW"] },
      approvals: [{ _id: "legacy", approvalType: "CHANGE_REVIEW", status: "PENDING", workOrderRevisionNumber: 4,
        requestedAction: "Approve revision 4", metadata: { source: "revision-application" }, expiresAt: Date.now() + 3_600_000 }],
    });

    const decided = await f.invoke(decideApprovalDecision, { approvalDecisionId: "legacy", decision: "APPROVE", reason: "Reviewed revision 4." });

    expect(decided).toMatchObject({ status: "APPROVED", approver: "operator-1", workOrderRevisionNumber: 4 });
    expect(f.tables.workOrders[0]).toMatchObject({ state: "READY", approvalStatus: "APPROVED", currentRevisionNumber: 4 });
    expect(f.events("REVISION_APPROVED")).toEqual([]);
    expect(f.approvals()).toHaveLength(1);
  });
});

describe("audit distinguishes policy, service and human actors", () => {
  it("records a NO_ACTION revision as a policy transition with no approval and no human approver", async () => {
    const f = fixture();
    const revision = await f.fileHumanRevision({ priority: 1 });
    expect(revision).toMatchObject({ materiality: "NO_ACTION", status: "APPLIED" });
    expect(f.events("REVISION_APPLIED")).toEqual([expect.objectContaining({
      actorType: "SYSTEM", actorId: "policy:no-action-materiality",
      metadata: expect.objectContaining({ authority: "POLICY", requestedBy: "operator-1" }),
    })]);
    expect(f.events("REVISION_APPROVED")).toEqual([]);
    expect(f.approvals()).toHaveLength(0);
  });

  it("never lets a service file a revision that applies without human approval", async () => {
    const f = fixture();
    await expect(requestWorkOrderRevisionHandler(f.ctx, {
      workOrderId: "wo-2" as any, idempotencyKey: "svc-noaction", patch: { metadata: { note: "x" } }, changeSummary: "s", reason: "r",
    }, SERVICE)).rejects.toThrow(/service cannot file a revision that takes effect without human approval|may only request revisions/);
    expect(f.approvals()).toHaveLength(0);
  });
});
