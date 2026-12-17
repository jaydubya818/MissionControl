import { describe, expect, it } from "vitest";
import { OperationalErrorLog, PollHealthTracker, classifyError, pollStaleAfterMs, safeIdentifier } from "../workerPollHealth.js";

const SECRET = "SYNTHETIC-SECRET-7f3a9c-not-a-real-credential";

describe("PollHealthTracker", () => {
  it("distinguishes started, failed, skipped, degraded and succeeded polls and keeps code-only history", () => {
    let now = 1_000;
    const tracker = new PollHealthTracker(10_000, () => now);
    expect(tracker.snapshot()).toMatchObject({ freshness: "NEVER_SUCCEEDED", consecutiveFailures: 0, currentError: null });
    tracker.started();
    tracker.failed("DISCOVERY", classifyError(new Error(`fetch failed ${SECRET}`)));
    expect(tracker.snapshot()).toMatchObject({ lastStartedAt: 1_000, lastFailedAt: 1_000, freshness: "FAILING",
      currentError: { at: 1_000, stage: "DISCOVERY", code: "TRANSPORT_FAILED", denialCode: null } });
    now = 2_000;
    tracker.skipped("SHARED_SLOT_UNAVAILABLE");
    expect(tracker.snapshot()).toMatchObject({ lastSkippedAt: 2_000, lastSkipCode: "SHARED_SLOT_UNAVAILABLE", consecutiveFailures: 1, freshness: "FAILING" });
    now = 3_000;
    tracker.degraded("RECONCILIATION_UNRESOLVED");
    // Communication completed, but this is not recovery: the current error and failure streak stay.
    expect(tracker.snapshot()).toMatchObject({ lastCommunicatedAt: 3_000, lastDegradedAt: 3_000, lastSucceededAt: null,
      consecutiveFailures: 1, currentDegradation: "RECONCILIATION_UNRESOLVED", freshness: "FAILING", currentError: { code: "TRANSPORT_FAILED" } });
    now = 4_000;
    tracker.succeeded();
    expect(tracker.snapshot()).toMatchObject({ lastSucceededAt: 4_000, lastCommunicatedAt: 4_000, consecutiveFailures: 0, totalFailures: 1,
      currentError: null, currentDegradation: null, freshness: "FRESH",
      lastFailure: { at: 1_000, stage: "DISCOVERY", code: "TRANSPORT_FAILED", denialCode: null } });
    now = 5_000;
    tracker.degraded("CLEANUP_INCOMPLETE");
    expect(tracker.snapshot()).toMatchObject({ freshness: "DEGRADED", lastSucceededAt: 4_000, currentDegradation: "CLEANUP_INCOMPLETE" });
    now = 6_000;
    tracker.succeeded();
    now = 16_001;
    expect(tracker.snapshot().freshness).toBe("STALE");
    expect(JSON.stringify(tracker.snapshot())).not.toContain(SECRET);
  });

  it("derives staleness from the idle ceiling, base interval and the signed-request budget", () => {
    expect(pollStaleAfterMs(15_000, 60_000)).toBe(135_000);
  });

  it("classifies errors into a closed set and only passes known denial codes", () => {
    expect(classifyError(new Error("Service command denied (signature-invalid)."))).toEqual({ code: "SERVICE_COMMAND_DENIED", denialCode: "signature-invalid" });
    expect(classifyError(new Error("Service command denied (made-up-reason)."))).toEqual({ code: "SERVICE_COMMAND_DENIED", denialCode: null });
    expect(classifyError(new Error(`Service command denied (${SECRET}).`))).toEqual({ code: "UNCLASSIFIED", denialCode: null });
    expect(classifyError(new Error("socket hang up"))).toEqual({ code: "TRANSPORT_FAILED", denialCode: null });
    expect(classifyError(`password=${SECRET}`)).toEqual({ code: "UNCLASSIFIED", denialCode: null });
    expect(classifyError(undefined)).toEqual({ code: "UNCLASSIFIED", denialCode: null });
  });

  it("accepts only short identifier-shaped subjects", () => {
    expect(safeIdentifier("workflow-run-1")).toBe("workflow-run-1");
    expect(safeIdentifier("has space")).toBeNull();
    expect(safeIdentifier("x".repeat(129))).toBeNull();
    expect(safeIdentifier({ id: 1 })).toBeNull();
  });

  it("records operational errors per category as codes without clearing", () => {
    const log = new OperationalErrorLog<"run" | "dispatch", "A" | "B">(["run", "dispatch"] as const, () => 5);
    log.record("run", "A", "run-1");
    log.record("run", "B", `bad id ${SECRET}`);
    expect(log.snapshot()).toEqual({ run: { code: "B", at: 5, count: 2, subjectId: null }, dispatch: null });
  });
});
