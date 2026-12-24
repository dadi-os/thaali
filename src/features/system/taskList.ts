import type { NasTask } from "../../shared/api/nas";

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
