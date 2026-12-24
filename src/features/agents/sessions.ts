import type { AgentSessions, TaskStatus } from "../../types/hath";
import type { NasTask } from "../../shared/api/nas";
import { POLL_MS } from "../../shared/lib/ux/poll";

/**
 * How often to read the task list again: every {@link POLL_MS} while a browser run is working, because its page changes
 * with no event announcing it, and never while none is (the event stream covers the rest).
 */
export function tasksRefetchInterval(tasks: NasTask[] | undefined): number | false {
  return tasks?.some((task) => task.kind === "browser" && task.status === "working") ? POLL_MS : false;
}

/** A page address as the preview's bar shows it: without its scheme and a lone trailing slash. */
export function pageAddress(url: string | undefined): string {
  return (url ?? "").replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").replace(/\/$/, "");
}

/** Whether a task is doing something: working, asking its agent, or paused with Ankur at the controls. A finished run and an idle, asleep or stopped task are not. */
export function isActiveTask(status: TaskStatus): boolean {
  return status === "working" || status === "asking" || status === "paused";
}

/**
 * The helper tasks an agent's popover lists: only the active ones while any is active, else the idle ones, never asleep or
 * stopped; null when there are none of either (the card is then not drawn at all).
 */
export function shownHelperTasks<T>(tasks: T[], statusOf: (task: T) => TaskStatus): { kind: "active" | "idle"; tasks: T[] } | null {
  const active = tasks.filter((task) => isActiveTask(statusOf(task)));
  if (active.length > 0) {
    return { kind: "active", tasks: active };
  }
  const idle = tasks.filter((task) => statusOf(task) === "idle");
  return idle.length > 0 ? { kind: "idle", tasks: idle } : null;
}

/** Which helper kinds an agent is using now. */
export type ToolsInUse = { browser: boolean; terminal: boolean };

/**
 * The tools an agent is using now: a browser when one of its browser tasks is active, a terminal when one of its terminal tasks is
 * (working, asking its agent, or paused with Ankur at the controls); a finished, idle, asleep or stopped task is not use.
 */
export function toolsInUse(sessions: AgentSessions | undefined): ToolsInUse {
  const active = (kind: "browser" | "terminal") => sessions?.tasks.some((task) => task.kind === kind && isActiveTask(task.status)) ?? false;
  return { browser: active("browser"), terminal: active("terminal") };
}
