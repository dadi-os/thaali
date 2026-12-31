/**
 * Which browser tab is open: the sidebar, an agent's row or a helper task opens a tab as the page region beside the sidebar, and the app frame draws it over its own area,
 * so they share this one place instead of passing it through the pages. Ankur's tabs and an agent's open the same way.
 */

import { startSwitch } from "../shared/diagnostics/flash";

type Listener = () => void;

/**
 * The blank page: the bar alone over the leaves, where a tab is made by opening or searching something. It is a place to start from, not a tab: the box never hears of it, and it is neither
 * opened nor closed, only left by going to a tab. `id` is the id the tab made from it will carry and `workspace` where that tab goes (after `after`, when it names a tab).
 */
export type BlankPage = { id: string; workspace: string; after?: string };

let open: string | null = null;
let blank: BlankPage | null = null;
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

/** Opens a tab in the page region, or closes whatever is open with null. The blank page goes either way. */
export function setOpenTab(tab: string | null): void {
  if (open === tab && blank === null) {
    return;
  }
  // A tab made from the blank page carries its id, and the switch to it began when it was chosen there.
  const switched = open !== tab && blank?.id !== tab;
  open = tab;
  blank = null;
  if (tab !== null && switched) {
    startSwitch(tab);
  }
  for (const listener of listeners) {
    listener();
  }
}

/** The blank page while it is up, else null. Heard through {@link subscribeOpenTab}. */
export function getBlankPage(): BlankPage | null {
  return blank;
}

/** Shows the blank page in place of whatever is open, for a tab to be made in `workspace` under `id`. Already up, it stays as it is and only follows to `workspace`. */
export function openBlankPage(id: string, workspace: string, after?: string): void {
  if (blank !== null && blank.workspace === workspace) {
    return;
  }
  blank = blank !== null ? { id: blank.id, workspace } : { id, workspace, ...(after === undefined ? {} : { after }) };
  open = null;
  for (const listener of listeners) {
    listener();
  }
}
