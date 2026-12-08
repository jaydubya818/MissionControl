import { PENDING_APPROVALS_LIMIT } from "../lib/approvalCount";
import { useQuery } from "convex/react";
import { useGatedQuery } from "../hooks/useGatedQuery";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { NavGroup } from "./navConfig";
import { navCountForView } from "./navCounts";

/** Attach live counts to nav items (waku-agent sidebar pattern). */
export function useNavGroupsWithCounts(
  groups: NavGroup[],
  projectId?: Id<"projects"> | null
): NavGroup[] {
  // schematicOverview scans runs/activities/toolCalls/tasks/graph nodes (~2 MB read) and is mounted for
  // the whole session. The counts are decorative, so gate it like tasks.listAll: paused while the tab is
  // hidden or idle, last value kept on screen, resumed on the next input. Pages that render the overview
  // themselves (FactorySchematicOverview, FactoryOpsView) keep their own live subscription.
  const stats = useGatedQuery(
    api.analytics.schematicOverview,
    projectId ? { projectId } : "skip"
  );
  const tasks = useGatedQuery(
    api.tasks.listAll,
    projectId ? { projectId } : "skip"
  );
  const approvals = useQuery(
    api.approvals.listPending,
    projectId ? { projectId, limit: PENDING_APPROVALS_LIMIT } : "skip"
  );

  if (!stats) return groups;

  const taskCount = tasks?.length ?? stats.taskCount ?? 0;
  const approvalCount = approvals?.length ?? 0;

  return groups.map((group) => ({
    ...group,
    items: group.items.map((item) => ({
      ...item,
      count: navCountForView(item.view as string, stats, taskCount, approvalCount),
    })),
  }));
}
