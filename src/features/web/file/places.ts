import { useSyncExternalStore } from "react";
import type { NasFileView } from "../../../types/nas";

const here = new Map<string, string>();
const asked = new Map<string, { link: string; view?: NasFileView }>();
const hidden = new Set<string>();
const closedOrder: string[] = [];
const listeners = new Set<() => void>();
let version = 0;

function changed(): void {
  version += 1;
  listeners.forEach((listener) => listener());
}

/** Where each file tab is now, as the `file://` link of the file or folder its IDE shows: the tab's own record holds only the link it was opened at, and the sidebar needs the rest to tell a pinned tab that is away from home. */
export const places = {
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  snapshot: (): number => version,
  /** The place the tab's IDE reports, or undefined while it has not been opened. */
  get: (tab: string): string | undefined => here.get(tab),
  /** The IDE of `tab` shows `link`. */
  set: (tab: string, link: string): void => {
    if (here.get(tab) !== link) {
      here.set(tab, link);
      changed();
    }
  },
  /** Asks the IDE of `tab` to show `link`, in `view` when one is named, such as a double-click on a pinned row going home. It is answered at once by an open IDE and on opening by a closed one. */
  ask: (tab: string, link: string, view?: NasFileView): void => {
    asked.set(tab, view === undefined ? { link } : { link, view });
    changed();
  },
  /** The request waiting for `tab`, taken. */
  take: (tab: string): { link: string; view?: NasFileView } | undefined => {
    const request = asked.get(tab);
    asked.delete(tab);
    return request;
  },
  /** The tab was closed on this device: its row stays, parked, and nothing is sent to the box. */
  hide: (tab: string): void => {
    if (!hidden.has(tab)) {
      hidden.add(tab);
      closedOrder.push(tab);
      changed();
    }
  },
  /** The tab is on show again. */
  show: (tab: string): void => {
    if (hidden.delete(tab)) {
      changed();
    }
  },
  isHidden: (tab: string): boolean => hidden.has(tab),
  /** The tab closed here most recently among `candidates` and still closed, for Reopen Closed Tab. */
  lastClosed: (candidates: ReadonlySet<string>): string | undefined => [...closedOrder].reverse().find((id) => hidden.has(id) && candidates.has(id)),
  /** The IDE of `tab` is gone with the tab. */
  forget: (tab: string): void => {
    here.delete(tab);
    asked.delete(tab);
    hidden.delete(tab);
    closedOrder.splice(0, closedOrder.length, ...closedOrder.filter((id) => id !== tab));
  },
};

/** The places of the file tabs, for a surface that names or marks them; it renders again when one moves. */
export function usePlaces(): (tab: string) => string | undefined {
  useSyncExternalStore(places.subscribe, places.snapshot);
  return places.get;
}
