import type { AgentPresence } from "../../types/hath";
import type { Conversation } from "../../contexts/chat";
import { targetWords } from "./work/StatusDetail";

/** What an agent waits on, in words: "Waiting on browser helper (piazza.com), working", with "+N" for more; Hath's own sentence, or "Waiting", when it names no target. */
function waitingLine(presence: AgentPresence): string {
  const [first, ...more] = presence.waiting_on;
  if (first === undefined) {
    return presence.activity ?? "Waiting";
  }
  return `Waiting on ${targetWords(first)}${more.length === 0 ? "" : ` +${more.length}`}`;
}

/**
 * The line an agent that works or waits carries in place of its last message: Hath's activity sentence while working
 * (`Reading gradescope.com`, else `Working`), what it waits on while waiting; null for an idle agent, whose last message stands.
 * The same presence the status pill opens onto as "Now" and "Waiting on".
 */
export function statusLine(presence: AgentPresence | undefined): string | null {
  switch (presence?.state) {
    case "working":
      return presence.activity ?? "Working";
    case "waiting":
      return waitingLine(presence);
    default:
      return null;
  }
}

/** Whether an agent shows its status mark and line: it works or waits, wherever its row sits. */
export function isLive(presence: AgentPresence | undefined): boolean {
  return presence?.state === "working" || presence?.state === "waiting";
}

/**
 * A pinned tile's one line under the name: the agent's status line when it works or waits (an unread agent that is also busy
 * shows what it is doing; the pin and the tile carry the unread), else `N unread`. Never the agent's thought: that is the popover's.
 */
export function nowLine(presence: AgentPresence | undefined, unread: number): string {
  return statusLine(presence) ?? (unread > 0 ? `${unread} unread` : "");
}

/** Everything a tile says, for a screen reader: the name, the line, and its unread replies when the line does not already say so. */
export function nowWords(name: string, presence: AgentPresence | undefined, unread: number): string {
  const line = nowLine(presence, unread);
  const parts = [name, line];
  if (presence?.state === "working" && line !== "Working") {
    parts.splice(1, 0, "working");
  }
  if (isLive(presence) && unread > 0) {
    parts.push(`${unread} unread`);
  }
  return parts.join(", ");
}

/**
 * The rail's conversations split into the pinned (only agents Ankur has unread messages from) and everyone else, one list.
 * Both are newest message first, by name on a tie: no order depends on what an agent is doing, so a row never moves when an agent
 * starts, waits or finishes. No agent is in both.
 */
export function splitPinned<T extends Pick<Conversation, "agent_id" | "agent_name" | "last_at">>(conversations: T[], unread: Record<string, number>): { pinned: T[]; rest: T[] } {
  const pinned: T[] = [];
  const rest: T[] = [];
  for (const conv of conversations) {
    ((unread[conv.agent_id] ?? 0) > 0 ? pinned : rest).push(conv);
  }
  const newest = (a: T, b: T) => Date.parse(b.last_at) - Date.parse(a.last_at) || a.agent_name.localeCompare(b.agent_name);
  pinned.sort(newest);
  rest.sort(newest);
  return { pinned, rest };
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
