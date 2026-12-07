import { describe, expect, it } from "vitest";
import { coordinatorTickWasActive, nextCoordinatorTickDelay } from "../coordinatorTickBackoff";

const BASE = 30_000, MAX = 300_000;

describe("coordinator tick backoff (#262)", () => {
  it("doubles the delay on idle ticks up to the ceiling", () => {
    const idle = { decompositions: 0, decompositionErrors: 0, delegations: 0, stuckAlerts: 0, escalations: 0 };
    const delays: number[] = [];
    let delay = BASE;
    for (let i = 0; i < 6; i++) { delay = nextCoordinatorTickDelay(delay, idle, BASE, MAX); delays.push(delay); }
    expect(delays).toEqual([60_000, 120_000, 240_000, 300_000, 300_000, 300_000]);
  });

  it("returns to the base interval as soon as the coordinator acts", () => {
    for (const active of [{ decompositions: 1 }, { delegations: 2 }, { stuckAlerts: 1 }, { escalations: 1 }, { decompositionErrors: 1 }]) {
      expect(coordinatorTickWasActive(active)).toBe(true);
      expect(nextCoordinatorTickDelay(MAX, active, BASE, MAX)).toBe(BASE);
    }
  });

  it("backs off while Convex or the tick fails instead of retrying every 30 s", () => {
    expect(coordinatorTickWasActive({ error: "deployment disabled" })).toBe(false);
    expect(nextCoordinatorTickDelay(BASE, { error: "deployment disabled" }, BASE, MAX)).toBe(60_000);
    expect(nextCoordinatorTickDelay(BASE, undefined, BASE, MAX)).toBe(60_000);
  });

  it("never schedules faster than the base or below one second", () => {
    expect(nextCoordinatorTickDelay(0, { delegations: 1 }, 500, MAX)).toBe(1_000);
    expect(nextCoordinatorTickDelay(5, {}, BASE, 10)).toBe(BASE);
  });
});
