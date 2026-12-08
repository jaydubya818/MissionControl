import "./support/domainFunctions.fixture";
import { describe, expect, it, vi } from "vitest";
import { claimInternal, renewInternal } from "../factory/attempts";
import { buildAttemptTables, LEASE_MS, type Row } from "./helpers/attemptClaimTables";
import { OccStore } from "./helpers/occStore";

/**
 * Reliability qualification: duplicate-execution protection (at-most-once Attempt execution).
 *
 * The real claimInternal / renewInternal handlers run against an optimistic-concurrency store that forces
 * overlapping transactions (see helpers/occStore.ts). "Executor" below means a caller that was told
 * `claimed: true` with a lease it could use to run the harness; at-most-once means at most one distinct
 * live lease ever exists for an Attempt, and no claim after expiry is ever handed the old execution.
 *
 * Worker admission (factoryWorkerEligibility) is stubbed exactly as in ownLeaseReclaim.test.ts: it keeps only
 * the capacity rule, so these tests cannot pass because of the capacity limiter. Capacity is raised to 8 to
 * prove the lease check alone excludes the second claimant.
 */
vi.mock("../lib/factoryWorkerRuntime", async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    factoryWorkerEligibility: (input: any) => {
      const runtime = input.worker.workerRuntime;
      if (input.activeWorkerLeaseCount >= input.worker.capacity.maxConcurrentRuns) {
        return { eligible: false, reason: "worker-capacity-exhausted" };
      }
      return { eligible: true, workerId: input.worker.workerId, sessionId: runtime.sessionId, generation: runtime.generation };
    },
  };
});

function store(options: { capacity?: number } = {}) {
  const tables = buildAttemptTables();
  if (options.capacity) tables.workspaceHostBindings[0].capacity = { maxConcurrentRuns: options.capacity };
  return new OccStore(tables);
}

const claimArgs = (overrides: Record<string, unknown> = {}) => ({
  workflowRunId: "attempt-1", ownerId: "service-1", leaseDurationMs: LEASE_MS, requiredAttemptPurpose: "IMPLEMENTATION",
  leaseId: "lease-a", workerId: "worker-1", workerSessionId: "session-1", ...overrides,
});
const claim = (s: OccStore, overrides: Record<string, unknown> = {}): Promise<any> =>
  s.transaction<any>((ctx) => (claimInternal as any)._handler(ctx, claimArgs(overrides)));
const renew = (s: OccStore, overrides: Record<string, unknown> = {}): Promise<any> =>
  s.transaction<any>((ctx) => (renewInternal as any)._handler(ctx, {
    workflowRunId: "attempt-1", ownerId: "service-1", leaseDurationMs: LEASE_MS, requiredAttemptPurpose: "IMPLEMENTATION",
    leaseId: "lease-a", workerId: "worker-1", workerSessionId: "session-1", workerGeneration: 1, ...overrides,
  }));

const attempt = (s: OccStore) => s.find("attempt-1")!;
const claimEvents = (s: OccStore) => s.rows("runEvents").filter((event: Row) => String(event.idempotencyKey).startsWith("factory-lease:run-1:"));
const lostEvents = (s: OccStore) => s.rows("runEvents").filter((event: Row) => String(event.idempotencyKey).startsWith("factory-worker-lost:run-1:"));
const winners = (results: any[]) => results.filter((result) => result.claimed === true);

describe("at-most-once Attempt execution under concurrent claims", () => {
  it("forced overlap: of N claimants with distinct lease IDs exactly one holds a lease", async () => {
    const s = store({ capacity: 8 });
    const results = await Promise.all(["lease-a", "lease-b", "lease-c", "lease-d", "lease-e"].map((leaseId) => claim(s, { leaseId })));

    expect(s.conflicts).toBeGreaterThan(0); // the transactions really overlapped and OCC arbitrated
    expect(winners(results)).toHaveLength(1);
    const winner = winners(results)[0];
    expect(attempt(s).lease.leaseId).toBe(winner.lease.leaseId);
    expect(results.filter((result) => result.claimed === false).map((result) => result.reason))
      .toEqual(Array(4).fill("attempt-already-leased"));
    expect(attempt(s).status).toBe("RUNNING");
    expect(claimEvents(s)).toHaveLength(1);
    expect(claimEvents(s)[0].idempotencyKey).toBe(`factory-lease:run-1:${winner.lease.leaseId}:claimed`);
  });

  it("duplicate delivery of the same claim (same lease, worker, session) converges on one lease and one event", async () => {
    const s = store({ capacity: 8 });
    const results = await Promise.all([claim(s), claim(s), claim(s)]);
    expect(s.conflicts).toBeGreaterThan(0);
    const leases = new Set(results.map((result: any) => JSON.stringify(result.lease)));
    expect(results.every((result: any) => result.claimed === true)).toBe(true);
    expect(leases.size).toBe(1); // every caller holds the identical lease; none was extended or replaced
    expect(claimEvents(s)).toHaveLength(1);
  });

  it("a second worker identity can never claim an Attempt bound to another host", async () => {
    const s = store({ capacity: 8 });
    const results = await Promise.all([claim(s), claim(s, { leaseId: "lease-b", workerId: "worker-2", workerSessionId: "session-9" })]);
    expect(results[0]).toMatchObject({ claimed: true });
    expect(results[1]).toEqual({ claimed: false, reason: "worker-identity-mismatch" });
    expect(attempt(s).lease).toMatchObject({ leaseId: "lease-a", workerId: "worker-1" });
  });

  it("a live lease is never handed to another claimant, and the holder's renewal keeps it", async () => {
    const s = store({ capacity: 8 });
    const first = await claim(s);
    const [other, renewed] = await Promise.all([claim(s, { leaseId: "lease-b" }), renew(s)]);
    expect(other).toEqual({ claimed: false, reason: "attempt-already-leased" });
    expect(renewed).toMatchObject({ renewed: true, lease: { leaseId: first.lease.leaseId } });
    expect(attempt(s).lease.leaseId).toBe("lease-a");
  });
});

describe("at-most-once Attempt execution after lease expiry", () => {
  async function expiredWithEvidence(s: OccStore) {
    const first = await claim(s);
    await renew(s); // execution evidence: the worker received the claim and ran
    attempt(s).lease.expiresAt = Date.now() - 1;
    return first;
  }

  it("racing claimants after expiry: nobody receives the old execution; exactly one LOST transition is recorded", async () => {
    const s = store({ capacity: 8 });
    await expiredWithEvidence(s);
    const results = await Promise.all([claim(s, { leaseId: "lease-b" }), claim(s, { leaseId: "lease-c" }), claim(s, { leaseId: "lease-a" })]);

    expect(winners(results)).toHaveLength(0);
    expect(results.some((result: any) => result.reason === "worker-lease-lost-new-attempt-required" && result.disposition === "LOST")).toBe(true);
    expect(results.filter((result: any) => result.reason !== "worker-lease-lost-new-attempt-required")
      .every((result: any) => result.reason === "attempt-not-claimable")).toBe(true);
    expect(attempt(s)).toMatchObject({ status: "FAILED", runtimeDisposition: "LOST" });
    expect(attempt(s).lease).toBeUndefined();
    expect(lostEvents(s)).toHaveLength(1);
    expect(lostEvents(s)[0]).toMatchObject({ eventType: "RUN_FAILED", errorCategory: "FACTORY_WORKER_LOST" });
    // The follow-ups (WorkOrder outcome sync, restart-continuation decision) were each queued exactly once.
    expect(s.scheduled).toHaveLength(2);
    expect(s.scheduled.map((call: any) => call[2]).filter((args: any) => args.eventType === "RUN_FAILED")).toHaveLength(1);
  });

  it("the former holder is fenced: its renewal and a replay of its lease ID are refused after LOST", async () => {
    const s = store({ capacity: 8 });
    await expiredWithEvidence(s);
    expect(await claim(s, { leaseId: "lease-b" })).toMatchObject({ claimed: false, reason: "worker-lease-lost-new-attempt-required" });

    expect(await renew(s)).toEqual({ renewed: false, reason: "attempt-not-running" });
    expect(await claim(s)).toEqual({ claimed: false, reason: "attempt-not-claimable" });
    expect(attempt(s)).toMatchObject({ status: "FAILED", runtimeDisposition: "LOST" });
    expect(attempt(s).lease).toBeUndefined();
  });

  it("a frozen-then-resumed worker cannot revive its expired lease by renewing before anyone claims", async () => {
    const s = store({ capacity: 8 });
    await expiredWithEvidence(s);
    expect(await renew(s)).toEqual({ renewed: false, reason: "lease-expired" });
    expect(attempt(s).lease.expiresAt).toBeLessThan(Date.now());
    expect(attempt(s).status).toBe("RUNNING"); // closure happens on the next claim, never by the zombie itself
    expect(await claim(s, { leaseId: "lease-b" })).toMatchObject({ claimed: false, disposition: "LOST" });
    expect(await renew(s)).toEqual({ renewed: false, reason: "attempt-not-running" });
  });

  it("an expired lease without execution evidence is also closed, never re-granted, to a different lease ID", async () => {
    const s = store({ capacity: 8 });
    await claim(s);
    attempt(s).lease.expiresAt = Date.now() - 1;
    expect(await claim(s, { leaseId: "lease-b" })).toMatchObject({ claimed: false, reason: "worker-lease-lost-new-attempt-required" });
    expect(claimEvents(s)).toHaveLength(1);
  });
});
