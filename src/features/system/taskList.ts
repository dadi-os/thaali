import type { NasTask } from "../../shared/api/nas";
import type { NasWebTree } from "../../types/nas";
import { agentTabGroups } from "../web/tree";

/** What the live browsing tree and the task list say together about the agents' browsing: how many agent tabs are open (they close an hour after their last use) and how many of them a helper is working in now. */
export function browsing(tree: NasWebTree, tasks: NasTask[]): { tabs: number; working: number } {
  const tabs = agentTabGroups(tree).flatMap((group) => group.tabs);
  const running = new Set(tasks.filter((task) => task.kind === "browser" && task.status === "working" && task.tab !== undefined).map((task) => task.tab));
  return { tabs: tabs.length, working: tabs.filter((tab) => running.has(tab.id)).length };
}

/** The filters over the task list, in the order their chips are drawn. */
export const TASK_FILTERS = ["All", "Working", "Finished", "Waiting", "Idle", "Stopped"] as const;

/** One of {@link TASK_FILTERS}. */
export type TaskFilter = (typeof TASK_FILTERS)[number];

/** The status each filter other than All keeps. A browser run is only ever working or finished; a paused task is a terminal its owner is driving, listed with the working ones, and waiting, idle and stopped are terminals' alone. */
const KEEPS: Record<Exclude<TaskFilter, "All">, readonly NasTask["status"][]> = {
  Working: ["working", "paused"],
  Finished: ["finished"],
  Waiting: ["asking"],
  Idle: ["idle"],
  Stopped: ["stopped"],
};

/** Whether a filter keeps a task; an asleep task is never listed, not even under All. */
export function keeps(filter: TaskFilter, task: NasTask): boolean {
  return task.status !== "asleep" && (filter === "All" || KEEPS[filter].includes(task.status));
}

/** How many tasks each filter keeps. */
export function filterCounts(tasks: NasTask[]): Record<TaskFilter, number> {
  return Object.fromEntries(TASK_FILTERS.map((filter) => [filter, tasks.filter((task) => keeps(filter, task)).length])) as Record<TaskFilter, number>;
}

/** The tasks a filter keeps, those waiting on their agent first and then the newest activity first. */
export function listedTasks(tasks: NasTask[], filter: TaskFilter): NasTask[] {
  return tasks
    .filter((task) => keeps(filter, task))
    .sort((a, b) => Number(b.status === "asking") - Number(a.status === "asking") || Date.parse(b.last_activity) - Date.parse(a.last_activity));
}

/** The tasks a tile's task region shows, and what the header should call them. */
export type TileTasks = {
  /** The header over the list, naming which tasks it counts. */
  title: "Active tasks" | "Idle tasks" | "Finished runs" | "Stopped tasks";
  /** The tasks to list, in the order they should be drawn. */
  tasks: NasTask[];
};

/**
 * The tasks a tile shows: the active ones (working, asking, paused) when any exist; otherwise the idle ones; otherwise the
 * finished browser runs; otherwise the stopped ones. Asleep tasks are never shown. Working comes before asking in the active list.
 */
export function tileTasks(tasks: NasTask[]): TileTasks {
  const active = tasks.filter((task) => task.status === "working" || task.status === "paused" || task.status === "asking");
  if (active.length > 0) {
    return { title: "Active tasks", tasks: active.sort((a, b) => Number(a.status === "asking") - Number(b.status === "asking")) };
  }
  const idle = tasks.filter((task) => task.status === "idle");
  if (idle.length > 0) {
    return { title: "Idle tasks", tasks: idle };
  }
  const finished = tasks.filter((task) => task.status === "finished").sort((a, b) => Date.parse(b.last_activity) - Date.parse(a.last_activity));
  if (finished.length > 0) {
    return { title: "Finished runs", tasks: finished };
  }
  return { title: "Stopped tasks", tasks: tasks.filter((task) => task.status === "stopped") };
}
