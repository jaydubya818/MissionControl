import { describe, expect, it } from "vitest";
import { IdlePollGate, idleMaxMs } from "../idlePollGate";

describe("idle poll gate (#262)", () => {
  it("skips ticks while idle and doubles the delay up to the ceiling", () => {
    const gate = new IdlePollGate(15_000, 60_000);
    let now = 1_000_000;
    expect(gate.due(now)).toBe(true);
    const delays = [1, 2, 3, 4].map(() => gate.record(false, now));
    expect(delays).toEqual([30_000, 60_000, 60_000, 60_000]);
    expect(gate.due(now + 10_000)).toBe(false);
    expect(gate.due(now + 53_000)).toBe(true);
  });

  it("returns to the base interval as soon as there is work", () => {
    const gate = new IdlePollGate(15_000, 60_000);
    gate.record(false, 0); gate.record(false, 0);
    expect(gate.record(true, 0)).toBe(15_000);
    expect(gate.due(8_000)).toBe(true);
  });

  it("wake() makes the next timer tick poll and restarts the backoff", () => {
    const gate = new IdlePollGate(15_000, 60_000);
    gate.record(false, 5_000); gate.record(false, 5_000);
    expect(gate.due(6_000)).toBe(false);
    gate.wake();
    expect(gate.due(6_000)).toBe(true);
    expect(gate.record(false, 6_000)).toBe(30_000);
  });

  it("clamps the configured ceiling", () => {
    expect(idleMaxMs(undefined)).toBe(60_000);
    expect(idleMaxMs("999999999")).toBe(300_000);
    expect(idleMaxMs("10")).toBe(60_000);
    expect(idleMaxMs("45000")).toBe(45_000);
  });
});
