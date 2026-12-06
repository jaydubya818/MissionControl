import { describe, expect, it } from "vitest";
import {
  COORDINATOR_INBOX_LIMIT,
  COORDINATOR_TASK_CAP,
  loadCoordinatorSnapshot,
} from "../lib/coordinatorSnapshot";

function recordingDb(tasks: any[]) {
  const reads: string[] = [];
  return {
    reads,
    db: {
      query(table: string) {
        let index = "none";
        let status: string | undefined;
        const chain = {
          withIndex(name: string, build: (q: any) => unknown) {
            index = name;
            build({ eq: (_field: string, value: string) => { status = value; return {}; } });
            return chain;
          },
          order(_direction: string) { return chain; },
          async take(limit: number) {
            reads.push(`${table}:${index}:${status ?? "*"}:take(${limit})`);
            return tasks.filter((task) => status === undefined || task.status === status).slice(0, limit);
          },
          async collect() {
            reads.push(`${table}:${index}:collect`);
            return [];
          },
        };
        return chain;
      },
    },
  };
}

const TASKS = [
  { _id: "t3", _creationTime: 3, title: "Child", status: "INBOX", type: "CODE_CHANGE", priority: 2,
    parentTaskId: "t1", assigneeIds: [], workOrderId: "wo1", metadata: { large: "x".repeat(64) } },
  { _id: "t2", _creationTime: 2, title: "Running", description: "d", status: "IN_PROGRESS", type: "DOCS",
    priority: 3, assigneeIds: ["a1"], startedAt: 20 },
  { _id: "t1", _creationTime: 1, title: "Parent", status: "INBOX", type: "CODE_CHANGE", priority: 1, assigneeIds: [] },
];

describe("coordinator snapshot (#262)", () => {
  it("reads only the tasks table through the bounded queries and never collects projection tables", async () => {
    const { db, reads } = recordingDb(TASKS);
    await loadCoordinatorSnapshot({ db });
    expect(reads.sort()).toEqual([
      `tasks:by_status:INBOX:take(${COORDINATOR_INBOX_LIMIT})`,
      `tasks:none:*:take(${COORDINATOR_TASK_CAP})`,
    ]);
  });

  it("returns exactly the raw fields the coordinator tick consumes, without undefined values", async () => {
    const { db } = recordingDb(TASKS);
    const snapshot = await loadCoordinatorSnapshot({ db });
    expect(snapshot.inboxTasks.map((task) => task._id)).toEqual(["t3", "t1"]);
    expect(snapshot.allTasks).toEqual([
      { _id: "t3", _creationTime: 3, title: "Child", type: "CODE_CHANGE", status: "INBOX", priority: 2,
        parentTaskId: "t1", assigneeIds: [] },
      { _id: "t2", _creationTime: 2, title: "Running", description: "d", type: "DOCS", status: "IN_PROGRESS",
        priority: 3, assigneeIds: ["a1"], startedAt: 20 },
      { _id: "t1", _creationTime: 1, title: "Parent", type: "CODE_CHANGE", status: "INBOX", priority: 1, assigneeIds: [] },
    ]);
    for (const task of snapshot.allTasks) {
      expect(Object.values(task)).not.toContain(undefined);
    }
  });
});
