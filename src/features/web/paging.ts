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
const stillShown = (tree: NasWebTree) => (id: string) => tree.tabs.some((tab) => tab.id === id && (tab.kind === "web" ? tab.state !== "frozen" : tab.state !== "gone" && !places.isHidden(id)));

/**
 * Where the page region goes when the tab on show is hidden, closed or deleted, the same for all three and for every kind of tab: the tab that was on show before it, the most recent one
 * that is still there and has not been closed since (so nothing is loaded or brought back), else the blank page, in the tab's workspace or for an agent's tab in the first of the user's own.
 * The region is left empty here only when there is no workspace to make a tab in; the blank page is then left with {@link leaveBlank}. `after` places the tab the blank page would make right after the one left, which a hidden or closed tab can be and a deleted one cannot.
 */
export function leaveTab(tab: NasWebTab, tree: NasWebTree | undefined, after = false): void {
  if (tree === undefined) {
    setOpenTab(null);
    return;
  }
  if (showPrevious(tab.id, stillShown(tree), (id) => tree.tabs.some((held) => held.id === id))) {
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

/**
 * Leaves the blank page (Hide Tab on it, Escape once nothing else is left to escape, a press on its own row in the sidebar). It always goes: to the tab that was on show before it when that one
 * is still loaded, else to nothing, the region empty and no row lit. Nothing is loaded or brought back on the way out, so it leaves as surely from a workspace with no tabs, or only unloaded
 * ones, and just after a start, when no tab has been on show yet.
 */
export function leaveBlank(tree: NasWebTree): void {
  if (!showPrevious(null, stillShown(tree), (id) => tree.tabs.some((tab) => tab.id === id))) {
    setOpenTab(null);
  }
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
