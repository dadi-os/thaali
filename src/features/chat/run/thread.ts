import type { ChatMessage } from "../../../contexts/chat";
import type { RunRecord } from "../../../types/hath";

/** A run's length so far, in ms: to its end, or to `now` while it goes on. */
export function runSpan(run: Pick<RunRecord, "started_at" | "ended_at">, now: number): number {
  const end = run.ended_at === null ? now : Date.parse(run.ended_at);
  return Math.max(0, end - Date.parse(run.started_at));
}

/** One item of the thread as drawn: a message, or the "Worked for" row of a run. */
export type ThreadItem = { kind: "message"; message: ChatMessage; index: number } | { kind: "run"; run: RunRecord };

/**
 * The thread's messages with each run's row in its place: at the run's start, so it follows the message that opened it and
 * comes before what it sent; a running run is at the bottom. Runs are given oldest or newest first; ties keep messages first.
 */
export function threadItems(messages: readonly ChatMessage[], runs: readonly RunRecord[]): ThreadItem[] {
  const ordered = [...runs].sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at));
  const items: ThreadItem[] = [];
  let next = 0;
  messages.forEach((message, index) => {
    while (next < ordered.length && Date.parse(ordered[next]!.started_at) < Date.parse(message.at)) {
      items.push({ kind: "run", run: ordered[next]! });
      next++;
    }
    items.push({ kind: "message", message, index });
  });
  for (; next < ordered.length; next++) {
    items.push({ kind: "run", run: ordered[next]! });
  }
  return items;
}
