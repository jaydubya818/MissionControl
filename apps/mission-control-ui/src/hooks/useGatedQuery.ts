import { useRef, useSyncExternalStore } from "react";
import { useQuery } from "convex/react";
import type { FunctionReference } from "convex/server";

/**
 * Live Convex subscriptions only while an operator is actually using the page (MissionControl #262).
 *
 * A WorkOrders page left open re-ran `workOrders.get` (~2.5 MB) and `workOrders.readiness` (~1.7 MB) on every
 * run heartbeat for days: 15 GB of database I/O on an unattended qualification deployment. Heavy views use
 * `useGatedQuery`: the subscription is dropped when the tab is hidden or there has been no input for
 * IDLE_MS, the last result stays on screen, and the subscription resumes on the next input or focus.
 */
export const LIVE_QUERY_IDLE_MS = 5 * 60_000;
const INPUT_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart", "focus"] as const;

type Clock = { now: () => number; setTimeout: (fn: () => void, ms: number) => unknown; clearTimeout: (id: unknown) => void };
type Doc = { hidden: boolean; addEventListener: Document["addEventListener"]; removeEventListener: Document["removeEventListener"] };

/** Exported for tests; the app uses the default instance. */
export function createLiveQueryActivity(doc: Doc | null, win: { addEventListener: Window["addEventListener"]; removeEventListener: Window["removeEventListener"] } | null,
  idleMs = LIVE_QUERY_IDLE_MS, clock: Clock = { now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id as never) }) {
  let active = !doc?.hidden;
  let timer: unknown = null;
  const listeners = new Set<() => void>();
  const set = (next: boolean) => { if (next !== active) { active = next; listeners.forEach((listener) => listener()); } };
  const arm = () => {
    if (timer !== null) clock.clearTimeout(timer);
    timer = clock.setTimeout(() => { timer = null; set(false); }, idleMs);
  };
  const onInput = () => { if (doc?.hidden) return; set(true); arm(); };
  const onVisibility = () => { if (doc?.hidden) { if (timer !== null) clock.clearTimeout(timer); timer = null; set(false); } else onInput(); };
  let attached = false;
  const attach = () => {
    if (attached || !doc || !win) return;
    attached = true;
    doc.addEventListener("visibilitychange", onVisibility);
    for (const name of INPUT_EVENTS) win.addEventListener(name, onInput, { passive: true, capture: true });
    if (active) arm();
  };
  const detach = () => {
    if (!attached || !doc || !win) return;
    attached = false;
    doc.removeEventListener("visibilitychange", onVisibility);
    for (const name of INPUT_EVENTS) win.removeEventListener(name, onInput, { capture: true });
    if (timer !== null) clock.clearTimeout(timer);
    timer = null;
  };
  return {
    getSnapshot: () => active,
    subscribe(listener: () => void) {
      listeners.add(listener);
      attach();
      return () => { listeners.delete(listener); if (listeners.size === 0) detach(); };
    },
  };
}

const defaultActivity = createLiveQueryActivity(
  typeof document === "undefined" ? null : document,
  typeof window === "undefined" ? null : window,
);

export function useLiveQueriesActive(): boolean {
  return useSyncExternalStore(defaultActivity.subscribe, defaultActivity.getSnapshot, () => true);
}

/**
 * Drop-in for `useQuery` on heavy subscriptions. While paused, or while resubscribing, returns the last result
 * for the same arguments, so the view does not flash to a loading state. "skip" behaves exactly like useQuery.
 */
export function useGatedQuery<Query extends FunctionReference<"query">>(query: Query, args: Query["_args"] | "skip"): Query["_returnType"] | undefined {
  const active = useLiveQueriesActive();
  const key = args === "skip" ? null : JSON.stringify(args);
  const value = useQuery(query, (active && args !== "skip" ? args : "skip") as never) as Query["_returnType"] | undefined;
  const last = useRef<{ key: string | null; value: Query["_returnType"] | undefined }>({ key: null, value: undefined });
  if (key !== null && value !== undefined) last.current = { key, value };
  if (key === null) return undefined;
  return value !== undefined ? value : last.current.key === key ? last.current.value : undefined;
}
