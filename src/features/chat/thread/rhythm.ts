import type { ChatMessage } from "../../../contexts/chat";

/** The longest a one-liner may be, in characters: about one rail line. */
const ONE_LINER_CHARS = 80;
/** How close two one-liners must be to read as a burst, in ms. */
const BURST_MS = 120_000;

/**
 * Whether a message is a one-liner: one Markdown paragraph of at most 80 characters with no list, heading, code, table or quote.
 * A content rule, so the rhythm is the same on every client without measuring the layout.
 */
export function isOneLiner(content: string): boolean {
  const text = content.trim();
  return text !== "" && text.length <= ONE_LINER_CHARS && !text.includes("\n") && !/^(#|>|[-*+]\s|\d+[.)]\s|```|\|)/.test(text);
}

/** Where a message sits in the thread's rhythm against the one before it. */
export type Rhythm = {
  /** An agent message after an agent message: its time opens it on a fading line. */
  separated: boolean;
  /** Both are one-liners from the agent at most 2 minutes apart: the even gaps around the line tighten. */
  tight: boolean;
};

/** The rhythm of `message` after `previous` (undefined for the first drawn). */
export function rhythmOf(previous: ChatMessage | undefined, message: ChatMessage): Rhythm {
  const separated = previous !== undefined && !previous.from_user && !message.from_user;
  const tight =
    separated && isOneLiner(previous.content) && isOneLiner(message.content) && Math.abs(Date.parse(message.at) - Date.parse(previous.at)) <= BURST_MS;
  return { separated, tight };
}
