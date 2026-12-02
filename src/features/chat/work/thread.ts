import type { ChatMessage } from "../../../contexts/chat";
import type { ThreadPage, WorkBlock } from "../../../types/hath";

/** The id Hath gives the work before an agent's first thread message. */
export const START_BLOCK = "work-start";

/** The seq of the thread message a work block follows, from its id `work-<seq>`; null for {@link START_BLOCK} or an id of another shape. */
export function blockSeq(id: string): number | null {
  const match = /^work-(\d+)$/.exec(id);
  return match === null ? null : Number(match[1]);
}

/** Every work block on the thread pages loaded, by id; a block on two pages (it grew between reads) keeps its newer copy. */
export function workBlocks(pages: readonly ThreadPage[]): Map<string, WorkBlock> {
  const blocks = new Map<string, WorkBlock>();
  for (const page of [...pages].reverse()) {
    for (const item of page.items) {
      if (item.type === "work") {
        blocks.set(item.id, item);
      }
    }
  }
  return blocks;
}

/** One item of the thread as drawn: a message, or the "Worked for" button of the work block after it. */
export type ThreadItem = { kind: "message"; message: ChatMessage; index: number } | { kind: "work"; block: WorkBlock };

/**
 * The thread's messages with each of Hath's work blocks in its place (docs/thread-api.md): a block `work-<seq>` right after the
 * message with that seq, and {@link START_BLOCK} before the first message when the thread drawn reaches the agent's first one
 * (`fromStart`). Hath does the grouping; a block whose message is not drawn is not drawn either.
 */
export function threadItems(messages: readonly ChatMessage[], blocks: ReadonlyMap<string, WorkBlock>, fromStart: boolean): ThreadItem[] {
  const items: ThreadItem[] = [];
  const start = blocks.get(START_BLOCK);
  if (start !== undefined && fromStart) {
    items.push({ kind: "work", block: start });
  }
  messages.forEach((message, index) => {
    items.push({ kind: "message", message, index });
    const after = message.seq > 0 ? blocks.get(`work-${message.seq}`) : undefined;
    if (after !== undefined) {
      items.push({ kind: "work", block: after });
    }
  });
  return items;
}

/** The oldest thread message seq the loaded thread pages cover; null before any page or when they hold no message. */
export function oldestCoveredSeq(pages: readonly ThreadPage[]): number | null {
  const last = pages[pages.length - 1];
  const first = last?.items.find((item) => item.type === "message");
  return first === undefined || first.type !== "message" ? null : first.message.seq;
}
