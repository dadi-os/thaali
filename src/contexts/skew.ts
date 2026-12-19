/**
 * Version skew: this app met something a newer (or older) box sends that it cannot read. Decoders at the API boundary report
 * it here instead of throwing, so the unreadable part shows as unsupported, one banner says to update, and nothing crashes.
 */

export type SkewNote = {
  /** What was being read ("thread", "web tree"). */
  source: string;
  /** What was not understood, in words ("thread item type \"canvas\""). */
  detail: string;
};

const notes = new Map<string, SkewNote>();
const listeners = new Set<() => void>();
let snapshot: readonly SkewNote[] = [];

/** Record that `source` sent something this app cannot read. Repeats of the same note count once. */
export function noteSkew(source: string, detail: string): void {
  const key = `${source}\u0000${detail}`;
  if (notes.has(key)) {
    return;
  }
  notes.set(key, { source, detail });
  snapshot = [...notes.values()];
  for (const listener of listeners) {
    listener();
  }
}

/** What has not been understood so far; the same array until a new note arrives. */
export function getSkew(): readonly SkewNote[] {
  return snapshot;
}

/** Subscribe to new notes. Returns unsubscribe. */
export function subscribeSkew(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Forget every note (tests). */
export function resetSkew(): void {
  notes.clear();
  snapshot = [];
  for (const listener of listeners) {
    listener();
  }
}
