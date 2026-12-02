/**
 * The thinking of an agent's model step in flight, built append-only from Hath's `agent_thought` events.
 *
 * Hath sends today, at most once a second per agent, the TAIL of the step's thinking so far: at most 280 characters on one
 * line, cut at a word with a leading `…` when anything before it is left out. Successive tails overlap, so the whole text is
 * stitched back together: the new tail is laid over the end of what is held at the longest overlap, and when the second
 * between two events wrote more than a tail holds (no overlap is found) the tail is appended after a `…` marking the gap.
 * Nothing held is ever dropped or replaced.
 *
 * The richer contract proposed to Hath (see the README): `thinking`, the step's FULL text so far, with a `seq` per step; or
 * an append-only `delta` with `seq` (and `reset` when a retried call starts again). A full `thinking` replaces what is held;
 * a `delta` whose `seq` follows the last one appends; anything else falls back to stitching `text`.
 */

/** What the client holds of a step in flight. */
export type HeldThought = {
  step: number;
  /** The step's thinking so far, append-only. */
  text: string;
  /** When the first event of the step came. */
  startedAt: string;
  /** When the newest came. */
  at: string;
  /** The `seq` of the newest event, when Hath sends one. */
  seq: number | null;
};

/** One `agent_thought` as Hath sends it now (`text`, a tail) or as proposed (`thinking` or `delta` with `seq`). */
export type ThoughtEvent = { step: number; at: string; text?: string; thinking?: string; delta?: string; seq?: number; reset?: boolean };

/** The fewest characters two tails must share to be taken as overlapping, so a short common word never joins them. */
const MIN_OVERLAP = 16;
/** What marks text the client never saw between two tails. */
export const GAP = " … ";

/** `held` with `tail` laid over its end at the longest overlap, or after a gap marker when they do not overlap. */
export function stitch(held: string, tail: string): string {
  const cut = tail.startsWith("…");
  const piece = cut ? tail.slice(1) : tail;
  if (held === "") {
    return tail;
  }
  if (!cut && piece.startsWith(held.replace(/^…/, ""))) {
    return piece;
  }
  if (held.endsWith(piece) || held.includes(piece)) {
    return held;
  }
  for (let at = Math.max(0, held.length - piece.length); at <= held.length - Math.min(MIN_OVERLAP, piece.length); at++) {
    if (piece.startsWith(held.slice(at))) {
      return held.slice(0, at) + piece;
    }
  }
  return held + GAP + piece;
}

/** What is held after `event`: a new step starts again; a full text replaces, a following delta appends, a tail stitches. */
export function nextThought(held: HeldThought | null, event: ThoughtEvent): HeldThought {
  const fresh = held === null || held.step !== event.step || event.reset === true;
  const base: HeldThought = fresh ? { step: event.step, text: "", startedAt: event.at, at: event.at, seq: null } : held;
  const seq = event.seq ?? null;
  if (seq !== null && base.seq !== null && seq <= base.seq) {
    return base;
  }
  let text = base.text;
  if (typeof event.thinking === "string") {
    text = event.thinking.length >= text.length ? event.thinking : text;
  } else if (typeof event.delta === "string") {
    text = seq !== null && base.seq !== null && seq !== base.seq + 1 ? text + GAP + event.delta : text + event.delta;
  } else if (typeof event.text === "string") {
    text = stitch(text, event.text);
  }
  return { ...base, text, at: event.at, seq };
}
