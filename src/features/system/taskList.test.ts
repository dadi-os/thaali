import { describe, expect, it } from "vitest";
import type { NasTask } from "../../shared/api/nas";
import { filterCounts, listedTasks } from "./taskList";

const task = (id: string, status: NasTask["status"], lastActivity: string, resource?: string, kind: NasTask["kind"] = "browser"): NasTask => ({
  task: `task/${kind}/${id}`,
  kind,
  id,
  owner: "career-manager",
  steered_by: "career-manager",
  purpose: "p",
  status,
  ...(resource === undefined ? {} : { resource }),
  state: "s",
  created_at: "2026-10-28T10:00:00Z",
  last_activity: lastActivity,
});

describe("task list", () => {
  const tasks = [
    task("a", "working", "2026-10-28T10:40:00Z", "1"),
    task("b", "asking", "2026-10-28T10:10:00Z", "2"),
    task("c", "paused", "2026-10-28T10:30:00Z", "3"),
    task("d", "idle", "2026-10-28T10:20:00Z", "t1", "terminal"),
    task("e", "asleep", "2026-10-28T09:00:00Z"),
    task("f", "stopped", "2026-10-28T08:00:00Z"),
    task("g", "finished", "2026-10-28T10:35:00Z", undefined),
  ];

  it("counts a paused task with the working ones, a finished run on its own, and every task but the asleep one under All", () => {
    expect(filterCounts(tasks)).toEqual({ All: 6, Working: 2, Finished: 1, Waiting: 1, Idle: 1, Stopped: 1 });
  });

  it("lists a task waiting on its agent first, then the newest activity", () => {
    expect(listedTasks(tasks, "All").map((t) => t.id)).toEqual(["b", "a", "g", "c", "d", "f"]);
    expect(listedTasks(tasks, "Working").map((t) => t.id)).toEqual(["a", "c"]);
  });
});
