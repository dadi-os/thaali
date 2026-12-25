import type { AgentSessions, TaskStatus } from "../../types/hath";
import type { NasTask } from "../../shared/api/nas";
import type { NasWebTree } from "../../types/nas";
import { POLL_MS } from "../../shared/lib/ux/poll";
import { formatAge } from "../../shared/lib/ux/time";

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

/** Whether a task is doing something: working or asking its agent. A finished run and an idle, asleep or stopped task are not. */
export function isActiveTask(status: TaskStatus): boolean {
  return status === "working" || status === "asking";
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

/** An agent's use of one helper kind: `now` while a task of it is active, else when one last did anything (epoch ms), or null when it has none. */
export type ToolUse = "now" | number | null;

/** An agent's use of each helper kind. */
export type ToolsInUse = { browser: ToolUse; terminal: ToolUse };

/** How long after its last activity a helper still counts as recently used, in ms. */
export const RECENT_USE_MS = 60 * 60_000;

/**
 * An agent's use of the browser and the terminal: `now` while one of its tasks of that kind is working or asking its agent, else the
 * latest `last_activity` among them whatever became of them (Nas keeps a finished task for a day). Whether that is still recent
 * depends on the clock, so {@link shownUse} decides it when it is drawn.
 */
export function toolsInUse(sessions: AgentSessions | undefined): ToolsInUse {
  const use = (kind: "browser" | "terminal"): ToolUse => {
    const tasks = sessions?.tasks.filter((task) => task.kind === kind) ?? [];
    if (tasks.some((task) => isActiveTask(task.status))) {
      return "now";
    }
    const times = tasks.map((task) => Date.parse(task.last_activity)).filter((at) => !Number.isNaN(at));
    return times.length === 0 ? null : Math.max(...times);
  };
  return { browser: use("browser"), terminal: use("terminal") };
}

/** How a use shows at `now`: `now` while active, `recent` until {@link RECENT_USE_MS} after the last activity, then null. */
export function shownUse(use: ToolUse, now: number): "now" | "recent" | null {
  if (use === "now") {
    return "now";
  }
  return use !== null && now - use < RECENT_USE_MS ? "recent" : null;
}

/**
 * One browser tab or terminal an agent holds, as the status pill and its open card show it. A browser is one of the agent's own
 * tabs in Nas's browsing tree (active while a helper run works in it); a terminal is one of its terminal tasks (active while
 * working, asking its agent or paused with Ankur at the controls).
 */
export type AgentTool = {
  /** Stable across updates: `tab:<tab id>` or the terminal task's address. */
  key: string;
  kind: "browser" | "terminal";
  /** The tab's title, or what the terminal is for. */
  name: string;
  /** Where it is: the tab's host, or the terminal's directory and command. Empty when unknown. */
  detail: string;
  /** Working now; otherwise it is idle (open, with nothing running in it). */
  active: boolean;
  /** The task's status for a terminal; a tab is `working` or `idle`. */
  status: TaskStatus;
  /** ISO time of the last steer as far as it is known: the tab's `last_used_at`, the terminal task's `last_activity`. */
  at: string;
  /** What a press opens: the tab in the page region, or the terminal's modal by its task address. */
  target: { kind: "tab"; id: string } | { kind: "task"; address: string };
};

/**
 * Every browser tab and terminal `agentId` holds that is active or idle, most recently steered first. Tabs come from Nas's
 * browsing tree (the tabs of the agent's own workspace; none while the tree is not read), terminals from Hath's
 * `sessions.tasks`. A closed or expired tab is no longer in the tree and an asleep, stopped or finished task is left out, so
 * both simply leave. Ties keep the tab before the terminal, then the order given.
 */
export function agentTools(agentId: string, sessions: AgentSessions | undefined, tree: NasWebTree | undefined): AgentTool[] {
  const workspaces = new Set((tree?.workspaces ?? []).filter((workspace) => workspace.owner?.agent_id === agentId).map((workspace) => workspace.id));
  const tabs: AgentTool[] = (tree?.tabs ?? [])
    .filter((tab) => workspaces.has(tab.workspace_id) && tab.where === "box")
    .map((tab) => ({
      key: `tab:${tab.id}`,
      kind: "browser",
      name: tab.title.trim() === "" ? (tab.domain ?? "Blank page") : tab.title.trim(),
      detail: tab.domain ?? "",
      active: tab.driving !== undefined,
      status: tab.driving !== undefined ? "working" : "idle",
      at: tab.last_used_at,
      target: { kind: "tab", id: tab.id },
    }));
  const terminals: AgentTool[] = (sessions?.tasks ?? [])
    .filter((task) => task.kind === "terminal" && (isActiveTask(task.status) || task.status === "idle"))
    .map((task) => ({
      key: task.id,
      kind: "terminal",
      name: task.purpose.replace(/\s+/g, " ").trim() || "Terminal",
      detail: task.current,
      active: isActiveTask(task.status),
      status: task.status,
      at: task.last_activity,
      target: { kind: "task", address: task.id },
    }));
  const time = (tool: AgentTool) => {
    const at = Date.parse(tool.at);
    return Number.isNaN(at) ? 0 : at;
  };
  return [...tabs, ...terminals].sort((a, b) => time(b) - time(a));
}

/** The most icons the pill's stack draws; the rest are a count. */
export const TOOL_STACK_CAP = 4;

/**
 * The pill's stack of `tools` (already most recent first): the first `cap` as icons, front first, and how many more there are.
 * When exactly one would be left over it is drawn instead of a "+1", which would take as much room.
 */
export function toolStack(tools: AgentTool[], cap = TOOL_STACK_CAP): { shown: AgentTool[]; more: number } {
  const count = tools.length === cap + 1 ? cap + 1 : Math.min(tools.length, cap);
  return { shown: tools.slice(0, count), more: tools.length - count };
}

/** A tool's state in a few words, as its tooltip and its row say it: "working", "waiting on its agent", or "idle" with how long since it was last used. */
export function toolStateWords(tool: AgentTool, now: number): string {
  if (tool.status === "asking") {
    return "waiting on its agent";
  }
  return tool.active ? "working" : `idle · ${formatAge(tool.at, now)}`;
}
