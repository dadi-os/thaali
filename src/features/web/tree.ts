import { homeOf, isAway, placeOf, type Here } from "./pin";
import type { NasWebFolder, NasWebTab, NasWebTabKind, NasWebTree, NasWebWorkspace } from "../../types/nas";

const byOrder = <T extends { order: number }>(a: T, b: T) => a.order - b.order;

/** Whether a workspace is an agent's: system-owned, never part of the user's list, and refused every change by Nas. */
export function isAgentWorkspace(workspace: NasWebWorkspace): boolean {
  return workspace.owner !== undefined;
}

/** The user's own workspaces in order: the flat list he creates, renames, moves and deletes. */
export function workspacesOf(tree: NasWebTree): NasWebWorkspace[] {
  return tree.workspaces.filter((workspace) => !isAgentWorkspace(workspace)).sort(byOrder);
}

/** The agents' workspaces worth showing, in order: only those Nas marks live. The rest are in the tree but hidden. */
export function liveAgentWorkspaces(tree: NasWebTree): NasWebWorkspace[] {
  return tree.workspaces.filter((workspace) => isAgentWorkspace(workspace) && workspace.live === true).sort(byOrder);
}

/** The live agent tabs the Agents area lists, grouped under the workspace of the agent that owns them in the workspaces' order; an agent whose workspace holds no tab is not listed. */
export function agentTabGroups(tree: NasWebTree): Array<{ workspace: NasWebWorkspace; tabs: NasWebTab[] }> {
  return liveAgentWorkspaces(tree)
    .map((workspace) => ({ workspace, tabs: tree.tabs.filter((tab) => tab.workspace_id === workspace.id).sort(byOrder) }))
    .filter((group) => group.tabs.length > 0);
}

/** Whether the workspace `id` is system-owned (an agent's), so every change to it, and to the tabs in it, is one Nas refuses. */
export function isSystemOwned(tree: NasWebTree, id: string): boolean {
  const found = tree.workspaces.find((workspace) => workspace.id === id);
  return found !== undefined && isAgentWorkspace(found);
}

/** The folders of a user workspace, in order. */
export function foldersOf(tree: NasWebTree, workspaceId: string): NasWebFolder[] {
  return tree.folders.filter((folder) => folder.workspace_id === workspaceId).sort(byOrder);
}

/** The folder a tab sits in, null at the workspace's root. */
export function folderIdOf(tab: NasWebTab): string | null {
  return tab.folder_id === undefined || tab.folder_id === "" ? null : tab.folder_id;
}

/** The tabs of one place in a workspace, `folder` null being its root, in order: the pinned ones above the divider (or first in a folder) and the temporary ones below. */
export function tabsOf(tree: NasWebTree, workspaceId: string, folder: string | null = null): { pinned: NasWebTab[]; temporary: NasWebTab[] } {
  const tabs = tree.tabs.filter((tab) => tab.workspace_id === workspaceId && folderIdOf(tab) === folder).sort(byOrder);
  return { pinned: tabs.filter((tab) => tab.pinned), temporary: tabs.filter((tab) => !tab.pinned) };
}

/** The tab's own siblings: the place it sits in, by tier. */
export function siblingsOf(tree: NasWebTree, tab: NasWebTab): { pinned: NasWebTab[]; temporary: NasWebTab[] } {
  return tabsOf(tree, tab.workspace_id, folderIdOf(tab));
}

/** One line at the top of a workspace: a root tab or a folder. */
export type RootEntry = { kind: "tab"; tab: NasWebTab } | { kind: "folder"; folder: NasWebFolder };

/** The tabs of a folder in order, whatever their `pinned` flag (inside a folder it means bookmark and expiry only). */
export function folderTabs(tree: NasWebTree, workspaceId: string, folder: string): NasWebTab[] {
  return tree.tabs.filter((tab) => tab.workspace_id === workspaceId && folderIdOf(tab) === folder).sort(byOrder);
}

/** The top of a workspace: root tabs and folders of every kind in one ordered list per tier, the only line between them being the pinned and temporary one. */
export function rootEntries(tree: NasWebTree, workspaceId: string): { pinned: RootEntry[]; temporary: RootEntry[] } {
  const entries: RootEntry[] = [
    ...tree.tabs.filter((tab) => tab.workspace_id === workspaceId && folderIdOf(tab) === null).map((tab): RootEntry => ({ kind: "tab", tab })),
    ...foldersOf(tree, workspaceId).map((folder): RootEntry => ({ kind: "folder", folder })),
  ];
  const orderOf = (entry: RootEntry) => (entry.kind === "tab" ? entry.tab.order : entry.folder.order);
  const pinnedOf = (entry: RootEntry) => (entry.kind === "tab" ? entry.tab.pinned : entry.folder.pinned === true);
  const sorted = entries.sort((a, b) => orderOf(a) - orderOf(b));
  return { pinned: sorted.filter(pinnedOf), temporary: sorted.filter((entry) => !pinnedOf(entry)) };
}

/** Every tab of a workspace in the order the sidebar shows them: each tier's entries as listed, a folder's tabs following it. */
export function visualTabs(tree: NasWebTree, workspaceId: string): NasWebTab[] {
  const root = rootEntries(tree, workspaceId);
  return [...root.pinned, ...root.temporary].flatMap((entry) => (entry.kind === "tab" ? [entry.tab] : folderTabs(tree, workspaceId, entry.folder.id)));
}

/** The two places a tab can sit in its workspace: the pinned list or the temporary list. */
export type Tier = "pinned" | "temporary";

/** The tier a tab sits in. */
export function tierOf(tab: NasWebTab): Tier {
  return tab.pinned ? "pinned" : "temporary";
}

/** Where `id` goes among `ids` once it is taken out, so that it sits before or after `target`. */
export function insertIndex(ids: readonly string[], id: string, target: string, edge: "before" | "after"): number {
  const rest = ids.filter((other) => other !== id);
  const at = rest.indexOf(target);
  return at < 0 ? rest.length : edge === "before" ? at : at + 1;
}

/** `ids` with `id` taken out and put back at `index` of what is left. */
export function placed(ids: readonly string[], id: string, index: number): string[] {
  const rest = ids.filter((other) => other !== id);
  rest.splice(Math.max(0, Math.min(index, rest.length)), 0, id);
  return rest;
}

/** The same entries renumbered 0, 1, 2... in the order of `ids`. */
function renumbered<T extends { id: string; order: number }>(entries: readonly T[], ids: readonly string[]): T[] {
  return entries.map((entry) => {
    const order = ids.indexOf(entry.id);
    return order < 0 ? entry : { ...entry, order };
  });
}

/** The tree with a user workspace at position `index` among the user workspaces. */
export function withWorkspaceAt(tree: NasWebTree, id: string, index: number): NasWebTree {
  return { ...tree, workspaces: renumbered(tree.workspaces, placed(workspacesOf(tree).map((workspace) => workspace.id), id, index)) };
}

/** The ids of one section of a workspace in order: a folder's tabs (whatever their flag), or a tier of the root, whose root tabs and folders are one list. */
export function sectionOf(tree: NasWebTree, workspaceId: string, folder: string | null, tier: Tier): string[] {
  if (folder !== null) {
    return folderTabs(tree, workspaceId, folder).map((tab) => tab.id);
  }
  return rootEntries(tree, workspaceId)[tier].map((entry) => (entry.kind === "tab" ? entry.tab.id : entry.folder.id));
}

/** The tree with the tabs and folders named by `ids` numbered 0, 1, 2... in that order. */
function numbered(tree: NasWebTree, ids: readonly string[]): NasWebTree {
  const at = (id: string) => ids.indexOf(id);
  return { ...tree, tabs: tree.tabs.map((tab) => (at(tab.id) < 0 ? tab : { ...tab, order: at(tab.id) })), folders: tree.folders.map((folder) => (at(folder.id) < 0 ? folder : { ...folder, order: at(folder.id) })) };
}

/** The tree with `id` (a root tab or a folder) put in `section` of its new place at `index`, and the section it left numbered again. */
function withEntryIn(tree: NasWebTree, workspaceId: string, id: string, from: { folder: string | null; tier: Tier }, to: { folder: string | null; tier: Tier }, index: number): NasWebTree {
  const placedIds = placed(sectionOf(tree, workspaceId, to.folder, to.tier), id, index);
  const there = numbered(tree, placedIds);
  const same = from.folder === to.folder && (to.folder !== null || from.tier === to.tier);
  return same ? there : numbered(there, sectionOf(there, workspaceId, from.folder, from.tier).filter((other) => other !== id));
}

/** The tree with a folder in `tier` of the workspace's root at `index` among its root tabs and folders; the tier it left is numbered again. */
export function withFolderIn(tree: NasWebTree, id: string, tier: Tier, index: number): NasWebTree {
  const moving = tree.folders.find((folder) => folder.id === id);
  if (moving === undefined) {
    return tree;
  }
  const from = { folder: null, tier: moving.pinned === true ? "pinned" : "temporary" } as const;
  const flagged = { ...tree, folders: tree.folders.map((folder) => (folder.id === id ? { ...folder, pinned: tier === "pinned" } : folder)) };
  return withEntryIn(flagged, moving.workspace_id, id, from, { folder: null, tier }, index);
}

/**
 * The tree with a tab at `index` of its new section: a tier of the root (where tabs and folders are one list) or a folder (whose tabs are one list whatever their flag, the tab keeping its own);
 * the section it left is numbered again.
 */
export function withTabIn(tree: NasWebTree, id: string, tier: Tier, index: number, folder: string | null): NasWebTree {
  const moving = tree.tabs.find((tab) => tab.id === id);
  if (moving === undefined) {
    return tree;
  }
  const { folder_id: _left, ...rest } = moving;
  const moved = { ...rest, pinned: folder === null ? tier === "pinned" : moving.pinned, ...(folder === null ? {} : { folder_id: folder }) };
  const held = { ...tree, tabs: tree.tabs.map((tab) => (tab.id === id ? moved : tab)) };
  const from = { folder: folderIdOf(moving), tier: tierOf(moving) };
  return withEntryIn(held, moving.workspace_id, id, from, { folder, tier: folder === null ? tier : tierOf(moved) }, index);
}

/** The tab the one at `index` of a section sits after, for Nas's `after`; null when it is first. */
export function afterOf(section: readonly string[], id: string, index: number): string | null {
  const ids = placed(section, id, index);
  const at = ids.indexOf(id);
  return at <= 0 ? null : ids[at - 1]!;
}

/** The words for time left: "42 min", "3 h 10 min", "2 days". */
export function leftWords(msLeft: number): string {
  const minutes = Math.max(1, Math.round(msLeft / 60_000));
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 48) {
    return minutes % 60 === 0 ? `${hours} h` : `${hours} h ${minutes % 60} min`;
  }
  return `${Math.round(hours / 24)} days`;
}

/** What a tab is called where only its page's identity is wanted: the host of its address (`domain` from Nas, else read from the address), or "New tab" for a blank page. */
export function tabDomain(tab: NasWebTab): string {
  if (tab.domain !== undefined && tab.domain !== "") {
    return tab.domain.replace(/^www\./, "");
  }
  return tab.url === "" || tab.url === "about:blank" ? "New tab" : tabHost(tab).replace(/^www\./, "");
}

/** What each kind of tab is called when it has no name of its own. */
const KIND_NAME: Record<NasWebTabKind, string> = { web: "New tab", file: "File", terminal: "Terminal", session: "Helper session", unsupported: "Unsupported tab" };

/** The last part of a box path, `file://Projects/course/notes.md` being `notes.md`. */
function basename(path: string): string {
  return path.replace(/\/+$/, "").split("/").pop() ?? path;
}

/** What to call a tab: its title, else its address's host, else "New tab". A file, terminal or session tab is called by its title, else its file's name, else its kind. */
export function tabName(tab: NasWebTab, here: Here = {}): string {
  if (tab.kind !== "web") {
    if (tab.pinned && (tab.kind === "file" || tab.kind === "terminal") && homeOf(tab) !== "") {
      // A pinned file or terminal at home is called by its home; away, by the file, folder or directory it is at.
      const named = basename(isAway(tab, here) ? placeOf(tab, here) : homeOf(tab));
      return named === "" ? KIND_NAME[tab.kind] : tab.kind === "file" ? decodeURIComponent(named) : named;
    }
    return tab.title !== "" ? tab.title : tab.path !== undefined && tab.path !== "" ? basename(tab.path) : KIND_NAME[tab.kind];
  }
  // A pinned tab at its bookmark is called by the bookmark's site; away from it, by the page it is on.
  if (tab.pinned && tab.pinned_url !== undefined && tab.pinned_url !== "" && tab.url === tab.pinned_url) {
    try {
      return new URL(tab.pinned_url).host.replace(/^www\./, "") || tab.title;
    } catch {
      // not an address: the title below
    }
  }
  if (tab.title !== "") {
    return tab.title;
  }
  try {
    return new URL(tab.url).host || "New tab";
  } catch {
    return tab.url === "" ? "New tab" : tab.url;
  }
}

/** The host of a tab's address, for words such as "signed out of github.com"; the whole address when it has none. */
export function tabHost(tab: NasWebTab): string {
  try {
    return new URL(tab.url).host || tab.url;
  } catch {
    return tab.url;
  }
}
