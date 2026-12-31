import type { NasWebTab, NasWebTree } from "../../types/nas";
import { openBlankPage, setOpenTab, showPrevious } from "../../contexts/webTab";
import { mintTabId } from "./data/newTab";
import { places } from "./file/places";
import { isSystemOwned, visualTabs, workspacesOf } from "./tree";

/** A workspace's tabs in the order the sidebar shows them: the root's pinned ones and the folders' (as listed) and then the root's temporary ones. This is the order every rule below walks. */
export function tabOrder(tree: NasWebTree, workspace: string): NasWebTab[] {
  return visualTabs(tree, workspace);
}

/** Whether a tab may be gone back to: one the tree still has that has not been closed since it was on show. Going back never loads a page or brings back a tab parked here. */
const stillShown = (tree: NasWebTree) => (id: string) => tree.tabs.some((tab) => tab.id === id && (tab.kind === "web" ? tab.state !== "frozen" : !places.isHidden(id)));

/**
 * Where the page region goes when the tab on show is hidden, closed or deleted, the same for all three and for every kind of tab: the tab that was on show before it, the most recent one
 * that is still there and has not been closed since (so nothing is loaded or brought back), else the blank page, in the tab's workspace or for an agent's tab in the first of the user's own.
 * The region is left empty only when there is no workspace to make a tab in. `after` places the tab the blank page would make right after the one left, which a hidden or closed tab can be and a deleted one cannot.
 */
export function leaveTab(tab: NasWebTab, tree: NasWebTree | undefined, after = false): void {
  if (tree === undefined) {
    setOpenTab(null);
    return;
  }
  if (showPrevious(tab.id, stillShown(tree))) {
    return;
  }
  const own = isSystemOwned(tree, tab.workspace_id) ? workspacesOf(tree)[0]?.id : tab.workspace_id;
  if (own === undefined) {
    setOpenTab(null);
  } else if (own === tab.workspace_id && after) {
    openBlankPage(mintTabId(), own, placeAfterOpener(tab));
  } else {
    openBlankPage(mintTabId(), own);
  }
}

/** Leaves the blank page for the tab that was on show before it (see {@link leaveTab}); it stays when there is none. */
export function leaveBlank(tree: NasWebTree): void {
  showPrevious(null, stillShown(tree));
}

/** Where a tab opened from `opener` goes: right after it. A pinned opener has no temporary tab after it, so the new one is the first temporary tab (`""`). */
export function placeAfterOpener(opener: NasWebTab): string {
  return opener.pinned ? "" : opener.id;
}

/** The tab one step from `id` in the order, wrapping at the ends; null when there is nowhere else to go. */
export function tabAtStep(order: readonly string[], id: string, step: 1 | -1): string | null {
  const at = order.indexOf(id);
  return order.length < 2 || at < 0 ? null : (order[(at + step + order.length) % order.length] ?? null);
}
