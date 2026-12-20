/**
 * Which browser tab is open: the sidebar, an agent's row or a helper task opens a tab as the page region beside the sidebar, and the app frame draws it over its own area,
 * so they share this one place instead of passing it through the pages. Ankur's tabs and an agent's open the same way.
 */

import { startSwitch } from "../shared/diagnostics/flash";

type Listener = () => void;

let open: string | null = null;
const listeners = new Set<Listener>();

/** The id of the tab that is open, or null while none is. */
export function getOpenTab(): string | null {
  return open;
}

/** Listens for a tab opening, changing and closing; returns the unsubscribe function. */
export function subscribeOpenTab(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Opens a tab in the page region, or closes whatever is open with null. */
export function setOpenTab(tab: string | null): void {
  if (open === tab) {
    return;
  }
  open = tab;
  if (tab !== null) {
    startSwitch(tab);
  }
  for (const listener of listeners) {
    listener();
  }
}
