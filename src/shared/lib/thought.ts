/**
 * The thinking of an agent's model step in flight, as Hath's `agent_thought` events carry it: `thinking`, all of the step's
 * summarized thinking so far, with a `seq` that counts the step's events (an older one arriving late is ignored) and `reset` when
 * a retried call starts the step again.
 */

/** What the client holds of a step in flight. */
export type HeldThought = {
  step: number;
  /** The step's thinking so far. */
  text: string;
  /** When the first event of the step came. */
  startedAt: string;
  /** When the newest came. */
  at: string;
  /** The `seq` of the newest event. */
  seq: number;
};

/** One `agent_thought`, as far as the held thought is concerned. */
export type ThoughtEvent = { step: number; at: string; thinking: string; seq: number; reset?: boolean };

/** What is held after `event`: a new step (or a retried one) starts again; a newer event's whole text replaces the held one. */
export function nextThought(held: HeldThought | null, event: ThoughtEvent): HeldThought {
  const fresh = held === null || held.step !== event.step || event.reset === true;
  if (!fresh && event.seq <= held.seq) {
    return held;
  }
  return { step: event.step, text: event.thinking, startedAt: fresh ? event.at : held.startedAt, at: event.at, seq: event.seq };
}
