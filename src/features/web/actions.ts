import { copyText } from "../../shared/desktop/clipboard";
import { note } from "../../contexts/note";
import { TAB_SCHEME } from "../../shared/lib/content/tabLink";
import { tidyActions, type ActionList } from "../../shared/interaction/actions";
import type { NasWebFolder, NasWebTab, NasWebTree, NasWebWorkspace } from "../../types/nas";
import { homeName, homeOf, isAway, pinUpdateCase, type Here } from "./pin";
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
  rename: (workspace: NasWebWorkspace) => void;
  remove: (workspace: NasWebWorkspace) => void;
  closeTab: (tab: NasWebTab) => void;
  /** Asks for a new name for a file or terminal tab. */
  /** Deletes a tab for good (Cmd+Z brings it back). */
  deleteTab: (tab: NasWebTab) => void;
  /** Update pinned tab: the page it is on becomes the bookmark, or the bookmark's address is asked for. */
  updatePinned: (tab: NasWebTab) => void;
  placeWorkspace: (id: string, index: number) => void;
  /** Puts a tab at `index` of `tier` in `folder` (null is the root); left out, it stays in its folder. */
  placeTab: (id: string, tier: Tier, index: number, folder?: string | null) => void;
  renameFolder: (folder: NasWebFolder) => void;
  deleteFolder: (folder: NasWebFolder) => void;
  placeFolder: (id: string, index: number) => void;
  /** Moves a page tab to another workspace, where it stays pinned or temporary as it was (as dropping it on that workspace's row does). */
  /** Sends a page tab to another workspace: to `place` there when given, else last among the tabs of its tier. */
  moveTab: (id: string, workspace: string, place?: { tier: Tier; folder: string | null; index: number }) => void;
  /** Takes a pinned tab back to its pin: the page to its bookmark, a file tab to its file or folder, a terminal to its directory. */
  returnHome: (tab: NasWebTab) => void;
};

/** A keyboard move of the focused row (Alt with an arrow): one place up or down, into the folder above it, out of its folder; with Shift, a page tab to the workspace above or below. */
export type NudgeWay = "up" | "down" | "in" | "out" | "workspace-up" | "workspace-down";

/**
 * A menu with only what can be done now: a row that could not run is left out, not shown dead, and no separator is left stranded. A quick action stays,
 * dimmed, so the glyphs of the strip stand in the same places whatever the moment allows.
 */
export function usable(list: ActionList): ActionList {
  return tidyActions(list.filter((entry) => entry === "separator" || entry.disabledReason === undefined || entry.quick === true));
}

/** What can be done to a tab of an agent's workspace: copy its address (a click opens it). Nas refuses everything else with `workspace_system_owned` (and the tab ends by itself an hour after its last use), so nothing else is offered. */
function agentTabActions(tab: NasWebTab, handlers: WebActionHandlers): ActionList {
  return usable([
    { id: "copy-url", label: "Copy address", icon: "copy", disabledReason: tab.url === "" ? "This tab has no address" : undefined, run: () => copyAddress(tab.url) },
    ...(tab.kind === "terminal" ? [{ id: "end-shell", label: "End shell", detail: "The helper starts a new one at its next step", icon: "close" as const, destructive: true, confirm: endsWork(tab), run: () => handlers.deleteTab(tab) }] : []),
  ]);
}

/** What deleting a terminal tab asks first, when its shell is running something: ending it cannot be taken back. Undefined when nothing is lost. */
export function endsWork(tab: NasWebTab): string | undefined {
  return tab.kind === "terminal" && tab.terminal?.busy === true ? "Press again to end it" : undefined;
}

/** What closing a terminal tab asks first, when its shell is running something: closing cancels it, which cannot be taken back. Undefined when nothing is lost. */
export function cancelsWork(tab: NasWebTab): string | undefined {
  return tab.kind === "terminal" && tab.terminal?.busy === true ? "Press again to cancel it" : undefined;
}

/** What deleting a workspace erases for good, said under its armed row. */
export function erases(tree: NasWebTree, workspace: NasWebWorkspace): string {
  const tabs = tree.tabs.filter((tab) => tab.workspace_id === workspace.id).length;
  return tabs === 0 ? "Erases its sign-ins" : `Erases ${tabs === 1 ? "1 tab" : `${tabs} tabs`} and sign-ins`;
}

/** The chords of File ▸ Close Tab and Delete Tab, which act on the tab on show: its menus and buttons say them, and so does the ask before a running command is cancelled or a running shell ended. */
export const CLOSE_TAB_CHORD = "mod+shift+w";
export const DELETE_TAB_CHORD = "mod+alt+w";

/** What closing a tab of each kind does, for its menu row. */
const CLOSE_DETAIL: Record<string, string> = { file: "Hides it here; it stays where it was left", terminal: "Hides it here; the shell stays", session: "The helper carries on" };

/**
 * What can be done to a tab that no gesture does: a drag pins, unpins, reorders and files it (and moves it to another workspace), a click opens it and a
 * double-click takes a pinned tab home, so none of those is a menu row; Return to is, being the double-click's. `here` is where a file tab is now, and `shown` whether the tab is the one on show, which the Close Tab and Delete Tab chords act on.
 */
export function tabActions(tree: NasWebTree, tab: NasWebTab, handlers: WebActionHandlers, here: Here = {}, shown = false): ActionList {
  if (isSystemOwned(tree, tab.workspace_id)) {
    return agentTabActions(tab, handlers);
  }
  const tier = tierOf(tab);
  const web = tab.kind === "web";
  return usable([
    ...(homeOf(tab) !== "" ? [{ id: "return-home", label: `Return to ${homeName(tab)}`, icon: "back" as const, disabledReason: isAway(tab, here) ? undefined : "Already there", run: () => handlers.returnHome(tab) }] : []),
    ...(tier === "pinned" && (web || tab.kind === "file" || tab.kind === "terminal") ? [{ id: "update-pinned", label: "Update pinned tab", detail: web ? "The page it is on becomes its bookmark" : "Where it is now becomes its home", icon: "thumbtack" as const, disabledReason: web && pinUpdateCase(tab) === "current" ? "Already at its pinned address" : undefined, run: () => handlers.updatePinned(tab) }] : []),
    "separator",
    ...(web ? [{ id: "copy-url", label: "Copy address", icon: "copy" as const, disabledReason: tab.url === "" ? "This tab has no address" : undefined, run: () => copyAddress(tab.url) }, "separator" as const] : []),
    ...(web && tab.state !== "frozen" ? [{ id: "close", label: "Close tab", detail: "Unloads the page; the tab stays where it was left", icon: "close" as const, quick: true, ...(shown ? { shortcut: CLOSE_TAB_CHORD } : {}), run: () => handlers.closeTab(tab) }] : []),
    ...(!web && (tab.kind === "file" || tab.kind === "terminal") ? [{ id: "close", label: "Close tab", detail: cancelsWork(tab) === undefined ? CLOSE_DETAIL[tab.kind] : "Cancels what it is running and hides it here; the shell stays", icon: "close" as const, quick: cancelsWork(tab) === undefined, confirm: cancelsWork(tab), ...(shown ? { shortcut: CLOSE_TAB_CHORD } : {}), run: () => handlers.closeTab(tab) }] : []),
    { id: "delete", label: "Delete tab", detail: tab.kind === "terminal" ? "Ends its shell" : undefined, icon: "trash", destructive: true, confirm: endsWork(tab), ...(shown ? { shortcut: DELETE_TAB_CHORD } : {}), run: () => handlers.deleteTab(tab) },
  ]);
}

/**
 * The keyboard's way to what dragging a tab does (Alt with an arrow on its focused row): up and down move it within its list, and past the end of
 * one cross the divider as a drag does (up from the first temporary tab pins it at the end of the pinned, down from the last pinned root tab unpins
 * it to the top of the temporary); in files a pinned root tab into the folder just above it, out puts a tab back at the root just after its folder;
 * workspace-up and -down move a page tab to the neighbouring workspace of the user's, as dropping it on that row does. A move that cannot be made does nothing.
 */
export function nudgeTab(tree: NasWebTree, tab: NasWebTab, handlers: WebActionHandlers, way: NudgeWay): void {
  if (isSystemOwned(tree, tab.workspace_id)) {
    return;
  }
  const tier = tierOf(tab);
  const folder = folderIdOf(tab);
  const section = sectionOf(tree, tab.workspace_id, folder, tier);
  const at = section.indexOf(tab.id);
  const root = sectionOf(tree, tab.workspace_id, null, "pinned");
  const folders = foldersOf(tree, tab.workspace_id);
  if (way === "workspace-up" || way === "workspace-down") {
    const mine = workspacesOf(tree).filter((member) => !isSystemOwned(tree, member.id));
    const to = mine[mine.findIndex((member) => member.id === tab.workspace_id) + (way === "workspace-up" ? -1 : 1)];
    if (tab.kind === "web" && to !== undefined) {
      handlers.moveTab(tab.id, to.id);
    }
  } else if (way === "up" && at > 0) {
    handlers.placeTab(tab.id, tier, at - 1);
  } else if (way === "up" && tier === "temporary") {
    handlers.placeTab(tab.id, "pinned", root.length, null);
  } else if (way === "down" && at < section.length - 1) {
    handlers.placeTab(tab.id, tier, at + 1);
  } else if (way === "down" && tier === "pinned" && folder === null) {
    handlers.placeTab(tab.id, "temporary", 0);
  } else if (way === "in" && tier === "pinned" && folder === null) {
    const above = folders.find((candidate) => candidate.id === root[at - 1]);
    if (above !== undefined) {
      handlers.placeTab(tab.id, "pinned", sectionOf(tree, tab.workspace_id, above.id, "pinned").length, above.id);
    }
  } else if (way === "out" && folder !== null && tab.kind !== "session") {
    handlers.placeTab(tab.id, "pinned", root.indexOf(folder) + 1, null);
  }
}

/** Alt with up or down on a focused folder or workspace row: one place up or down among its siblings, as dragging it does; nothing past an end. */
function nudgeAmong(siblings: string[], id: string, way: NudgeWay, place: (index: number) => void): void {
  const at = siblings.indexOf(id);
  const to = way === "up" ? at - 1 : way === "down" ? at + 1 : -1;
  if (at >= 0 && to >= 0 && to < siblings.length) {
    place(to);
  }
}

/** The keyboard's way to reordering a folder among the pinned root rows. */
export function nudgeFolder(tree: NasWebTree, folder: NasWebFolder, handlers: WebActionHandlers, way: NudgeWay): void {
  nudgeAmong(sectionOf(tree, folder.workspace_id, null, "pinned"), folder.id, way, (index) => handlers.placeFolder(folder.id, index));
}

/** The keyboard's way to reordering a workspace. */
export function nudgeWorkspace(tree: NasWebTree, workspace: NasWebWorkspace, handlers: WebActionHandlers, way: NudgeWay): void {
  nudgeAmong(workspacesOf(tree).map((member) => member.id), workspace.id, way, (index) => handlers.placeWorkspace(workspace.id, index));
}

/** What can be done to a folder of one of the user's workspaces (dragging reorders it). Deleting asks Nas, which refuses while the folder holds tabs. */
export function folderActions(folder: NasWebFolder, handlers: WebActionHandlers): ActionList {
  return usable([
    { id: "rename", label: "Rename", shortcut: "F2", icon: "pencil", quick: true, run: () => handlers.renameFolder(folder) },
    "separator",
    { id: "delete", label: "Delete folder", detail: "Only an empty folder can be deleted", icon: "trash", destructive: true, run: () => handlers.deleteFolder(folder) },
  ]);
}

/** What can be done to one of the user's workspaces (dragging reorders it). */
export function workspaceActions(tree: NasWebTree, workspace: NasWebWorkspace, handlers: WebActionHandlers): ActionList {
  return usable([
    { id: "rename", label: "Rename", shortcut: "F2", icon: "pencil", quick: true, run: () => handlers.rename(workspace) },
    "separator",
    { id: "delete", label: "Delete workspace", detail: erases(tree, workspace), icon: "trash", destructive: true, confirm: "Press again to delete", run: () => handlers.remove(workspace) },
  ]);
}
