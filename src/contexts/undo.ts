/**
 * The app's undo stack, run by Cmd+Z (Ctrl+Z off the Mac). A reversible action registers once, where it writes:
 *
 *   const forget = recordUndo({ label: "delete the tab", undo: () => putItBack() });
 *   write().catch((error) => { forget(); sayWhy(error); });
 *
 * `label` completes "Undid: …" and "Couldn’t undo: …". `undo` must call the raw write, not the recording one, or undoing
 * would register an undo of itself. No action needs a toast or a button for it.
 */

import { note } from "./note";
import { pushToast } from "./toasts";

/** One thing that can be taken back. */
export type Undoable = { label: string; undo: () => unknown };

/** The most actions remembered; older ones are dropped. */
const MAX_UNDOS = 50;

let stack: Undoable[] = [];
let running: Promise<void> = Promise.resolve();

/** Remembers an action. Returns the function that forgets it again, for a write that failed. */
export function recordUndo(entry: Undoable): () => void {
  stack = [...stack, entry].slice(-MAX_UNDOS);
  return () => {
    stack = stack.filter((held) => held !== entry);
  };
}

/** Takes back the newest action. Undos run one at a time, in the order they were asked for. A failed one says why and is not kept. */
export function undoLast(): Promise<void> {
  const entry = stack.pop();
  if (entry === undefined) {
    return running;
  }
  running = running.then(async () => {
    try {
      await entry.undo();
      note(`Undid: ${entry.label}`);
    } catch (error) {
      pushToast({ key: "undo_failed", tone: "error", title: `Couldn’t undo: ${entry.label}`, body: error instanceof Error ? error.message : String(error) });
    }
  });
  return running;
}

/** Forgets everything (tests). */
export function resetUndo(): void {
  stack = [];
  running = Promise.resolve();
}
