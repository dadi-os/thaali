/**
 * Which browser tab's modal is open: the sidebar's tabs, an agent's sheet and a thread's pin open it, and the app frame draws it over the
 * whole window, so they share this one place instead of passing it through the pages.
 */

type Listener = () => void;

let openTab: string | null = null;
const listeners = new Set<Listener>();

/** The id of the tab whose modal is open, or null while none is. */
export function getOpenTab(): string | null {
  return openTab;
}

/** Listens for the modal opening, changing tab and closing; returns the unsubscribe function. */
export function subscribeOpenTab(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Opens the modal on a tab, or closes it with null. */
export function setOpenTab(tab: string | null): void {
  if (openTab === tab) {
    return;
  }
  openTab = tab;
  for (const listener of listeners) {
    listener();
  }
}
