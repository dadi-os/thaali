import type { NasWebTab, NasWebTree } from "../../types/nas";
import { getOpenTab, openBlankPage, setOpenTab, showPrevious } from "../../contexts/webTab";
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
 * The region is left empty only when there is no workspace to make a tab in. `after` places the tab the blank page would make right after the one left, which a hidden or closed tab can be and a deleted one cannot.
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

/** When a tab was last used, as the text its times are kept in (RFC 3339, which sorts as written): a page of this device by when it was last lit. */
const usedAt = (tab: NasWebTab) => tab.last_opened_at ?? tab.last_used_at;

/**
 * Closes the blank page (Hide Tab on it, Escape on its empty bar). It has nothing of its own to keep, so closing it always shows a tab when there is one: the tab that was on show before it,
 * even one closed since (a page is loaded again, a file or terminal parked here is brought back), else the tab of `workspace` used most recently. It stays only when that workspace has no tab.
 * This is the one place that loads a tab on the way out; leaving a tab never does ({@link leaveTab}).
 */
export function leaveBlank(tree: NasWebTree, workspace: string): void {
  const known = (id: string) => tree.tabs.some((tab) => tab.id === id);
  if (showPrevious(null, known)) {
    places.show(getOpenTab()!);
    return;
  }
  const recent = isSystemOwned(tree, workspace) ? undefined : visualTabs(tree, workspace).reduce<NasWebTab | undefined>((best, tab) => (best === undefined || usedAt(tab) > usedAt(best) ? tab : best), undefined);
  if (recent !== undefined) {
    places.show(recent.id);
    setOpenTab(recent.id);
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
