import type { NasWebTab, NasWebTree, NasWebWorkspace } from "../../types/nas";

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

/** The tree with a user workspace at position `index` among the user workspaces. */
export function withWorkspaceAt(tree: NasWebTree, id: string, index: number): NasWebTree {
  return { ...tree, workspaces: renumbered(tree.workspaces, placed(workspacesOf(tree).map((workspace) => workspace.id), id, index)) };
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
