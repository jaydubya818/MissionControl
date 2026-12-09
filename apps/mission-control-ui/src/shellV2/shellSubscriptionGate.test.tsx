import { act, renderHook } from "@testing-library/react";
import { useQuery } from "convex/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useHarnessAnimation } from "../components/schematic/useHarnessAnimation";
import { useNavGroupsWithCounts } from "./useNavGroupsWithCounts";

/**
 * Reliability qualification (Convex resource budget): the two heaviest always-mounted shell subscriptions
 * (analytics.schematicOverview ~2 MB read, analytics.recentHarnessEvents) must stop while the tab is hidden,
 * keep the last result on screen, and resume on visibility. Approvals stay live: an operator-attention
 * signal must never be paused by a gate.
 */
vi.mock("convex/react", () => ({ useQuery: vi.fn() }));
vi.mock("../../../../convex/_generated/api", () => {
  const ref = (name: string) => name;
  return {
    api: {
      analytics: { schematicOverview: ref("analytics:schematicOverview"), recentHarnessEvents: ref("analytics:recentHarnessEvents") },
      tasks: { listAll: ref("tasks:listAll") },
      approvals: { listPending: ref("approvals:listPending") },
    },
  };
});

const project = "project-1" as never;
const stats = { taskCount: 3, turns: 7, skillCount: 0, facts: 0, alertCount: 0, events: 0, traceFiles: 0 };
const groups = [{ id: "g", label: "G", items: [{ id: "i", label: "Turns", view: "execution" }] }] as never;

function setHidden(hidden: boolean) {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event("visibilitychange"));
}

function lastArgsFor(name: string) {
  const calls = vi.mocked(useQuery).mock.calls.filter((call) => (call[0] as unknown) === name);
  return calls[calls.length - 1]?.[1];
}

beforeEach(() => {
  vi.mocked(useQuery).mockReset();
  vi.mocked(useQuery).mockImplementation(((name: string, args: unknown) => {
    if (args === "skip") return undefined;
    if (name === "analytics:schematicOverview") return stats;
    if (name === "analytics:recentHarnessEvents") return [];
    if (name === "tasks:listAll") return [];
    if (name === "approvals:listPending") return [{}, {}];
    return undefined;
  }) as never);
});
afterEach(() => act(() => setHidden(false)));

describe("always-mounted shell subscriptions honour the live-query gate", () => {
  it("pauses schematicOverview while the tab is hidden, keeps the last counts, and resumes", () => {
    const { result } = renderHook(() => useNavGroupsWithCounts(groups, project));
    expect(lastArgsFor("analytics:schematicOverview")).toEqual({ projectId: project });
    expect(result.current[0].items[0].count).toBe(7);

    act(() => setHidden(true));
    expect(lastArgsFor("analytics:schematicOverview")).toBe("skip");
    expect(result.current[0].items[0].count).toBe(7); // last result stays on screen

    act(() => setHidden(false));
    expect(lastArgsFor("analytics:schematicOverview")).toEqual({ projectId: project });
  });

  it("keeps the pending-approvals subscription live while the tab is hidden", () => {
    renderHook(() => useNavGroupsWithCounts(groups, project));
    act(() => setHidden(true));
    expect(lastArgsFor("approvals:listPending")).toMatchObject({ projectId: project });
    expect(lastArgsFor("approvals:listPending")).not.toBe("skip");
  });

  it("pauses recentHarnessEvents while the tab is hidden and resumes with the same arguments", () => {
    renderHook(() => useHarnessAnimation(project));
    expect(lastArgsFor("analytics:recentHarnessEvents")).toEqual({ projectId: project, limit: 10 });
    act(() => setHidden(true));
    expect(lastArgsFor("analytics:recentHarnessEvents")).toBe("skip");
    act(() => setHidden(false));
    expect(lastArgsFor("analytics:recentHarnessEvents")).toEqual({ projectId: project, limit: 10 });
  });

  it("still issues no subscription without a workspace (skip is unchanged)", () => {
    renderHook(() => useNavGroupsWithCounts(groups, null));
    expect(lastArgsFor("analytics:schematicOverview")).toBe("skip");
  });
});
