import { BOX_HOME } from "../../shared/lib/content/fileLink";
import { placeOf, type Here } from "./pin";
import { plainOf } from "./kinds";
import type { NasWebFolder, NasWebTab, NasWebTree, NasWebWorkspace } from "../../types/nas";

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

/** Whether a tab is a pane of a composed tab: it has no row and no seat of its own, and is listed only through the composed tab it is in. */
export function isPane(tab: Pick<NasWebTab, "composed_in">): boolean {
  return tab.composed_in !== undefined && tab.composed_in !== "";
}

/** The folders of a user workspace, in order. */
export function foldersOf(tree: NasWebTree, workspaceId: string): NasWebFolder[] {
  return tree.folders.filter((folder) => folder.workspace_id === workspaceId).sort(byOrder);
}

/** The folder a tab sits in, null at the workspace's root. */
export function folderIdOf(tab: NasWebTab): string | null {
  return tab.folder_id === undefined || tab.folder_id === "" ? null : tab.folder_id;
}

/** The tabs of one place in a workspace, `folder` null being its root, in order: the pinned ones above the divider and the temporary ones below. A folder holds pinned tabs only. */
export function tabsOf(tree: NasWebTree, workspaceId: string, folder: string | null = null): { pinned: NasWebTab[]; temporary: NasWebTab[] } {
  const tabs = tree.tabs.filter((tab) => tab.workspace_id === workspaceId && folderIdOf(tab) === folder && !isPane(tab)).sort(byOrder);
  return { pinned: tabs.filter((tab) => tab.pinned), temporary: tabs.filter((tab) => !tab.pinned) };
}

/** The tab's own siblings: the place it sits in, by tier. */
export function siblingsOf(tree: NasWebTree, tab: NasWebTab): { pinned: NasWebTab[]; temporary: NasWebTab[] } {
  return tabsOf(tree, tab.workspace_id, folderIdOf(tab));
}

/** One line at the top of a workspace: a root tab or a folder. */
export type RootEntry = { kind: "tab"; tab: NasWebTab } | { kind: "folder"; folder: NasWebFolder };

/** The tabs of a folder in order; each is pinned. */
export function folderTabs(tree: NasWebTree, workspaceId: string, folder: string): NasWebTab[] {
  return tree.tabs.filter((tab) => tab.workspace_id === workspaceId && folderIdOf(tab) === folder && !isPane(tab)).sort(byOrder);
}

/** The top of a workspace: the pinned tier is its pinned root tabs and every folder in one ordered list, the temporary tier its temporary root tabs. */
export function rootEntries(tree: NasWebTree, workspaceId: string): { pinned: RootEntry[]; temporary: RootEntry[] } {
  const entries: RootEntry[] = [
    ...tree.tabs.filter((tab) => tab.workspace_id === workspaceId && folderIdOf(tab) === null && !isPane(tab)).map((tab): RootEntry => ({ kind: "tab", tab })),
    ...foldersOf(tree, workspaceId).map((folder): RootEntry => ({ kind: "folder", folder })),
  ];
  const orderOf = (entry: RootEntry) => (entry.kind === "tab" ? entry.tab.order : entry.folder.order);
  const pinnedOf = (entry: RootEntry) => entry.kind === "folder" || entry.tab.pinned;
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

/** The ids of one section of a workspace in order: a folder's tabs, or a tier of the root, whose pinned tier lists root tabs and folders as one. */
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

/** The tree with a folder at `index` among the pinned root tabs and folders of its workspace. */
export function withFolderIn(tree: NasWebTree, id: string, index: number): NasWebTree {
  const moving = tree.folders.find((folder) => folder.id === id);
  return moving === undefined ? tree : numbered(tree, placed(sectionOf(tree, moving.workspace_id, null, "pinned"), id, index));
}

/**
 * The tree with a tab at `index` of its new section: a tier of the root (the pinned tier lists tabs and folders as one) or a folder, which pins it; the section it left is numbered again.
 */
export function withTabIn(tree: NasWebTree, id: string, tier: Tier, index: number, folder: string | null): NasWebTree {
  const moving = tree.tabs.find((tab) => tab.id === id);
  if (moving === undefined) {
    return tree;
  }
  const { folder_id: _left, ...rest } = moving;
  const moved = { ...rest, pinned: folder === null ? tier === "pinned" : true, ...(folder === null ? {} : { folder_id: folder }) };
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

/** A page's domain, read from the address it is on now (the box's own `domain` can be a step behind a page open here, so it only stands in for a missing address), or "Blank page". */
export function tabDomain(tab: NasWebTab): string {
  const host = tab.url === "" || tab.url === "about:blank" ? (tab.domain ?? "") : tabHost(tab);
  return host === "" ? "Blank page" : host.replace(/^www\./, "");
}

/** The last part of a box path, `file://Projects/course/notes.md` being `notes.md`. */
function basename(path: string): string {
  return path.replace(/\/+$/, "").split("/").pop() ?? path;
}

/** A shell's directory in one word: its last folder, `~` at the box home. */
function directoryName(cwd: string): string {
  return cwd.replace(/\/+$/, "") === BOX_HOME ? "~" : basename(cwd) || "/";
}

/**
 * What a tab is called, always from what it shows and never typed by anyone: a page's domain, the file or folder a file tab is at, and in a terminal the command
 * that is running, else its shell's directory. `here` is where a file tab is now. Any other kind is called by its title, else its kind.
 */
export function tabName(tab: NasWebTab, here: Here = {}): string {
  switch (tab.kind) {
    case "web":
      return tabDomain(tab);
    case "file": {
      const name = basename(placeOf(tab, here).replace(/#.*$/, ""));
      return name === "" ? plainOf(tab).name : decodeURIComponent(name);
    }
    case "terminal": {
      const { busy, command, cwd } = tab.terminal ?? {};
      return busy === true && command !== undefined && command !== "" ? command : cwd !== undefined && cwd !== "" ? directoryName(cwd) : plainOf(tab).name;
    }
    case "composed":
      return tab.name !== undefined && tab.name !== "" ? tab.name : plainOf(tab).name;
    default:
      return tab.title !== "" ? tab.title : plainOf(tab).name;
  }
}

/** What a tab is about in words, for a link to it and for search, where a domain alone says too little: the page's title, else {@link tabName}. */
export function tabTitle(tab: NasWebTab, here: Here = {}): string {
  return tab.kind === "web" && tab.title.trim() !== "" ? tab.title.trim() : tabName(tab, here);
}

/** The host of a tab's address, for words such as "signed out of github.com"; the whole address when it has none. */
export function tabHost(tab: NasWebTab): string {
  try {
    return new URL(tab.url).host || tab.url;
  } catch {
    return tab.url;
  }
}

/** `base` when no name in `taken` is it, else `base 2`, `base 3` and on: the first that is free, compared without regard to case. */
export function uniqueName(base: string, taken: readonly string[]): string {
  const used = new Set(taken.map((name) => name.toLowerCase()));
  let n = 1;
  let name = base;
  while (used.has(name.toLowerCase())) {
    n += 1;
    name = `${base} ${n}`;
  }
  return name;
}
