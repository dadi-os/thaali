import { BOX_HOME } from "../../../shared/lib/content/fileLink";
import type { PresenceTarget, WorkToolCall } from "../../../types/hath";

/**
 * Something a line of an agent's work points at that the app can open: one of its browser tabs (the page region), a helper
 * task (its tab in the page region, browser or terminal), a file or folder on the box (the explorer), another agent (its thread),
 * or a public page (outside the app).
 */
export type WorkLink =
  | { kind: "tab"; id: string }
  | { kind: "task"; address: string }
  | { kind: "file"; path: string }
  | { kind: "agent"; agentId: string }
  | { kind: "web"; url: string };

/** Input keys that name another agent, in the tools that address one (`send_message`, `get_agent`, `get_messages`, `get_logs`, the router's send). */
const AGENT_KEYS = ["to", "to_agent_id", "agent_id"];

/** Input keys that name a path on the box. */
const PATH_KEYS = ["path", "file_path"];

const TASK_ADDRESS = /^task\/(browser|terminal)\/[^/\s]+$/;

function fieldsOf(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function text(fields: Record<string, unknown> | null, key: string): string | null {
  const value = fields?.[key];
  return typeof value === "string" && value !== "" ? value : null;
}

/** A tool result's content as fields, when it is a JSON object (a steer answers `{ "tab": … }` or `{ "id": … }`). */
function resultFields(call: Pick<WorkToolCall, "result">): Record<string, unknown> | null {
  if (call.result === null || call.result.is_error) {
    return null;
  }
  try {
    return fieldsOf(JSON.parse(call.result.content));
  } catch {
    return null;
  }
}

/** A terminal task's address from what a tool was given or answered: the address itself, or a bare id. Null for a browser run's address. */
function terminalAddress(id: string): string | null {
  if (TASK_ADDRESS.test(id)) {
    return id.startsWith("task/terminal/") ? id : null;
  }
  return /[/\s]/.test(id) ? null : `task/terminal/${id}`;
}

/**
 * What a tool call points at, read from its input and, for a steer that started something new, its result:
 * `steer_browser` the tab it steered or opened, `steer_terminal` and `stop_task` the terminal task, a path under the dadi home
 * the file, an agent id that `agentIds` knows (never the agent's own, never "ankur") that agent, and `web_fetch` its page.
 * Null when it points at nothing the app can open.
 */
export function callLink(call: Pick<WorkToolCall, "name" | "input" | "result">, agentIds: ReadonlySet<string>, selfId?: string): WorkLink | null {
  const input = fieldsOf(call.input);
  const result = resultFields(call);
  if (call.name === "steer_browser") {
    const tab = text(input, "tab") ?? text(result, "tab");
    return tab === null ? null : { kind: "tab", id: tab };
  }
  if (call.name === "steer_terminal" || call.name === "stop_task") {
    const id = text(input, "id") ?? text(result, "id");
    const address = id === null ? null : terminalAddress(id);
    return address === null ? null : { kind: "task", address };
  }
  if (call.name === "web_fetch") {
    const url = text(input, "url");
    return url !== null && /^https?:\/\//i.test(url) ? { kind: "web", url } : null;
  }
  for (const key of PATH_KEYS) {
    const path = text(input, key);
    if (path !== null && (path === BOX_HOME || path.startsWith(`${BOX_HOME}/`)) && !path.split("/").includes("..")) {
      return { kind: "file", path: path.length > 1 ? path.replace(/\/+$/, "") : path };
    }
  }
  for (const key of AGENT_KEYS) {
    const id = text(input, key);
    if (id !== null && id !== selfId && agentIds.has(id)) {
      return { kind: "agent", agentId: id };
    }
  }
  return null;
}

/** What a thing the agent waits on opens: the other agent's thread, or the helper task's live view. */
export function targetLink(target: PresenceTarget): WorkLink {
  return target.kind === "agent" ? { kind: "agent", agentId: target.agent_id } : { kind: "task", address: target.task };
}
