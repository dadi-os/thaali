import { pushToast } from "../../../contexts/toasts";
import type { ActionList } from "../../../shared/interaction/actions";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { DELETE_TAB_CHORD, HIDE_TAB_CHORD, UNLOAD_TAB_CHORD, usable } from "../actions";
import { failureWords } from "../data/failure";
import type { WebActions } from "../data/useWebActions";
import { places } from "../file/places";
import { leaveTab } from "../paging";
import { layoutAway, panesAway, panesOf } from "./model";

/** What the composed menu needs beside the tree's actions. */
export type ComposedMenuDeps = {
  web: WebActions;
  /** Starts naming the tab where its name stands. */
  rename: () => void;
  /** The tab is the one on show: its rows say the keys that act on it, and Hide is offered. */
  shown: boolean;
};

const failed = (title: string) => (error: unknown) => pushToast({ key: "web-composed", tone: "error", title, body: failureWords(error) });

/** Whether a shell among the panes is running something, which unloading or deleting the tab ends. */
export function composedBusy(tree: NasWebTree, composed: NasWebTab): boolean {
  return panesOf(tree, composed).some((pane) => pane.kind === "terminal" && pane.terminal?.busy === true);
}

/** Unloads a composed tab, every pane as its kind, and leaves it when it is on show. */
export function unloadComposed(tree: NasWebTree, composed: NasWebTab, web: WebActions, shown: boolean): void {
  void web.unloadComposed(composed).catch(failed("Couldn’t unload the tab"));
  if (shown) {
    leaveTab(composed, tree, true);
  }
}

/** Deletes a composed tab and its panes; Cmd+Z makes it again. */
export function deleteComposed(tree: NasWebTree, composed: NasWebTab, web: WebActions, shown: boolean): void {
  if (shown) {
    leaveTab(composed, tree);
  }
  void web.deleteComposed(composed).catch(failed("Couldn’t delete the tab"));
}

/**
 * What can be done to a composed tab, as one thing: name it, take a pinned one back to its pins, keep what it shows now as its pins, hide, unload or delete all of it. Nothing here acts on one pane:
 * a pane leaves by being dragged out.
 */
export function composedMenu(tree: NasWebTree, composed: NasWebTab, { web, rename, shown }: ComposedMenuDeps): ActionList {
  const here = (id: string) => places.get(id);
  const away = panesAway(tree, composed, here).length > 0;
  const moved = layoutAway(composed);
  const busy = composedBusy(tree, composed);
  return usable([
    { id: "rename", label: "Rename", shortcut: "F2", icon: "pencil", quick: true, run: rename },
    ...(composed.pinned
      ? [
          { id: "return-home", label: "Return to pinned", icon: "back" as const, disabledReason: away || moved ? undefined : "Already there", run: () => void web.returnComposedHome(composed).catch(failed("Couldn’t go back")) },
          { id: "update-layout", label: "Update pinned layout", icon: "layout" as const, disabledReason: moved ? undefined : "Already the pinned layout", run: () => void web.updatePinnedLayout(composed).catch(failed("Couldn’t update the pinned layout")) },
          { id: "update-pinned", label: "Update pinned addresses", icon: "thumbtack" as const, disabledReason: away ? undefined : "Already at its pinned addresses", run: () => void web.updatePinnedAddresses(composed, here).catch(failed("Couldn’t update the pinned addresses")) },
        ]
      : []),
    "separator",
    ...(shown ? [{ id: "hide", label: "Hide tab", icon: "eye" as const, shortcut: HIDE_TAB_CHORD, run: () => leaveTab(composed, tree, true) }] : []),
    { id: "close", label: "Unload tab", icon: "close", quick: !busy, confirm: busy ? "Press again to unload" : undefined, ...(shown ? { shortcut: UNLOAD_TAB_CHORD } : {}), run: () => unloadComposed(tree, composed, web, shown) },
    { id: "delete", label: "Delete tab", icon: "trash", destructive: true, confirm: busy ? "Press again to delete" : undefined, ...(shown ? { shortcut: DELETE_TAB_CHORD } : {}), run: () => deleteComposed(tree, composed, web, shown) },
  ]);
}
