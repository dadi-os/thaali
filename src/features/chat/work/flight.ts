import { useSyncExternalStore } from "react";

/** How long, in ms, a pill whose live twin is gone waits for its block to land in the thread. */
const WAIT_MS = 3000;

/** Blocks a live pill carries (null) or carried (when it went); a pill lands for one of them. */
const gone = new Map<string, number | null>();
const landed = new Set<string>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

/** A live pill carries this block now. */
export function carry(blockId: string): void {
  gone.set(blockId, null);
}

/** The live pill carrying this block is leaving (or just left); its block may land in the thread within a few seconds. */
export function leave(blockId: string): void {
  gone.set(blockId, Date.now());
}

/** Whether a live pill carried this block and its landing is pending (so the thread draws it in place, not fading in, and the pill fades and rises). */
export function inFlight(blockId: string): boolean {
  const at = gone.get(blockId);
  return at !== undefined && (at === null || Date.now() - at < WAIT_MS);
}

/** The block has landed (call from a layout effect): the live pill is told to go before the frame is drawn, so the two are never seen together. */
export function land(blockId: string): void {
  gone.delete(blockId);
  landed.add(blockId);
  notify();
}

/** Whether the block the live pill carries has landed in the thread: the live pill goes the same frame. */
export function useLanded(blockId: string | undefined): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => blockId !== undefined && landed.has(blockId),
  );
}
