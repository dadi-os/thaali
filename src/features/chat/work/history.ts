import type { ThreadItem, ThreadPage, WorkBlock, WorkEntry, WorkInFlight } from "../../../types/hath";
import type { HeldThought } from "../../../shared/lib/thought";

/** The thread pages an open conversation holds, merged: every item loaded, oldest first, and the cursor of the page before the oldest. */
export type History = { items: ThreadItem[]; next_before: string | null };

/** Where an item sits in the thread: a message at its seq, the block that follows it half a step after, `work-start` before every message. */
function place(item: ThreadItem): number {
  if (item.type === "message") {
    return item.message.seq;
  }
  const seq = /^work-(\d+)$/.exec(item.id);
  return seq === null ? Number.NEGATIVE_INFINITY : Number(seq[1]) + 0.5;
}

/** The entries of a block with `incoming` merged in. The newest page replaces from its lowest `ord` on (a late row can shift the newest ords); an older page only adds the ords not held. */
function mergeEntries(held: WorkEntry[], incoming: WorkEntry[], newest: boolean): WorkEntry[] {
  if (incoming.length === 0) {
    return held;
  }
  if (newest) {
    const lowest = incoming[0]!.ord;
    return [...held.filter((entry) => entry.ord < lowest), ...incoming];
  }
  const have = new Set(held.map((entry) => entry.ord));
  return [...incoming.filter((entry) => !have.has(entry.ord)), ...held].sort((a, b) => a.ord - b.ord);
}

/** A held block with the page's copy of it: the summary and, on the newest page, the call in flight replace the held ones; the entries merge. */
function mergeBlock(held: WorkBlock, next: WorkBlock, newest: boolean): WorkBlock {
  return { ...next, entries: mergeEntries(held.entries, next.entries, newest), in_flight: newest ? next.in_flight : held.in_flight };
}

/** `items` merged into `held` by key (a message its seq, a block its id), in the thread's own order. */
function mergeItems(held: ThreadItem[], items: ThreadItem[], newest: boolean): ThreadItem[] {
  const out = new Map<string, ThreadItem>();
  const keyOf = (item: ThreadItem) => (item.type === "message" ? `m${item.message.seq}` : item.id);
  for (const item of held) {
    out.set(keyOf(item), item);
  }
  for (const item of items) {
    const was = out.get(keyOf(item));
    out.set(keyOf(item), item.type === "work" && was?.type === "work" ? mergeBlock(was, item, newest) : item);
  }
  return [...out.values()].sort((a, b) => place(a) - place(b));
}

/** Whether `page` holds the newest unit `held` has: its newest message, or its newest entry (the block with entries from at or before that `ord`). */
function holdsNewest(held: ThreadItem[], page: ThreadItem[]): boolean {
  for (let at = held.length - 1; at >= 0; at--) {
    const item = held[at]!;
    if (item.type === "message") {
      return page.some((other) => other.type === "message" && other.message.seq === item.message.seq);
    }
    const last = item.entries[item.entries.length - 1];
    if (last !== undefined) {
      return page.some((other) => other.type === "work" && other.id === item.id && other.entries.length > 0 && other.entries[0]!.ord <= last.ord);
    }
  }
  return true;
}

/**
 * What is held after the newest page is read again (docs/thread-api.md, Holding pages): the page merged into what is held by key,
 * keeping the older pages and their cursor; or, when the page lacks the newest unit held (more happened than one page holds),
 * only the page, with its cursor.
 */
export function mergeNewest(held: History | null, page: ThreadPage): History {
  if (held === null || held.items.length === 0 || !holdsNewest(held.items, page.items)) {
    return { items: page.items, next_before: page.next_before };
  }
  return { items: mergeItems(held.items, page.items, true), next_before: held.next_before };
}

/** What is held after an older page is read: it merged in by key (a block that spans pages gains its older entries) and its cursor taken. */
export function mergeOlder(held: History, page: ThreadPage): History {
  return { items: mergeItems(held.items, page.items, false), next_before: page.next_before };
}

/** The work blocks held, by id. */
export function blocksOf(history: History | undefined): Map<string, WorkBlock> {
  const blocks = new Map<string, WorkBlock>();
  for (const item of history?.items ?? []) {
    if (item.type === "work") {
      blocks.set(item.id, item);
    }
  }
  return blocks;
}

/** The oldest thread message seq held; null when none is. */
export function oldestSeq(history: History | undefined): number | null {
  const first = history?.items.find((item) => item.type === "message");
  return first === undefined || first.type !== "message" ? null : first.message.seq;
}

/** The model call in flight on the running block of a page; null when no block runs or none has a call out. */
export function inFlightOf(page: ThreadPage): WorkInFlight | null {
  return page.items.find((item): item is WorkBlock => item.type === "work" && item.running)?.in_flight ?? null;
}

/**
 * The held thought after the newest page was read: its `in_flight` is the model call out now (null drops what is held, which is how a
 * written step stops showing as live); a held thought of the same call that has streamed further than the read is kept.
 */
export function seedThought(held: HeldThought | null, inFlight: WorkInFlight | null): HeldThought | null {
  if (inFlight === null) {
    return null;
  }
  if (held !== null && held.step === inFlight.step && held.text.length >= inFlight.thinking.length) {
    return held;
  }
  return { step: inFlight.step, text: inFlight.thinking, startedAt: inFlight.started_at, at: inFlight.started_at, seq: 0 };
}

/** Whether a block's earlier entries are on an older page not held yet: what it holds starts after its first entry (`ord` counts from 0). */
export function isPartial(block: WorkBlock, hasOlder: boolean): boolean {
  return hasOlder && block.entries.length > 0 && block.entries[0]!.ord > 0;
}
