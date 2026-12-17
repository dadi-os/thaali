import type { NasWebGroup, NasWebTab, NasWebTree, NasWebWorkspace } from "../../types/nas";

/** A temporary tab is called out as closing soon when it has this long left, in ms. */
export const EXPIRING_SOON_MS = 60 * 60 * 1000;

const byOrder = <T extends { order: number }>(a: T, b: T) => a.order - b.order;

/** The groups in order. */
export function groupsOf(tree: NasWebTree): NasWebGroup[] {
  return [...tree.groups].sort(byOrder);
}

/** A group's workspaces in order; with null, those at the top level. */
export function workspacesOf(tree: NasWebTree, groupId: string | null): NasWebWorkspace[] {
  return tree.workspaces.filter((workspace) => workspace.group_id === groupId).sort(byOrder);
}

/** A workspace's tabs in order, the pinned ones above the divider and the temporary ones below it. Its favorites sit in the Favorites row, not here. */
export function tabsOf(tree: NasWebTree, workspaceId: string): { pinned: NasWebTab[]; temporary: NasWebTab[] } {
  const tabs = tree.tabs.filter((tab) => tab.workspace_id === workspaceId).sort(byOrder);
  return { pinned: tabs.filter((tab) => tab.pinned && !tab.favorite), temporary: tabs.filter((tab) => !tab.pinned) };
}

/** The favorite tabs of every workspace in the order of the Favorites row. */
export function favoritesOf(tree: NasWebTree): NasWebTab[] {
  return tree.favorites.flatMap((id) => tree.tabs.find((tab) => tab.id === id && tab.favorite) ?? []);
}

/** The three places a tab can sit: the Favorites row, the pinned list, or the temporary list. */
export type Tier = "favorites" | "pinned" | "temporary";

/** The tier a tab sits in. */
export function tierOf(tab: NasWebTab): Tier {
  return tab.favorite ? "favorites" : tab.pinned ? "pinned" : "temporary";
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

/** The tree with a group at position `index` among the groups. */
export function withGroupAt(tree: NasWebTree, id: string, index: number): NasWebTree {
  return { ...tree, groups: renumbered(tree.groups, placed(groupsOf(tree).map((group) => group.id), id, index)) };
}

/** The tree with a workspace in `groupId` at position `index` among that group's workspaces. */
export function withWorkspaceAt(tree: NasWebTree, id: string, groupId: string | null, index: number): NasWebTree {
  const moving = tree.workspaces.find((workspace) => workspace.id === id);
  if (moving === undefined) {
    return tree;
  }
  const home = tree.workspaces.map((workspace) => (workspace.id === id ? { ...workspace, group_id: groupId } : workspace));
  const ids = placed(workspacesOf({ ...tree, workspaces: home }, groupId).map((workspace) => workspace.id), id, index);
  const left = workspacesOf(tree, moving.group_id).filter((workspace) => workspace.id !== id).map((workspace) => workspace.id);
  return { ...tree, workspaces: renumbered(renumbered(home, ids), moving.group_id === groupId ? [] : left) };
}

/** The tree with a tab in `tier` at position `index` among that tier's tabs (a workspace's own, except for the Favorites row, which is shared by every workspace). */
export function withTabIn(tree: NasWebTree, id: string, tier: Tier, index: number): NasWebTree {
  const moving = tree.tabs.find((tab) => tab.id === id);
  if (moving === undefined) {
    return tree;
  }
  const home = tree.tabs.map((tab) => (tab.id === id ? { ...tab, pinned: tier !== "temporary", favorite: tier === "favorites" } : tab));
  const held = { ...tree, tabs: home };
  const section = (of: "pinned" | "temporary") => tabsOf(held, moving.workspace_id)[of].map((tab) => tab.id);
  const origin = tierOf(moving);
  const left = origin === tier || origin === "favorites" ? [] : section(origin).filter((other) => other !== id);
  if (tier === "favorites") {
    return { ...held, favorites: placed(favoritesOf(held).filter((tab) => tab.id !== id).map((tab) => tab.id), id, index), tabs: renumbered(home, left) };
  }
  return { ...held, favorites: tree.favorites.filter((other) => other !== id), tabs: renumbered(renumbered(home, placed(section(tier), id, index)), left) };
}

/** The tab the one at `index` of a section sits after, for Nas's `after`; null when it is first. */
export function afterOf(section: readonly string[], id: string, index: number): string | null {
  const ids = placed(section, id, index);
  const at = ids.indexOf(id);
  return at <= 0 ? null : ids[at - 1]!;
}

/** What a temporary tab's clock says: nothing worth saying, closing within the hour, or past due and about to be swept. */
export type Expiry = { kind: "none" } | { kind: "soon"; msLeft: number } | { kind: "due" };

/** A tab's expiry at `now` (ms). Pinned tabs and tabs far from their end say nothing. */
export function expiryOf(tab: NasWebTab, now: number): Expiry {
  if (tab.pinned || tab.expires_at === undefined) {
    return { kind: "none" };
  }
  const msLeft = Date.parse(tab.expires_at) - now;
  if (msLeft <= 0) {
    return { kind: "due" };
  }
  return msLeft < EXPIRING_SOON_MS ? { kind: "soon", msLeft } : { kind: "none" };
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

/** What to call a tab: its title, else its address's host, else "New tab". */
export function tabName(tab: NasWebTab): string {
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
