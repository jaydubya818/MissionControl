import { describe, expect, it } from "vitest";
import { RUNTIME_CHECK_OK_MS, createRuntimeCheckLoop, nextRuntimeCheckDelayMs } from "./runtimeCheckLoop";

function harness(results: boolean[]) {
  let hidden = false;
  let now = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  let visibility: (() => void) | undefined;
  const checks: number[] = [];
  const loop = createRuntimeCheckLoop({
    check: async () => { checks.push(now); return results.length > 1 ? results.shift()! : results[0]; },
    isHidden: () => hidden,
    onVisibilityChange: (listener) => { visibility = listener; return () => { visibility = undefined; }; },
    setTimer: (fn, ms) => { timers.set(nextId, { at: now + ms, fn }); return nextId++; },
    clearTimer: (id) => { timers.delete(id as number); },
  });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const advance = async (ms: number) => {
    const target = now + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, t]) => t.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]); now = due[1].at; due[1].fn(); await settle();
    }
    now = target;
  };
  const setHidden = async (value: boolean) => { hidden = value; visibility?.(); await settle(); };
  return { loop, checks, advance, setHidden, settle, timers: () => timers.size, hasListener: () => visibility !== undefined };
}

describe("runtime contract check loop", () => {
  it("checks once at start, then every 60 s while visible (was 10 s)", async () => {
    const h = harness([true]);
    h.loop.start(); await h.settle();
    await h.advance(RUNTIME_CHECK_OK_MS * 3);
    expect(h.checks).toEqual([0, 60_000, 120_000, 180_000]);
    h.loop.stop();
  });

  it("makes no checks while the tab is hidden and checks immediately when it returns", async () => {
    const h = harness([true]);
    h.loop.start(); await h.settle();
    await h.setHidden(true);
    expect(h.timers()).toBe(0);
    await h.advance(60 * 60_000);
    expect(h.checks).toEqual([0]);
    await h.setHidden(false);
    expect(h.checks).toHaveLength(2);
    expect(h.checks[1]).toBe(60 * 60_000);
    await h.advance(RUNTIME_CHECK_OK_MS);
    expect(h.checks).toHaveLength(3);
    h.loop.stop();
  });

  it("a check that finishes after the tab was hidden does not schedule another", async () => {
    const h = harness([true]);
    h.loop.start();
    await h.setHidden(true); // hidden while the first check is in flight
    await h.settle();
    expect(h.timers()).toBe(0);
    h.loop.stop();
  });

  it("keeps the fast retry cadence while the backend is failing: 1 s, then 5 s after three failures", async () => {
    const h = harness([false, false, false, false, true]);
    h.loop.start(); await h.settle();
    await h.advance(1_000); await h.advance(1_000); // failures 2 and 3
    await h.advance(5_000);
    expect(h.checks).toEqual([0, 1_000, 2_000, 7_000]);
    await h.advance(5_000);
    expect(h.checks[4]).toBe(12_000);
    h.loop.stop();
  });

  it("stop cancels the timer and removes the visibility listener", async () => {
    const h = harness([true]);
    h.loop.start(); await h.settle();
    h.loop.stop();
    expect(h.timers()).toBe(0);
    expect(h.hasListener()).toBe(false);
    await h.advance(10 * 60_000);
    expect(h.checks).toEqual([0]);
  });

  it("delay function", () => {
    expect([0, 1, 2, 3, 9].map(nextRuntimeCheckDelayMs)).toEqual([60_000, 1_000, 1_000, 5_000, 5_000]);
  });
});
