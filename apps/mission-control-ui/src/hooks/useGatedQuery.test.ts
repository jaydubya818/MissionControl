import { describe, expect, it } from "vitest";
import { createLiveQueryActivity } from "./useGatedQuery";

function harness(idleMs = 1_000) {
  const docListeners = new Map<string, () => void>();
  const winListeners = new Map<string, () => void>();
  const doc = { hidden: false,
    addEventListener: (name: string, fn: () => void) => { docListeners.set(name, fn); },
    removeEventListener: (name: string) => { docListeners.delete(name); } } as never;
  const win = { addEventListener: (name: string, fn: () => void) => { winListeners.set(name, fn); },
    removeEventListener: (name: string) => { winListeners.delete(name); } } as never;
  let now = 0; const timers = new Map<number, { at: number; fn: () => void }>(); let next = 1;
  const clock = { now: () => now, setTimeout: (fn: () => void, ms: number) => { timers.set(next, { at: now + ms, fn }); return next++; },
    clearTimeout: (id: unknown) => { timers.delete(id as number); } };
  const advance = (ms: number) => { now += ms; for (const [id, t] of [...timers]) if (t.at <= now) { timers.delete(id); t.fn(); } };
  const activity = createLiveQueryActivity(doc, win, idleMs, clock);
  return { activity, advance, doc: doc as { hidden: boolean }, fire: (name: string) => (docListeners.get(name) ?? winListeners.get(name))?.(), docListeners, winListeners };
}

describe("live query activity gate (#262)", () => {
  it("pauses after the idle window and resumes on input", () => {
    const h = harness(); const changes: boolean[] = [];
    const stop = h.activity.subscribe(() => changes.push(h.activity.getSnapshot()));
    expect(h.activity.getSnapshot()).toBe(true);
    h.advance(999); expect(h.activity.getSnapshot()).toBe(true);
    h.advance(1); expect(h.activity.getSnapshot()).toBe(false);
    h.fire("pointerdown"); expect(h.activity.getSnapshot()).toBe(true);
    expect(changes).toEqual([false, true]);
    stop();
  });

  it("input keeps the subscription live", () => {
    const h = harness(); h.activity.subscribe(() => {});
    for (let i = 0; i < 5; i++) { h.advance(900); h.fire("keydown"); }
    expect(h.activity.getSnapshot()).toBe(true);
  });

  it("pauses immediately when the tab is hidden and ignores input until it is visible", () => {
    const h = harness(); h.activity.subscribe(() => {});
    h.doc.hidden = true; h.fire("visibilitychange");
    expect(h.activity.getSnapshot()).toBe(false);
    h.fire("wheel"); expect(h.activity.getSnapshot()).toBe(false);
    h.doc.hidden = false; h.fire("visibilitychange");
    expect(h.activity.getSnapshot()).toBe(true);
  });

  it("removes every listener when the last subscriber leaves", () => {
    const h = harness(); const stop = h.activity.subscribe(() => {});
    expect(h.docListeners.size + h.winListeners.size).toBeGreaterThan(0);
    stop();
    expect(h.docListeners.size + h.winListeners.size).toBe(0);
  });
});
