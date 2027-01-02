import { getOpenTab } from "../../../contexts/webTab";
import type { NasWebTree } from "../../../types/nas";
import { places } from "../file/places";
import { litPage } from "../local/store";

/** What this device knows of its own tabs, for {@link loadedTabs}; the app's own are {@link HERE}. */
export type LoadedHere = {
  /** The tab on screen, if any. */
  open: () => string | null;
  /** Whether a page of this tab runs in the engine here. */
  lit: (tab: string) => boolean;
  /** Whether a file tab was opened here. */
  placed: (tab: string) => boolean;
  /** Whether a tab was hidden here, which keeps it in the list and unloads it. */
  hidden: (tab: string) => boolean;
};

/** The app's own stores. */
export const HERE: LoadedHere = {
  open: getOpenTab,
  lit: (tab) => litPage(tab) !== undefined,
  placed: (tab) => places.get(tab) !== undefined,
  hidden: (tab) => places.isHidden(tab),
};

/**
 * The tabs this device has loaded, which is what it tells the box over the sync link so that none of them is swept as unused: the tab on screen; a page running in the engine here; a box page only
 * while it is on screen (its page runs on the box, and this device holds it only by looking); a file opened here and not hidden; a terminal whose shell runs and that is not hidden here.
 * A composed tab's panes are tabs of their own and are counted the same way, each under its own id, and all of them are on screen while the composed tab is.
 */
export function loadedTabs(tree: NasWebTree | null, here: LoadedHere = HERE): string[] {
  const open = here.open();
  const loaded = new Set<string>(open === null ? [] : [open]);
  for (const tab of tree?.tabs ?? []) {
    const onScreen = open !== null && tab.composed_in === open;
    const held = tab.kind === "file" ? here.placed(tab.id) && !here.hidden(tab.id) : tab.kind === "terminal" ? tab.state !== "gone" && !here.hidden(tab.id) : tab.where === "local" && here.lit(tab.id);
    if (onScreen || held) {
      loaded.add(tab.id);
    }
  }
  return [...loaded].sort();
}
