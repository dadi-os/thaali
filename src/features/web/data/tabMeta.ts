import type { NasWebTabMeta } from "../../../types/nas";

const listeners = new Map<string, Set<(meta: NasWebTabMeta) => void>>();

/** Hears the `tab_meta` events of one tab (cursor shape, scroll, acknowledged input) while a stream viewer is open; returns the unsubscribe. They fire many times a second, so they never enter the query cache. */
export function subscribeTabMeta(tab: string, listener: (meta: NasWebTabMeta) => void): () => void {
  const held = listeners.get(tab) ?? new Set();
  held.add(listener);
  listeners.set(tab, held);
  return () => {
    held.delete(listener);
    if (held.size === 0) {
      listeners.delete(tab);
    }
  };
}

/** Hands a `tab_meta` event to the listeners of its tab. */
export function publishTabMeta(event: NasWebTabMeta): void {
  for (const listener of listeners.get(event.tab) ?? []) {
    listener(event);
  }
}
