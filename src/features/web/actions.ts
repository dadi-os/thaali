import { copyText } from "../../shared/desktop/clipboard";
import { pushToast } from "../../contexts/toasts";
import { tidyActions, type ActionList } from "../../shared/interaction/actions";
import type { NasWebTab, NasWebTree, NasWebWorkspace } from "../../types/nas";
import { pinUpdateCase } from "./pin";
import { isSystemOwned, tabsOf, tierOf, workspacesOf, type Tier } from "./tree";

/** What the sidebar's actions ask of the sidebar: each opens a dialog or sends a change, so the lists stay plain data about one noun. */
/** Copies a page address and says so. */
export function copyAddress(url: string): Promise<void> {
  return copyText(url).then(() => pushToast({ key: "web-copied", tone: "ok", title: "Copied address" }));
}

/** Whether text is selected in a field of the app (the address bar, a dialog): Copy Tab Address copies that selection and leaves the address alone. */
export function fieldSelection(doc: Document = document): boolean {
  const active = doc.activeElement;
  return (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) && active.selectionStart !== active.selectionEnd;
}

/** Copy Tab Address (Cmd/Ctrl+Shift+C): the tab's address as it is now, or the selected text when a field of the app has a selection. */
export function copyTabAddress(url: string): Promise<void> {
  if (fieldSelection()) {
    document.execCommand("copy");
    return Promise.resolve();
  }
  return copyAddress(url);
}

export type WebActionHandlers = {
  newTab: (workspace: NasWebWorkspace) => void;
  rename: (workspace: NasWebWorkspace) => void;
  remove: (workspace: NasWebWorkspace) => void;
  moveTab: (tab: NasWebTab) => void;
  closeTab: (tab: NasWebTab) => void;
  /** Deletes a tab for good (its toast offers Undo). */
  deleteTab: (tab: NasWebTab) => void;
  /** Update pinned tab: the page it is on becomes the bookmark, or the bookmark's address is asked for. */
  updatePinned: (tab: NasWebTab) => void;
  placeWorkspace: (id: string, index: number) => void;
  placeTab: (id: string, tier: Tier, index: number) => void;
  /** Opens an agent's tab in the page region. */
  openTab: (tab: NasWebTab) => void;
};

/** A menu with only what can be done now: a row that could not run is left out, not shown dead, and no separator is left stranded. */
export function usable(list: ActionList): ActionList {
  return tidyActions(list.filter((entry) => entry === "separator" || entry.disabledReason === undefined));
}

/** The reason a row cannot move one place `up` or `down` in a list of `size` from `at`, or undefined when it can. */
function stuck(at: number, size: number, direction: "up" | "down"): string | undefined {
  if (direction === "up") {
    return at <= 0 ? "Already first" : undefined;
  }
  return at >= size - 1 ? "Already last" : undefined;
}

/** What can be done to a tab of an agent's workspace: open it and copy its address. Nas refuses everything else with `workspace_system_owned` (and the tab ends by itself an hour after its last use), so nothing else is offered. */
function agentTabActions(tab: NasWebTab, handlers: WebActionHandlers): ActionList {
  return usable([
    { id: "open", label: "Open", icon: "globe", run: () => handlers.openTab(tab) },
    { id: "copy-url", label: "Copy address", icon: "copy", disabledReason: tab.url === "" ? "This tab has no address" : undefined, run: () => copyAddress(tab.url) },
  ]);
}

/** What can be done to a tab. Every drag of a tab has its keyboard path here: pin, unpin, move up, move down, move to another workspace. */
export function tabActions(tree: NasWebTree, tab: NasWebTab, handlers: WebActionHandlers): ActionList {
  if (isSystemOwned(tree, tab.workspace_id)) {
    return agentTabActions(tab, handlers);
  }
  const sections = tabsOf(tree, tab.workspace_id);
  const tier = tierOf(tab);
  const section = sections[tier];
  const at = section.findIndex((other) => other.id === tab.id);
  const alone = workspacesOf(tree).length < 2;
  return usable([
    tier === "temporary"
      ? { id: "pin", label: "Pin", detail: "A pinned tab never closes on its own", icon: "thumbtack", run: () => handlers.placeTab(tab.id, "pinned", sections.pinned.length) }
      : { id: "unpin", label: "Unpin", detail: "It will close after 36 hours unused", icon: "thumbtack", run: () => handlers.placeTab(tab.id, "temporary", 0) },
    ...(tier === "pinned" ? [{ id: "update-pinned", label: "Update pinned tab", detail: "The page it is on becomes its bookmark", icon: "thumbtack" as const, disabledReason: pinUpdateCase(tab) === "current" ? "Already at its pinned address" : undefined, run: () => handlers.updatePinned(tab) }] : []),
    { id: "move-up", label: "Move up", disabledReason: stuck(at, section.length, "up"), run: () => handlers.placeTab(tab.id, tier, at - 1) },
    { id: "move-down", label: "Move down", disabledReason: stuck(at, section.length, "down"), run: () => handlers.placeTab(tab.id, tier, at + 1) },
    { id: "move-workspace", label: "Move to workspace…", detail: "Reopens the tab there, signed out of the site", icon: "layers", disabledReason: alone ? "There is no other workspace" : undefined, run: () => handlers.moveTab(tab) },
    "separator",
    { id: "copy-url", label: "Copy address", icon: "copy", disabledReason: tab.url === "" ? "This tab has no address" : undefined, run: () => copyAddress(tab.url) },
    "separator",
    ...(tab.state === "frozen" ? [] : [{ id: "close", label: "Close tab", detail: tab.pinned ? "Back to its pinned address, unloaded" : "Unloads the page; the tab stays", icon: "close" as const, run: () => handlers.closeTab(tab) }]),
    { id: "delete", label: "Delete tab", icon: "trash", destructive: true, run: () => handlers.deleteTab(tab) },
  ]);
}

/** What can be done to one of the user's workspaces. */
export function workspaceActions(tree: NasWebTree, workspace: NasWebWorkspace, handlers: WebActionHandlers): ActionList {
  const siblings = workspacesOf(tree);
  const at = siblings.findIndex((other) => other.id === workspace.id);
  return usable([
    { id: "new-tab", label: "New tab", icon: "plus", run: () => handlers.newTab(workspace) },
    { id: "rename", label: "Rename…", icon: "pencil", run: () => handlers.rename(workspace) },
    "separator",
    { id: "move-up", label: "Move up", disabledReason: stuck(at, siblings.length, "up"), run: () => handlers.placeWorkspace(workspace.id, at - 1) },
    { id: "move-down", label: "Move down", disabledReason: stuck(at, siblings.length, "down"), run: () => handlers.placeWorkspace(workspace.id, at + 1) },
    "separator",
    { id: "delete", label: "Delete workspace…", detail: "Erases its tabs, sign-ins and profile", icon: "trash", destructive: true, run: () => handlers.remove(workspace) },
  ]);
}
