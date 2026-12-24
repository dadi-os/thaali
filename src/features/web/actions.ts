import { copyText } from "../../shared/desktop/clipboard";
import { note } from "../../contexts/note";
import { TAB_SCHEME } from "../../shared/lib/content/tabLink";
import { tidyActions, type ActionList } from "../../shared/interaction/actions";
import type { NasWebFolder, NasWebTab, NasWebTree, NasWebWorkspace } from "../../types/nas";
import { pinUpdateCase } from "./pin";
import { folderIdOf, foldersOf, isSystemOwned, sectionOf, tierOf, workspacesOf, type Tier } from "./tree";

/** What the sidebar's actions ask of the sidebar: each opens a dialog or sends a change, so the lists stay plain data about one noun. */
/** Copies a page address and says so. */
export function copyAddress(url: string): Promise<void> {
  return copyText(url).then(() => note("Address copied"));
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

/** Copy Tab Link: the `tab://` link to a tab of any kind, which a message or another tab can follow back to it. */
export function copyTabLink(tabId: string): Promise<void> {
  return copyText(`${TAB_SCHEME}${encodeURIComponent(tabId)}`).then(() => note("Tab link copied"));
}

export type WebActionHandlers = {
  newTab: (workspace: NasWebWorkspace) => void;
  rename: (workspace: NasWebWorkspace) => void;
  remove: (workspace: NasWebWorkspace) => void;
  moveTab: (tab: NasWebTab) => void;
  closeTab: (tab: NasWebTab) => void;
  /** Asks for a new name for a file or terminal tab. */
  renameTab: (tab: NasWebTab) => void;
  /** Deletes a tab for good (Cmd+Z brings it back). */
  deleteTab: (tab: NasWebTab) => void;
  /** Update pinned tab: the page it is on becomes the bookmark, or the bookmark's address is asked for. */
  updatePinned: (tab: NasWebTab) => void;
  placeWorkspace: (id: string, index: number) => void;
  /** Puts a tab at `index` of `tier` in `folder` (null is the root); left out, it stays in its folder. */
  placeTab: (id: string, tier: Tier, index: number, folder?: string | null) => void;
  /** Opens a new tab in the folder, or at the workspace's root when it is null. */
  newTabIn: (workspace: NasWebWorkspace, folder: NasWebFolder | null) => void;
  /** Opens a new terminal in the folder, or at the workspace's root when it is null. */
  newTerminalIn: (workspace: NasWebWorkspace, folder: NasWebFolder | null) => void;
  newFolder: (workspace: NasWebWorkspace) => void;
  renameFolder: (folder: NasWebFolder) => void;
  deleteFolder: (folder: NasWebFolder) => void;
  placeFolder: (id: string, tier: Tier, index: number) => void;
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
    { id: "open", label: "Open", icon: tab.kind === "terminal" ? "terminal" : "globe", run: () => handlers.openTab(tab) },
    { id: "copy-url", label: "Copy address", icon: "copy", disabledReason: tab.url === "" ? "This tab has no address" : undefined, run: () => copyAddress(tab.url) },
    ...(tab.kind === "terminal" ? [{ id: "end-shell", label: "End shell…", detail: "The helper starts a new one at its next step", icon: "close" as const, destructive: true, run: () => handlers.deleteTab(tab) }] : []),
  ]);
}

/** What closing a tab of each kind does, for its menu row. */
const CLOSE_DETAIL: Record<string, string> = { file: "Hides it here; it stays where it was left", terminal: "Hides it here; the shell keeps running", session: "The helper carries on" };

/** What can be done to a tab. Every drag of a tab has its keyboard path here: pin, unpin, move up, move down, move into or out of a folder, move to another workspace. */
export function tabActions(tree: NasWebTree, tab: NasWebTab, handlers: WebActionHandlers): ActionList {
  if (isSystemOwned(tree, tab.workspace_id)) {
    return agentTabActions(tab, handlers);
  }
  const tier = tierOf(tab);
  const folder = folderIdOf(tab);
  const section = sectionOf(tree, tab.workspace_id, folder, tier);
  const at = section.indexOf(tab.id);
  const alone = workspacesOf(tree).length < 2;
  const web = tab.kind === "web";
  const into = (target: string | null) => sectionOf(tree, tab.workspace_id, target, tier).length;
  const folders = foldersOf(tree, tab.workspace_id);
  const home = folder === null ? undefined : folders.find((candidate) => candidate.id === folder);
  return usable([
    tier === "temporary"
      ? { id: "pin", label: "Pin", detail: web ? "A pinned tab never closes on its own" : undefined, icon: "thumbtack", run: () => handlers.placeTab(tab.id, "pinned", folder === null ? sectionOf(tree, tab.workspace_id, null, "pinned").length : at) }
      : { id: "unpin", label: "Unpin", detail: web ? "It will close after 36 hours unused" : undefined, icon: "thumbtack", run: () => handlers.placeTab(tab.id, "temporary", folder === null ? 0 : at) },
    ...(web ? [] : [{ id: "rename", label: "Rename…", icon: "pencil" as const, run: () => handlers.renameTab(tab) }]),
    ...(tier === "pinned" && (web || tab.kind === "file" || tab.kind === "terminal") ? [{ id: "update-pinned", label: "Update pinned tab", detail: web ? "The page it is on becomes its bookmark" : "Where it is now becomes its home", icon: "thumbtack" as const, disabledReason: web && pinUpdateCase(tab) === "current" ? "Already at its pinned address" : undefined, run: () => handlers.updatePinned(tab) }] : []),
    { id: "move-up", label: "Move up", disabledReason: stuck(at, section.length, "up"), run: () => handlers.placeTab(tab.id, tier, at - 1) },
    { id: "move-down", label: "Move down", disabledReason: stuck(at, section.length, "down"), run: () => handlers.placeTab(tab.id, tier, at + 1) },
    ...folders.filter((target) => target.id !== folder).map((target) => ({ id: `move-folder:${target.id}`, label: `Move to ${target.name}`, icon: "folder" as const, run: () => handlers.placeTab(tab.id, tier, into(target.id), target.id) })),
    { id: "move-root", label: home === undefined ? "Move out of its folder" : `Move out of ${home.name}`, disabledReason: folder === null ? "It is not in a folder" : tab.kind === "session" ? "A helper session stays in a folder" : undefined, run: () => handlers.placeTab(tab.id, tier, into(null), null) },
    { id: "move-workspace", label: "Move to workspace…", detail: "Reopens the tab there, signed out of the site", icon: "layers", disabledReason: !web ? "Only a page can move to another workspace" : alone ? "There is no other workspace" : undefined, run: () => handlers.moveTab(tab) },
    "separator",
    ...(web ? [{ id: "copy-url", label: "Copy address", icon: "copy" as const, disabledReason: tab.url === "" ? "This tab has no address" : undefined, run: () => copyAddress(tab.url) }, "separator" as const] : []),
    ...(web && tab.state !== "frozen" ? [{ id: "close", label: "Close tab", detail: "Unloads the page; the tab stays where it was left", icon: "close" as const, run: () => handlers.closeTab(tab) }] : []),
    ...(!web && (tab.kind === "file" || tab.kind === "terminal") ? [{ id: "close", label: "Close tab", detail: CLOSE_DETAIL[tab.kind], icon: "close" as const, run: () => handlers.closeTab(tab) }] : []),
    { id: "delete", label: "Delete tab", detail: tab.kind === "terminal" ? "Ends its shell" : undefined, icon: "trash", destructive: true, run: () => handlers.deleteTab(tab) },
  ]);
}

/** What can be done to a folder of one of the user's workspaces. Deleting asks Nas, which refuses while the folder holds tabs. */
export function folderActions(tree: NasWebTree, workspace: NasWebWorkspace, folder: NasWebFolder, handlers: WebActionHandlers): ActionList {
  const tier: Tier = folder.pinned === true ? "pinned" : "temporary";
  const siblings = sectionOf(tree, folder.workspace_id, null, tier);
  const at = siblings.indexOf(folder.id);
  return usable([
    { id: "new-tab", label: "New tab", icon: "plus", run: () => handlers.newTabIn(workspace, folder) },
    { id: "new-terminal", label: "New terminal", icon: "terminal", run: () => handlers.newTerminalIn(workspace, folder) },
    { id: "rename", label: "Rename…", shortcut: "F2", icon: "pencil", run: () => handlers.renameFolder(folder) },
    "separator",
    tier === "temporary"
      ? { id: "pin", label: "Pin", detail: "It moves above the line", icon: "thumbtack", run: () => handlers.placeFolder(folder.id, "pinned", sectionOf(tree, folder.workspace_id, null, "pinned").length) }
      : { id: "unpin", label: "Unpin", detail: "It moves below the line", icon: "thumbtack", run: () => handlers.placeFolder(folder.id, "temporary", 0) },
    { id: "move-up", label: "Move up", disabledReason: stuck(at, siblings.length, "up"), run: () => handlers.placeFolder(folder.id, tier, at - 1) },
    { id: "move-down", label: "Move down", disabledReason: stuck(at, siblings.length, "down"), run: () => handlers.placeFolder(folder.id, tier, at + 1) },
    "separator",
    { id: "delete", label: "Delete folder", detail: "Only an empty folder can be deleted", icon: "trash", destructive: true, run: () => handlers.deleteFolder(folder) },
  ]);
}

/** What can be done to one of the user's workspaces. */
export function workspaceActions(tree: NasWebTree, workspace: NasWebWorkspace, handlers: WebActionHandlers): ActionList {
  const siblings = workspacesOf(tree);
  const at = siblings.findIndex((other) => other.id === workspace.id);
  return usable([
    { id: "new-tab", label: "New tab", icon: "plus", run: () => handlers.newTab(workspace) },
    { id: "new-terminal", label: "New terminal", icon: "terminal", run: () => handlers.newTerminalIn(workspace, null) },
    { id: "new-folder", label: "New folder", icon: "folder", run: () => handlers.newFolder(workspace) },
    { id: "rename", label: "Rename…", icon: "pencil", run: () => handlers.rename(workspace) },
    "separator",
    { id: "move-up", label: "Move up", disabledReason: stuck(at, siblings.length, "up"), run: () => handlers.placeWorkspace(workspace.id, at - 1) },
    { id: "move-down", label: "Move down", disabledReason: stuck(at, siblings.length, "down"), run: () => handlers.placeWorkspace(workspace.id, at + 1) },
    "separator",
    { id: "delete", label: "Delete workspace…", detail: "Erases its tabs, sign-ins and profile", icon: "trash", destructive: true, run: () => handlers.remove(workspace) },
  ]);
}
