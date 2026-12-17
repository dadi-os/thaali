import { copyText } from "../../shared/desktop/clipboard";
import type { ActionList } from "../../shared/interaction/actions";
import type { NasWebGroup, NasWebTab, NasWebTree, NasWebWorkspace } from "../../types/nas";
import { favoritesOf, groupsOf, tabsOf, tierOf, workspacesOf, type Tier } from "./tree";

/** What the sidebar's actions ask of the sidebar: each opens a dialog or sends a change, so the lists stay plain data about one noun. */
export type WebActionHandlers = {
  newTab: (workspace: NasWebWorkspace) => void;
  newWorkspace: (group: NasWebGroup) => void;
  rename: (target: { kind: "workspace"; workspace: NasWebWorkspace } | { kind: "group"; group: NasWebGroup }) => void;
  remove: (target: { kind: "workspace"; workspace: NasWebWorkspace } | { kind: "group"; group: NasWebGroup }) => void;
  moveWorkspace: (workspace: NasWebWorkspace) => void;
  moveTab: (tab: NasWebTab) => void;
  closeTab: (tab: NasWebTab) => void;
  placeGroup: (id: string, index: number) => void;
  placeWorkspace: (id: string, group: string | null, index: number) => void;
  placeTab: (id: string, tier: Tier, index: number) => void;
  toggleGroup: (group: NasWebGroup) => void;
};

/** The reason a row cannot move one place `up` or `down` in a list of `size` from `at`, or undefined when it can. */
function stuck(at: number, size: number, direction: "up" | "down"): string | undefined {
  if (direction === "up") {
    return at <= 0 ? "Already first" : undefined;
  }
  return at >= size - 1 ? "Already last" : undefined;
}

/** What can be done to a tab. Every drag of a tab has its keyboard path here: pin, unpin, favorite, move up, move down, move to another workspace. */
export function tabActions(tree: NasWebTree, tab: NasWebTab, handlers: WebActionHandlers): ActionList {
  const sections = tabsOf(tree, tab.workspace_id);
  const tier = tierOf(tab);
  const section = tier === "favorites" ? favoritesOf(tree) : sections[tier];
  const at = section.findIndex((other) => other.id === tab.id);
  const alone = tree.workspaces.length < 2;
  return [
    tier === "temporary"
      ? { id: "pin", label: "Pin", detail: "A pinned tab never closes on its own", icon: "thumbtack", run: () => handlers.placeTab(tab.id, "pinned", sections.pinned.length) }
      : { id: "unpin", label: "Unpin", detail: "It will close after 36 hours unused", icon: "thumbtack", run: () => handlers.placeTab(tab.id, "temporary", 0) },
    tier === "favorites"
      ? { id: "unfavorite", label: "Remove from favorites", detail: "It stays pinned in its workspace", icon: "star", run: () => handlers.placeTab(tab.id, "pinned", sections.pinned.length) }
      : { id: "favorite", label: "Add to favorites", detail: "Shown above every workspace", icon: "star", run: () => handlers.placeTab(tab.id, "favorites", favoritesOf(tree).length) },
    { id: "move-up", label: tier === "favorites" ? "Move earlier" : "Move up", disabledReason: stuck(at, section.length, "up"), run: () => handlers.placeTab(tab.id, tier, at - 1) },
    { id: "move-down", label: tier === "favorites" ? "Move later" : "Move down", disabledReason: stuck(at, section.length, "down"), run: () => handlers.placeTab(tab.id, tier, at + 1) },
    { id: "move-workspace", label: "Move to workspace…", detail: "Reopens the tab there, signed out of the site", icon: "layers", disabledReason: alone ? "There is no other workspace" : undefined, run: () => handlers.moveTab(tab) },
    "separator",
    { id: "copy-url", label: "Copy address", icon: "copy", disabledReason: tab.url === "" ? "This tab has no address" : undefined, run: () => copyText(tab.url) },
    "separator",
    { id: "close", label: "Close tab", icon: "close", destructive: true, run: () => handlers.closeTab(tab) },
  ];
}

/** What can be done to a workspace. */
export function workspaceActions(tree: NasWebTree, workspace: NasWebWorkspace, handlers: WebActionHandlers): ActionList {
  const siblings = workspacesOf(tree, workspace.group_id);
  const at = siblings.findIndex((other) => other.id === workspace.id);
  return [
    { id: "new-tab", label: "New tab", icon: "plus", run: () => handlers.newTab(workspace) },
    { id: "rename", label: "Rename…", icon: "pencil", run: () => handlers.rename({ kind: "workspace", workspace }) },
    "separator",
    { id: "move-up", label: "Move up", disabledReason: stuck(at, siblings.length, "up"), run: () => handlers.placeWorkspace(workspace.id, workspace.group_id, at - 1) },
    { id: "move-down", label: "Move down", disabledReason: stuck(at, siblings.length, "down"), run: () => handlers.placeWorkspace(workspace.id, workspace.group_id, at + 1) },
    { id: "move-group", label: "Move to group…", icon: "folder", disabledReason: tree.groups.length < 1 || (tree.groups.length === 1 && workspace.group_id !== null) ? "There is no other group" : undefined, run: () => handlers.moveWorkspace(workspace) },
    "separator",
    { id: "delete", label: "Delete workspace…", detail: "Erases its tabs, sign-ins and profile", icon: "trash", destructive: true, run: () => handlers.remove({ kind: "workspace", workspace }) },
  ];
}

/** What can be done to a group. */
export function groupActions(tree: NasWebTree, group: NasWebGroup, collapsed: boolean, handlers: WebActionHandlers): ActionList {
  const groups = groupsOf(tree);
  const at = groups.findIndex((other) => other.id === group.id);
  return [
    { id: "new-workspace", label: "New workspace", icon: "plus", run: () => handlers.newWorkspace(group) },
    { id: "rename", label: "Rename…", icon: "pencil", run: () => handlers.rename({ kind: "group", group }) },
    { id: "toggle", label: collapsed ? "Expand" : "Collapse", run: () => handlers.toggleGroup(group) },
    "separator",
    { id: "move-up", label: "Move up", disabledReason: stuck(at, groups.length, "up"), run: () => handlers.placeGroup(group.id, at - 1) },
    { id: "move-down", label: "Move down", disabledReason: stuck(at, groups.length, "down"), run: () => handlers.placeGroup(group.id, at + 1) },
    "separator",
    { id: "delete", label: "Delete group…", detail: "Erases every workspace in it", icon: "trash", destructive: true, run: () => handlers.remove({ kind: "group", group }) },
  ];
}
