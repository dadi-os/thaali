import type { AgentSessions, TaskStatus } from "../../types/hath";
import type { NasTask } from "../../shared/api/nas";
import { POLL_MS } from "../../shared/lib/ux/poll";

/** The live thing a task holds in Nas, which a view can show. */
export type TaskLiveView =
  | { kind: "browser"; tabId: string }
  | { kind: "terminal"; terminalId: string };

/**
 * The live view of a task: the agent tab a browser run is working in, or a terminal. A finished run, a sleeping terminal and a task
 * that holds nothing have none.
 */
export function taskLiveView(task: NasTask | undefined): TaskLiveView | null {
  if (!task) {
    return null;
  }
  if (task.kind === "browser") {
    return task.status === "working" && task.tab !== undefined ? { kind: "browser", tabId: task.tab } : null;
  }
  return task.status === "asleep" || task.resource === undefined ? null : { kind: "terminal", terminalId: task.resource };
}

/**
 * How often to read the task list again: every {@link POLL_MS} while a browser run is working, because its page changes
 * with no event announcing it, and never while none is (the event stream covers the rest).
 */
export function tasksRefetchInterval(tasks: NasTask[] | undefined): number | false {
  return tasks?.some((task) => task.kind === "browser" && task.status === "working") ? POLL_MS : false;
}

/** A live task the chat rail pins above an agent's thread. */
export type PinnedTask = {
  /** The task's address, such as `task/browser/3`. */
  task: string;
  /** The agent tab a browser run works in, or the terminal id a terminal task holds, in Nas. */
  resource: string;
  /** What the preview's bar says: the address of the page in front in a browser, or a terminal's id and tmux session. */
  caption: string;
};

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

/**
 * The active browser run and terminal among an agent's tasks, for the thread's pin; a finished, idle, asleep or stopped task is not pinned.
 * A browser's caption is the address of the page it works on, as Nas reports it, not what the agent last said it was doing.
 * `sessions.tasks` is most recently active first; a task in `pinned` (what the pin shows now) wins over a newer one,
 * so two awake browsers trading the lead do not swap the preview back and forth.
 */
export function pickLiveTasks(
  sessions: AgentSessions,
  nasTasks: NasTask[],
  pinned: ReadonlySet<string> = new Set(),
): { browser: PinnedTask | null; terminal: PinnedTask | null } {
  const byId = new Map(nasTasks.map((t) => [t.task, t]));
  const best: { browser: PinnedTask | null; terminal: PinnedTask | null } = { browser: null, terminal: null };
  for (const row of sessions.tasks) {
    const nasTask = byId.get(row.id);
    const view = nasTask !== undefined && isActiveTask(nasTask.status) ? taskLiveView(nasTask) : null;
    if (view === null || nasTask === undefined) {
      continue;
    }
    const candidate: PinnedTask =
      view.kind === "browser"
        ? { task: row.id, resource: view.tabId, caption: pageAddress(nasTask.active_url) }
        : { task: row.id, resource: view.terminalId, caption: `${row.id.replace(/^task\//, "")} · ${view.terminalId}` };
    const current = best[view.kind];
    if (current === null || (pinned.has(candidate.task) && !pinned.has(current.task))) {
      best[view.kind] = candidate;
    }
  }
  return best;
}
