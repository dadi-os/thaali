import type { AgentPresence } from "../../types/hath";
import type { Conversation } from "../../contexts/chat";
import type { PresenceMap } from "../../contexts/presence";

/** Whether an agent belongs in Now: it works or waits, or holds replies Ankur has not read. */
export function isNow(presence: AgentPresence | undefined, unread: number): boolean {
  return presence?.state === "working" || presence?.state === "waiting" || unread > 0;
}

/** Now's order: working, then waiting, then the rest that are there for their unread replies. */
function rank(presence: AgentPresence | undefined): number {
  return presence?.state === "working" ? 0 : presence?.state === "waiting" ? 1 : 2;
}

/**
 * A Now tile's one line under the name. The rail knows three states: working shows Hath's activity (`Reading
 * gradescope.com`), else `Working`; waiting shows `Waiting` (never what it waits on); anything else is idle (a stopped agent
 * included), which says `N unread` for an agent that is in Now only for its replies. A working or waiting agent's state wins
 * over its unread count. Never the agent's thought: that is the popover's.
 */
export function nowLine(presence: AgentPresence | undefined, unread: number): string {
  switch (presence?.state) {
    case "working":
      return presence.activity ?? "Working";
    case "waiting":
      return "Waiting";
    default:
      return unread > 0 ? `${unread} unread` : "";
  }
}

/** Everything a tile says, for a screen reader: the name, the line, and its unread replies when the line does not already say so. */
export function nowWords(name: string, presence: AgentPresence | undefined, unread: number): string {
  const line = nowLine(presence, unread);
  const state = presence?.state;
  const parts = [name, line];
  if (state === "working" && line !== "Working") {
    parts.splice(1, 0, "working");
  }
  if ((state === "working" || state === "waiting") && unread > 0) {
    parts.push(`${unread} unread`);
  }
  return parts.join(", ");
}

/** The rail's conversations split into Now (working, waiting, then unread; by name within each) and the rest, newest first as given. No agent is in both. */
export function splitNow<T extends Pick<Conversation, "agent_id" | "agent_name">>(conversations: T[], presences: PresenceMap, unread: Record<string, number>): { now: T[]; rest: T[] } {
  const now: T[] = [];
  const rest: T[] = [];
  for (const conv of conversations) {
    (isNow(presences[conv.agent_id], unread[conv.agent_id] ?? 0) ? now : rest).push(conv);
  }
  now.sort((a, b) => rank(presences[a.agent_id]) - rank(presences[b.agent_id]) || a.agent_name.localeCompare(b.agent_name));
  return { now, rest };
}

/** The space between tiles, in px; each tile's own padding gives the visible whitespace. */
export const NOW_GAP_PX = 4;

/** The narrowest a tile may be, in px, so a full name wraps onto two lines at most in the common case. */
const MIN_CELL_PX = 88;

/** How a Now grid of some count lays out in some width. */
export type NowPlan = {
  columns: number;
  /** The orb's side, in px. */
  side: number;
  /** The name's and line's one text size, in px. */
  text: 13 | 14;
};

/**
 * The grid for `count` tiles in `width` px: few agents get large orbs, many get smaller ones. It takes the fewest rows the
 * width allows, then the fewest columns for that many rows, so rows stay balanced (four sit two by two, five three over two)
 * and a short last row is centred. A narrow rail holds three across; a wide one up to six.
 */
export function nowPlan(count: number, width: number): NowPlan {
  const n = Math.max(1, count);
  const fit = Math.max(1, Math.floor((width + NOW_GAP_PX) / (MIN_CELL_PX + NOW_GAP_PX)));
  const rows = Math.ceil(n / fit);
  const columns = Math.min(n, Math.ceil(n / rows));
  const target = n === 1 ? 64 : n === 2 ? 56 : n <= 4 ? 48 : n <= 6 ? 44 : n <= 9 ? 40 : 36;
  const cell = (width - NOW_GAP_PX * (columns - 1)) / columns;
  const side = Math.max(32, Math.min(target, Math.floor(cell * 0.6)));
  return { columns, side, text: side >= 48 ? 14 : 13 };
}
