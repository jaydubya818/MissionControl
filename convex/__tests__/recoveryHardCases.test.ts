import "./support/domainFunctions.fixture";
import { createHash, createHmac } from "node:crypto";
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { claim, complete, deny, renewFactoryAttempt } from "../serviceCommands";
import { renewInternal, reportInternal, resolveScope } from "../factory/attempts";
import {
  evaluateAttemptClaim,
  expiredFactoryLeaseIdIsReplay,
  factoryAttemptRequiresReplacementOnClaim,
  factoryLeaseHasExecutionEvidence,
} from "../lib/factoryAttempt";
import { canonicalServiceCommand } from "../lib/serviceCommandAuth";
import { filterBuilder } from "./helpers/memoryDb.fixture";

/**
 * Workstream D recovery hard cases. Real Convex handlers run against an
 * indexed in-memory database. This exercises fencing and replay decisions;
 * it does not model Convex's serializable transaction scheduler, so concurrent
 * duplicate delivery of one command is out of scope here (Convex OCC retries
 * the losing claim mutation, which then observes the winner's receipt).
 */

type Row = Record<string, any> & { _id: string };
type Handler = { _handler: (ctx: any, args: any) => Promise<any> };
const invoke = (fn: unknown, ctx: unknown, args: unknown) => (fn as Handler)._handler(ctx, args);

const SECRET = "ws-d-recovery-fixture-secret";
const SERVICE_ID = "ws-d-fixture-service";
const LEASE_MS = 60_000;

function memoryDb(seed: Record<string, Row[]>) {
  const tables = new Map<string, Row[]>(Object.entries(seed).map(([table, rows]) => [table, rows.map((row) => ({ ...row }))]));
  let sequence = 0;
  const rows = (table: string) => {
    if (!tables.has(table)) tables.set(table, []);
    return tables.get(table)!;
  };
  const writes: Array<{ kind: "insert" | "patch"; table?: string; id: string }> = [];
  const db = {
    get: async (id: string) => [...tables.values()].flat().find((row) => row._id === id) ?? null,
    insert: async (table: string, value: Record<string, any>) => {
      const _id = `${table}:${++sequence}`;
      rows(table).push({ ...value, _id, _creationTime: Date.now() });
      writes.push({ kind: "insert", table, id: _id });
      return _id;
    },
    patch: async (id: string, values: Record<string, any>) => {
      const row = await db.get(id);
      if (!row) throw new Error(`Fixture row is missing: ${id}`);
      for (const [key, value] of Object.entries(values)) {
        if (value === undefined) delete row[key];
        else row[key] = value;
      }
      writes.push({ kind: "patch", id });
    },
    query: (table: string) => {
      const predicates: Array<(row: Row) => boolean> = [];
      let descending = false;
      const selected = () => {
        const matching = rows(table).filter((row) => predicates.every((predicate) => predicate(row)));
        return descending ? [...matching].reverse() : matching;
      };
      const index = { eq: (key: string, value: unknown) => { predicates.push((row) => row[key] === value); return index; } };
      const query: any = {
        withIndex: (_name: string, filter?: (q: typeof index) => unknown) => { filter?.(index); return query; },
        filter: (apply: (q: typeof filterBuilder) => (row: Row) => unknown) => {
          const expression = apply(filterBuilder);
          predicates.push((row) => Boolean(expression(row)));
          return query;
        },
        order: (direction: string) => { descending = direction === "desc"; return query; },
        first: async () => selected()[0] ?? null,
        unique: async () => selected()[0] ?? null,
        collect: async () => selected(),
        take: async (count: number) => selected().slice(0, count),
      };
      return query;
    },
  };
  return { db, rows, writes };
}

function attemptFixture(overrides: { run?: Partial<Row>; host?: Partial<Row> } = {}) {
  const now = Date.now();
  const run: Row = {
    _id: "attempt-1", runId: "factory-attempt-1", status: "RUNNING", attemptPurpose: "IMPLEMENTATION",
    projectId: "project-1", repositoryId: "repository-1", workOrderId: "work-order-1",
    factoryDefinitionVersionId: "factory-version-1", hostBindingId: "host-1",
    executionManifest: { version: "factory-execution-manifest/v2" },
    executionManifestDigest: `sha256:${"a".repeat(64)}`,
    steps: [{ stepId: "implement", status: "RUNNING" }], currentStepIndex: 0,
    lease: {
      leaseId: "lease-a", ownerId: SERVICE_ID, workerId: "worker-1", workerSessionId: "session-1",
      workerGeneration: 1, claimedAt: now - 10_000, heartbeatAt: now - 10_000, expiresAt: now + LEASE_MS,
    },
    ...overrides.run,
  };
  const host: Row = { _id: "host-1", hostId: "worker-1", workerRuntime: { sessionId: "session-1", generation: 1 }, ...overrides.host };
  return memoryDb({
    workflowRuns: [run],
    workspaceHostBindings: [host],
    workspaceRepositories: [{ _id: "repository-1", projectId: "project-1", status: "READY" }],
    workOrders: [{ _id: "work-order-1", projectId: "project-1" }],
  });
}

const oldWorker = { workerId: "worker-1", workerSessionId: "session-1", workerGeneration: 1 };

function signedCommand(payload: unknown, overrides: { commandId?: string; issuedAt?: number; expiresAt?: number; signature?: string } = {}) {
  const payloadJson = JSON.stringify(payload);
  const issuedAt = overrides.issuedAt ?? Date.now();
  const unsigned = {
    serviceId: SERVICE_ID, capability: "attempts.renew", projectId: "project-1", repositoryId: "repository-1",
    commandId: overrides.commandId ?? "command-1", issuedAt, expiresAt: overrides.expiresAt ?? issuedAt + 60_000,
    payloadDigest: `sha256=${createHash("sha256").update(payloadJson).digest("hex")}`,
  };
  const signature = overrides.signature
    ?? `sha256=${createHmac("sha256", SECRET).update(canonicalServiceCommand(unsigned)).digest("hex")}`;
  return { envelope: { ...unsigned, signature }, payloadJson };
}

const renewPayload = { workflowRunId: "attempt-1", leaseId: "lease-a", leaseDurationMs: LEASE_MS, ...oldWorker };

/** Action context: real receipt and scope handlers; the guarded side effect is injectable. */
function actionContext(db: any, sideEffect: (args: any) => Promise<any>, options: { completionFails?: boolean } = {}) {
  const real: Record<string, unknown> = {
    "serviceCommands:claim": claim,
    "serviceCommands:deny": deny,
    "serviceCommands:complete": complete,
    "factory/attempts:resolveScope": resolveScope,
  };
  const call = async (reference: any, args: any) => {
    const name = getFunctionName(reference);
    if (name === "factory/attempts:renewInternal") return await sideEffect(args);
    if (name === "serviceCommands:complete" && options.completionFails) {
      throw new Error("Controlled loss of the action before its receipt completed");
    }
    if (!real[name]) throw new Error(`Unexpected function ${name}`);
    return await invoke(real[name], { db }, args);
  };
  return { runQuery: call, runMutation: call };
}

let previousEnvironment: Record<string, string | undefined>;
beforeEach(() => {
  previousEnvironment = {
    id: process.env.MISSION_CONTROL_SERVICE_ID,
    secret: process.env.MISSION_CONTROL_SERVICE_COMMAND_SECRET,
  };
  process.env.MISSION_CONTROL_SERVICE_ID = SERVICE_ID;
  process.env.MISSION_CONTROL_SERVICE_COMMAND_SECRET = SECRET;
});
afterEach(() => {
  if (previousEnvironment.id === undefined) delete process.env.MISSION_CONTROL_SERVICE_ID;
  else process.env.MISSION_CONTROL_SERVICE_ID = previousEnvironment.id;
  if (previousEnvironment.secret === undefined) delete process.env.MISSION_CONTROL_SERVICE_COMMAND_SECRET;
  else process.env.MISSION_CONTROL_SERVICE_COMMAND_SECRET = previousEnvironment.secret;
});

// Hosted line (02c9f26): replay detection refuses the command without writing to
// the original receipt (claim no longer patches attemptCount/replayDetectedAt;
// the receipt may belong to another Mission authority). The replay assertions
// therefore pin "no write at all" instead of the base line's replay counter.
describe("service command replay and expiry", () => {
  it("applies a signed command once and denies a byte-identical replay without a second side effect", async () => {
    const { db, rows, writes } = attemptFixture();
    let sideEffects = 0;
    const ctx = actionContext(db, async () => { sideEffects += 1; return { renewed: true }; });
    const command = signedCommand(renewPayload);
    await expect(invoke(renewFactoryAttempt, ctx, command)).resolves.toEqual({ renewed: true });
    const writesBeforeReplay = writes.length;
    await expect(invoke(renewFactoryAttempt, ctx, command)).rejects.toThrow("command-replay-detected");
    expect(sideEffects).toBe(1);
    expect(writes).toHaveLength(writesBeforeReplay);
    const [receipt] = rows("serviceCommandReceipts");
    expect(rows("serviceCommandReceipts")).toHaveLength(1);
    expect(receipt).toMatchObject({ commandId: "command-1", status: "SUCCEEDED", attemptCount: 1 });
    expect(receipt.replayDetectedAt).toBeUndefined();
  });

  it("never re-executes a command id whose first execution failed", async () => {
    const { db, rows, writes } = attemptFixture();
    let sideEffects = 0;
    const ctx = actionContext(db, async () => { sideEffects += 1; throw new Error("transient inner failure"); });
    const command = signedCommand(renewPayload);
    await expect(invoke(renewFactoryAttempt, ctx, command)).rejects.toThrow("transient inner failure");
    const writesBeforeReplay = writes.length;
    await expect(invoke(renewFactoryAttempt, ctx, command)).rejects.toThrow("command-replay-detected");
    expect(sideEffects).toBe(1);
    expect(writes).toHaveLength(writesBeforeReplay);
    expect(rows("serviceCommandReceipts")).toEqual([expect.objectContaining({ status: "FAILED", attemptCount: 1, reason: "transient inner failure" })]);
  });

  it("denies an expired envelope before scope resolution or any side effect", async () => {
    const { db, rows } = attemptFixture();
    let sideEffects = 0;
    const ctx = actionContext(db, async () => { sideEffects += 1; return { renewed: true }; });
    const issuedAt = Date.now() - 120_000;
    const command = signedCommand(renewPayload, { issuedAt, expiresAt: issuedAt + 60_000 });
    await expect(invoke(renewFactoryAttempt, ctx, command)).rejects.toThrow("command-expired");
    expect(sideEffects).toBe(0);
    expect(rows("serviceCommandReceipts")).toEqual([expect.objectContaining({ status: "DENIED", reason: "command-expired" })]);
  });

  it("does not let a forged envelope that reuses a completed command id rewrite its receipt", async () => {
    const { db, rows } = attemptFixture();
    let sideEffects = 0;
    const ctx = actionContext(db, async () => { sideEffects += 1; return { renewed: true }; });
    await invoke(renewFactoryAttempt, ctx, signedCommand(renewPayload));
    const forged = signedCommand({ ...renewPayload, leaseDurationMs: 120_000 }, { signature: `sha256=${"0".repeat(64)}` });
    await expect(invoke(renewFactoryAttempt, ctx, forged)).rejects.toThrow("signature-invalid");
    expect(sideEffects).toBe(1);
    const [receipt] = rows("serviceCommandReceipts");
    expect(receipt).toMatchObject({ status: "SUCCEEDED", signatureStatus: "VALID", payloadDigest: signedCommand(renewPayload).envelope.payloadDigest });
  });

  it("keeps the side effect single when the action is lost after it committed", async () => {
    const { db, rows, writes } = attemptFixture();
    let sideEffects = 0;
    const lost = actionContext(db, async () => { sideEffects += 1; return { renewed: true }; }, { completionFails: true });
    const command = signedCommand(renewPayload);
    await expect(invoke(renewFactoryAttempt, lost, command)).rejects.toThrow("Controlled loss");
    const recovered = actionContext(db, async () => { sideEffects += 1; return { renewed: true }; });
    const writesBeforeReplay = writes.length;
    await expect(invoke(renewFactoryAttempt, recovered, command)).rejects.toThrow("command-replay-detected");
    expect(sideEffects).toBe(1);
    expect(writes).toHaveLength(writesBeforeReplay);
    // Lead (not a safety defect): the receipt stays RECEIVED with no reconciler,
    // so the worker cannot learn the committed outcome from the same command id.
    expect(rows("serviceCommandReceipts")).toEqual([expect.objectContaining({ status: "RECEIVED", attemptCount: 1 })]);
  });
});

const renewArgs = { workflowRunId: "attempt-1", leaseId: "lease-a", ownerId: SERVICE_ID, leaseDurationMs: LEASE_MS,
  requiredAttemptPurpose: "IMPLEMENTATION", ...oldWorker };

describe("Attempt lease renewal fencing", () => {
  it("extends only the matching unexpired lease", async () => {
    const { db, rows } = attemptFixture();
    const before = rows("workflowRuns")[0].lease.expiresAt;
    const result = await invoke(renewInternal, { db }, renewArgs);
    expect(result.renewed).toBe(true);
    expect(rows("workflowRuns")[0].lease.expiresAt).toBeGreaterThanOrEqual(before);
  });

  it("refuses to revive a lease that expired while the worker was still running", async () => {
    const expiredAt = Date.now() - 1;
    const { db, rows, writes } = attemptFixture({ run: { lease: {
      leaseId: "lease-a", ownerId: SERVICE_ID, ...{ workerId: "worker-1", workerSessionId: "session-1", workerGeneration: 1 },
      claimedAt: expiredAt - LEASE_MS, heartbeatAt: expiredAt - LEASE_MS, expiresAt: expiredAt } } });
    await expect(invoke(renewInternal, { db }, renewArgs)).resolves.toEqual({ renewed: false, reason: "lease-expired" });
    expect(writes).toEqual([]);
    expect(rows("workflowRuns")[0]).toMatchObject({ status: "RUNNING", lease: { expiresAt: expiredAt } });
  });

  it("fences the previous holder after a reclaim by a restarted worker session", async () => {
    const now = Date.now();
    const { db, writes } = attemptFixture({
      run: { lease: { leaseId: "lease-b", ownerId: SERVICE_ID, workerId: "worker-1", workerSessionId: "session-2",
        workerGeneration: 2, claimedAt: now, heartbeatAt: now, expiresAt: now + LEASE_MS } },
      host: { workerRuntime: { sessionId: "session-2", generation: 2 } },
    });
    await expect(invoke(renewInternal, { db }, renewArgs)).resolves.toEqual({ renewed: false, reason: "lease-mismatch" });
    expect(writes).toEqual([]);
  });

  it("revokes an unexpired lease as soon as the worker registration restarts", async () => {
    const { db, writes } = attemptFixture({ host: { workerRuntime: { sessionId: "session-2", generation: 2 } } });
    await expect(invoke(renewInternal, { db }, renewArgs)).resolves.toEqual({ renewed: false, reason: "worker-registration-stale" });
    expect(writes).toEqual([]);
  });

  it("stops renewal once operator cancellation is requested, before the Attempt is terminal", async () => {
    const { db, writes } = attemptFixture({ run: { cancellationRequestedAt: Date.now() } });
    await expect(invoke(renewInternal, { db }, renewArgs)).resolves.toEqual({ renewed: false, reason: "cancellation-requested" });
    expect(writes).toEqual([]);
  });

  it.each(["COMPLETED", "FAILED", "CANCELED"])("never moves a %s Attempt back to running through renewal", async (status) => {
    const { db, rows, writes } = attemptFixture({ run: { status } });
    await expect(invoke(renewInternal, { db }, renewArgs)).resolves.toEqual({ renewed: false, reason: "attempt-not-running" });
    expect(writes).toEqual([]);
    expect(rows("workflowRuns")[0].status).toBe(status);
  });
});

describe("Attempt report fencing", () => {
  const reportArgs = { workflowRunId: "attempt-1", leaseId: "lease-a", ownerId: SERVICE_ID, ...oldWorker,
    packet: { terminal: { status: "COMPLETED" } } };

  it("rejects a late terminal report from a worker whose lease expired", async () => {
    const expiredAt = Date.now() - 1;
    const { db, rows, writes } = attemptFixture({ run: { lease: { leaseId: "lease-a", ownerId: SERVICE_ID,
      workerId: "worker-1", workerSessionId: "session-1", workerGeneration: 1,
      claimedAt: expiredAt - LEASE_MS, heartbeatAt: expiredAt - LEASE_MS, expiresAt: expiredAt } } });
    await expect(invoke(reportInternal, { db }, reportArgs)).rejects.toThrow("active matching lease");
    expect(writes).toEqual([]);
    expect(rows("workflowRuns")[0].status).toBe("RUNNING");
  });

  it("rejects any report after MC cancelled the Attempt and cleared its lease", async () => {
    const { db, writes } = attemptFixture({ run: { status: "CANCELED", lease: undefined, cancellationRequestedAt: Date.now() } });
    await expect(invoke(reportInternal, { db }, reportArgs)).rejects.toThrow("active matching lease");
    expect(writes).toEqual([]);
  });
});

describe("Attempt claim decisions after crash or terminal state", () => {
  const now = 1_900_000_000_000;
  it.each(["COMPLETED", "FAILED", "CANCELED"])("never claims a %s Attempt", (status) => {
    expect(evaluateAttemptClaim({ status, leaseId: "lease-new", ownerId: SERVICE_ID, leaseDurationMs: LEASE_MS, now }))
      .toEqual({ ok: false, reason: "attempt-not-claimable" });
  });


  it("does not hand a crashed worker's expired execution to a new claimant; it requires a replacement Attempt", () => {
    const lease = { leaseId: "lease-a", ownerId: SERVICE_ID, claimedAt: now - 200_000, heartbeatAt: now - 200_000, expiresAt: now - 1 };
    expect(factoryAttemptRequiresReplacementOnClaim({ status: "RUNNING", lease, now })).toBe(true);
    expect(factoryAttemptRequiresReplacementOnClaim({ status: "RUNNING", lease: { ...lease, expiresAt: now + 1 }, now })).toBe(false);
    expect(evaluateAttemptClaim({ status: "RUNNING", lease: { ...lease, expiresAt: now + 1 }, leaseId: "lease-new",
      ownerId: SERVICE_ID, leaseDurationMs: LEASE_MS, now })).toEqual({ ok: false, reason: "attempt-already-leased" });
  });
});

// D-5, owner-approved 2026-11-29: a worker may reclaim its own Attempt after a
// lost claim response, only while nothing ran and the original lease is live.
describe("own-lease reclaim after a lost claim response", () => {
  const now = 1_900_000_000_000;
  const worker = { workerId: "worker-1", sessionId: "session-1", generation: 1 };
  const lease = { leaseId: "lease-a", ownerId: SERVICE_ID, workerId: "worker-1", workerSessionId: "session-1",
    workerGeneration: 1, claimedAt: now - 1_000, heartbeatAt: now - 1_000, expiresAt: now + LEASE_MS - 1_000 };
  const retry = { status: "RUNNING", lease, leaseId: "lease-a", ownerId: SERVICE_ID, worker,
    leaseDurationMs: LEASE_MS, now, executionEvidence: false };

  it("returns the identical committed lease, never a new or extended one", () => {
    expect(evaluateAttemptClaim(retry)).toEqual({ ok: true, reclaimed: false, resumed: true, lease });
  });

  it("is idempotent: a replayed reclaim returns the same lease again", () => {
    const first = evaluateAttemptClaim(retry);
    const second = evaluateAttemptClaim({ ...retry, now: now + 5_000 });
    expect(second).toEqual(first);
    expect(second.ok && second.lease.expiresAt).toBe(lease.expiresAt);
  });

  it.each([
    ["a different worker", { worker: { ...worker, workerId: "worker-2" } }],
    ["a different worker session", { worker: { ...worker, sessionId: "session-2" } }],
    ["a different worker generation", { worker: { ...worker, generation: 2 } }],
    ["a different lease ID", { leaseId: "lease-b" }],
    ["a different service owner", { ownerId: "other-service" }],
    ["no worker identity", { worker: undefined }],
    ["recorded execution evidence", { executionEvidence: true }],
    ["unknown execution evidence", { executionEvidence: undefined }],
    ["a legacy lease without worker identity", { lease: { leaseId: "lease-a", ownerId: SERVICE_ID,
      claimedAt: lease.claimedAt, heartbeatAt: lease.heartbeatAt, expiresAt: lease.expiresAt } }],
  ])("refuses %s", (_name, override) => {
    expect(evaluateAttemptClaim({ ...retry, ...override } as any)).toEqual({ ok: false, reason: "attempt-already-leased" });
  });

  it.each(["CANCELED", "COMPLETED", "FAILED", "PENDING"])("refuses a %s Attempt", (status) => {
    expect(evaluateAttemptClaim({ ...retry, status }).ok && evaluateAttemptClaim({ ...retry, status }).resumed).toBeFalsy();
  });

  it("refuses once the original lease expired: the Attempt closes as LOST instead", () => {
    const expired = { ...lease, expiresAt: now };
    expect(factoryAttemptRequiresReplacementOnClaim({ status: "RUNNING", lease: expired, now })).toBe(true);
    expect(expiredFactoryLeaseIdIsReplay({ lease: expired, leaseId: "lease-a", now })).toBe(true);
  });

  describe("execution evidence beyond the claim", () => {
    const runId = "factory-attempt-1";
    const claimEvent = { _id: "event-claim", workflowRunId: "attempt-1", idempotencyKey: `factory-lease:${runId}:lease-a:claimed`,
      _creationTime: lease.claimedAt };
    const run = { _id: "attempt-1", runId, lease };
    const evidence = (seed: Record<string, Row[]>, override: Partial<typeof run> = {}) =>
      factoryLeaseHasExecutionEvidence({ db: memoryDb(seed).db }, { ...run, ...override });

    it("finds none when only the server-authored claim event exists", async () => {
      await expect(evidence({ runEvents: [claimEvent, { _id: "event-dispatch", workflowRunId: "attempt-1",
        idempotencyKey: "dispatch:started", _creationTime: lease.claimedAt - 10 }] })).resolves.toBe(false);
    });

    it("treats a renewal as evidence that the worker received the claim", async () => {
      await expect(evidence({ runEvents: [claimEvent] }, { lease: { ...lease, heartbeatAt: lease.claimedAt + 20_000 } })).resolves.toBe(true);
    });

    it("treats any worker event after the claim as evidence", async () => {
      await expect(evidence({ runEvents: [claimEvent, { _id: "event-executor", workflowRunId: "attempt-1",
        idempotencyKey: `factory:${runId}:executor:1`, _creationTime: lease.claimedAt + 5 }] })).resolves.toBe(true);
    });

    it("treats any artifact after the claim as evidence", async () => {
      await expect(evidence({ runEvents: [claimEvent], runArtifacts: [{ _id: "artifact-1", workflowRunId: "attempt-1",
        idempotencyKey: `factory:${runId}:lease-a:sandbox`, _creationTime: lease.claimedAt + 5 }] })).resolves.toBe(true);
    });

    it("fails closed without a lease", async () => {
      await expect(evidence({ runEvents: [claimEvent] }, { lease: undefined as any })).resolves.toBe(true);
    });
  });
});
