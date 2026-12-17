/**
 * Which browser tab is open and how it is shown: the sidebar opens a tab as the page region beside it, and a preview (an agent's tab, a takeover, a peek) opens one in
 * the centred modal. The app frame draws either over its own area, so they share this one place instead of passing it through the pages.
 */

/** How an open tab is shown: `page` fills the main area beside the sidebar, `modal` floats centred over the window. */
export type WebTabPresentation = "page" | "modal";

/** The open tab and how it is shown. */
export type OpenWebTab = { id: string; presentation: WebTabPresentation };

type Listener = () => void;

let open: OpenWebTab | null = null;
const listeners = new Set<Listener>();

/** The tab that is open and how it is shown, or null while none is. The same object until it changes. */
export function getOpenTab(): OpenWebTab | null {
  return open;
}

/** Listens for a tab opening, changing and closing; returns the unsubscribe function. */
export function subscribeOpenTab(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Opens a tab (in the page region unless `presentation` says modal), or closes whatever is open with null. */
export function setOpenTab(tab: string | null, presentation: WebTabPresentation = "page"): void {
  if (open?.id === tab && open.presentation === presentation) {
    return;
  }
  open = tab === null ? null : { id: tab, presentation };
  for (const listener of listeners) {
    listener();
  }
}
