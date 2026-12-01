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

/** The rail's conversations split into Now (working, waiting, then unread; by name within each) and the rest, the Idle list: newest message first, by name on a tie, as Khisso orders it. No agent is in both. */
export function splitNow<T extends Pick<Conversation, "agent_id" | "agent_name" | "last_at">>(conversations: T[], presences: PresenceMap, unread: Record<string, number>): { now: T[]; rest: T[] } {
  const now: T[] = [];
  const rest: T[] = [];
  for (const conv of conversations) {
    (isNow(presences[conv.agent_id], unread[conv.agent_id] ?? 0) ? now : rest).push(conv);
  }
  now.sort((a, b) => rank(presences[a.agent_id]) - rank(presences[b.agent_id]) || a.agent_name.localeCompare(b.agent_name));
  rest.sort((a, b) => Date.parse(b.last_at) - Date.parse(a.last_at) || a.agent_name.localeCompare(b.agent_name));
  return { now, rest };
}

/** The space between cards, in px. */
export const NOW_GAP_PX = 6;

/** Every Now card's size, in px: one portrait card whatever the count, so a lone agent never spans the rail. */
export const NOW_CARD = { width: 88, height: 124, orb: 48 } as const;

/** How many cards a row of the grid holds in `width` px (at least one): the arrow keys move up and down by it. */
export function nowColumns(width: number): number {
  return Math.max(1, Math.floor((width + NOW_GAP_PX) / (NOW_CARD.width + NOW_GAP_PX)));
}

/** The widest a card grows to share a row's spare room, in px. */
export const NOW_CARD_MAX_PX = 120;

/**
 * Every card's width in a grid `width` px wide: as many columns as fit at the card's own width, then the row's spare room
 * shared between them (at most {@link NOW_CARD_MAX_PX}), so a full row spans the view. One width for every card, so a lone
 * card or a short last row is the same card, never stretched.
 */
export function nowCardWidth(width: number): number {
  const columns = nowColumns(width);
  const shared = Math.floor((width - NOW_GAP_PX * (columns - 1)) / columns);
  return Math.max(NOW_CARD.width, Math.min(NOW_CARD_MAX_PX, shared));
}
