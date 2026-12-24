/**
 * The quiet note: one short line beside the wordmark for an outcome that has no control to show it on (a copy chosen from a
 * menu, an undo of something off screen). It replaces the one before it and goes by itself. It is never a failure: those toast.
 */

/** The note on screen; `id` changes with each one, so a repeat of the same words is seen as new. */
export type Note = { id: number; text: string };

/** How long a note stays, in ms. */
export const NOTE_MS = 1_800;

let current: Note | null = null;
let nextId = 1;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function set(next: Note | null): void {
  current = next;
  listeners.forEach((listener) => listener());
}

/** Shows `text` for a moment. */
export function note(text: string): void {
  clearTimeout(timer);
  set({ id: nextId++, text });
  timer = setTimeout(() => set(null), NOTE_MS);
}

/** The note showing now, or null. */
export function getNote(): Note | null {
  return current;
}

/** Listens for the note changing; returns the unsubscribe function. */
export function subscribeNote(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Takes the note down (tests). */
export function resetNote(): void {
  clearTimeout(timer);
  set(null);
}
