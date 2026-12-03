import { useSyncExternalStore } from "react";

/** How long, in ms, a pill whose live twin is gone waits for its block to land in the thread. */
const WAIT_MS = 3000;

type Flight = { rect: DOMRect; /** When the live pill went; null while it is still there. */ gone: number | null };

const flights = new Map<string, Flight>();
const landed = new Set<string>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

/** The live pill carrying this block is at `rect` now; kept up to date so the block can start from it whenever it lands. */
export function track(blockId: string, rect: DOMRect): void {
  flights.set(blockId, { rect, gone: null });
}

/** The live pill is gone: its last place stays for the block a few seconds more. */
export function leave(blockId: string): void {
  const flight = flights.get(blockId);
  if (flight !== undefined) {
    flight.gone = Date.now();
  }
}

/** Whether the pill of this block is waiting to land (so the thread draws it in place, not fading in). */
export function inFlight(blockId: string): boolean {
  const flight = flights.get(blockId);
  return flight !== undefined && (flight.gone === null || Date.now() - flight.gone < WAIT_MS);
}

/** Where the live pill of this block is or was, for the block to start from; null for a block no pill carried (opening a thread, older history). Reads only. */
export function peek(blockId: string): DOMRect | null {
  return inFlight(blockId) ? flights.get(blockId)!.rect : null;
}

/** The block has landed (call from a layout effect): the live pill is told to go before the frame is drawn, so the two are never seen together. */
export function land(blockId: string): void {
  flights.delete(blockId);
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
