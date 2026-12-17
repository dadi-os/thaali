import { describe, expect, it } from "vitest";
import type { NasTask } from "../../shared/api/nas";
import { webTree } from "../../dev/fixtures/web";
import { browsing, filterCounts, listedTasks, tileTasks } from "./taskList";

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

  it("shows only active tasks on the tile while any exist, working before asking", () => {
    const shown = tileTasks(tasks);
    expect(shown.title).toBe("Active tasks");
    expect(shown.tasks.map((t) => t.id).sort()).toEqual(["a", "b", "c"]);
    expect(shown.tasks[shown.tasks.length - 1]!.status).toBe("asking");
  });

  it("shows only idle tasks when none are active, then stopped ones, and never an asleep one", () => {
    expect(listedTasks(tasks, "Finished").map((t) => t.id)).toEqual(["g"]);
    const quiet = tasks.filter((t) => ["idle", "asleep", "stopped"].includes(t.status));
    expect(tileTasks(quiet).title).toBe("Idle tasks");
    expect(tileTasks(quiet).tasks.map((t) => t.id)).toEqual(["d"]);
    const sleeping = tasks.filter((t) => t.status === "stopped" || t.status === "asleep").reverse();
    expect(tileTasks(sleeping).title).toBe("Stopped tasks");
    expect(tileTasks(sleeping).tasks.map((t) => t.id)).toEqual(["f"]);
    expect(tileTasks(tasks.filter((t) => t.status === "asleep")).tasks).toEqual([]);
  });

  it("lists finished browser runs when nothing is active or idle, newest first", () => {
    const done = [task("h", "finished", "2026-10-28T09:00:00Z"), task("g", "finished", "2026-10-28T10:35:00Z"), task("f", "stopped", "2026-10-28T08:00:00Z")];
    expect(tileTasks(done)).toMatchObject({ title: "Finished runs" });
    expect(tileTasks(done).tasks.map((t) => t.id)).toEqual(["g", "h"]);
  });

  it("counts the agents' open tabs from the live tree and the ones a working run is in from the task list", () => {
    const tree = webTree("normal");
    const tabs = tree.tabs.filter((tab) => tree.workspaces.some((w) => w.id === tab.workspace_id && w.owner !== undefined && w.live === true));
    expect(browsing(tree, []).tabs).toBe(tabs.length);
    expect(browsing(tree, []).working).toBe(0);
    const run = { ...task("x", "working", "2026-10-28T10:40:00Z"), tab: tabs[0]!.id };
    expect(browsing(tree, [run]).working).toBe(1);
    expect(browsing(tree, [{ ...run, status: "finished" }]).working).toBe(0);
    expect(browsing(webTree("web-no-agents"), [])).toEqual({ tabs: 0, working: 0 });
  });
});
