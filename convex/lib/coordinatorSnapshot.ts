/**
 * Projection-free task snapshot for the orchestration-server coordinator tick (MissionControl #262).
 *
 * The tick only reads raw task fields. tasks.listByStatus and tasks.listAll without a projectId attach
 * governance projections by collecting every workOrder, mission and workflowRun, and the tick called both,
 * so each tick read those three tables twice in full. This snapshot reads the tasks table only, with the
 * same bounds those queries used.
 */
import type { Doc } from "../_generated/dataModel";

export const COORDINATOR_INBOX_LIMIT = 100;
export const COORDINATOR_TASK_CAP = 3000;

export function toCoordinatorTask(task: Doc<"tasks">) {
  const fields = {
    _id: task._id,
    _creationTime: task._creationTime,
    title: task.title,
    description: task.description,
    type: task.type,
    status: task.status,
    priority: task.priority,
    parentTaskId: task.parentTaskId,
    assigneeIds: task.assigneeIds,
    startedAt: task.startedAt,
  };
  // Convex return values cannot carry undefined fields.
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined)
  ) as Partial<typeof fields> & Pick<typeof fields, "_id" | "title" | "status">;
}

export async function loadCoordinatorSnapshot(ctx: { db: any }) {
  const [inboxTasks, allTasks] = await Promise.all([
    ctx.db
      .query("tasks")
      .withIndex("by_status", (query: any) => query.eq("status", "INBOX"))
      .order("desc")
      .take(COORDINATOR_INBOX_LIMIT),
    ctx.db.query("tasks").order("desc").take(COORDINATOR_TASK_CAP),
  ]);
  return {
    inboxTasks: (inboxTasks as Doc<"tasks">[]).map(toCoordinatorTask),
    allTasks: (allTasks as Doc<"tasks">[]).map(toCoordinatorTask),
  };
}
