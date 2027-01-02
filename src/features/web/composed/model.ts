import type { NasWebCompose, NasWebPaneTab, NasWebSeat } from "../../../shared/api/nas/web";
import type { NasWebLayout, NasWebTab, NasWebTree } from "../../../types/nas";
import { isAway } from "../pin";
import { folderIdOf, isPane, sectionOf, withTabIn } from "../tree";
import { hasLeaf, leavesOf, removeLeaf, sameLayout, type Layout } from "./layout";

/** What a composed tab is called until it is renamed. */
export const COMPOSED_NAME = "Composed Tab";

/** Whether a tab is a composed tab. */
export function isComposed(tab: Pick<NasWebTab, "kind">): boolean {
  return tab.kind === "composed";
}

/** Whether a tab can be a pane: a page, a file or a terminal of the user's that this app can show. */
export function canBePane(tab: NasWebTab): boolean {
  return (tab.kind === "web" || tab.kind === "file" || tab.kind === "terminal") && tab.state !== "unsupported" && tab.where !== "unsupported";
}

/** The panes of a composed tab, in the reading order of its layout; a leaf that names no tab of the tree is left out. */
export function panesOf(tree: NasWebTree, composed: NasWebTab): NasWebTab[] {
  const byId = new Map(tree.tabs.map((tab) => [tab.id, tab]));
  return (composed.layout === undefined ? [] : leavesOf(composed.layout)).flatMap((id) => {
    const pane = byId.get(id);
    return pane === undefined ? [] : [pane];
  });
}

/** The composed tab a pane is in, or undefined for a tab that is no pane. */
export function composedOf(tree: NasWebTree, tab: Pick<NasWebTab, "composed_in">): NasWebTab | undefined {
  return isPane(tab) ? tree.tabs.find((held) => held.id === tab.composed_in && held.kind === "composed") : undefined;
}

/** The id of the tab whose row and view show `id`: the composed tab it is a pane of, else itself. */
export function shownIdOf(tree: NasWebTree, id: string): string {
  const tab = tree.tabs.find((held) => held.id === id);
  return tab === undefined ? id : (composedOf(tree, tab)?.id ?? id);
}

/** Why a composed tab cannot be drawn, or null: its layout is missing, or its leaves are not its panes. Never repaired here. */
export function composedProblem(tree: NasWebTree, composed: NasWebTab): string | null {
  if (composed.layout === undefined) {
    return "no layout";
  }
  const leaves = leavesOf(composed.layout);
  const members = tree.tabs.filter((tab) => tab.composed_in === composed.id).map((tab) => tab.id);
  if (leaves.length < 2 || leaves.length > 4 || new Set(leaves).size !== leaves.length) {
    return "a layout of two to four different panes is needed";
  }
  return leaves.length === members.length && leaves.every((id) => members.includes(id)) ? null : "the layout's panes are not the tabs in it";
}

/** Whether a pinned composed tab's arrangement differs from its pinned one. */
export function layoutAway(composed: NasWebTab): boolean {
  return composed.pinned && composed.layout !== undefined && composed.pinned_layout !== undefined && !sameLayout(composed.layout, composed.pinned_layout);
}

/** The panes of a pinned composed tab that are away from their own pins; `here` is where each file pane is now. */
export function panesAway(tree: NasWebTree, composed: NasWebTab, here: (id: string) => string | undefined = () => undefined): NasWebTab[] {
  return composed.pinned ? panesOf(tree, composed).filter((pane) => isAway(pane, { file: here(pane.id) })) : [];
}

/** A tab pinned where it is: its home is the page, file and view, or directory it is at. One that is pinned already keeps its home. */
function pinnedHere(tab: NasWebTab): NasWebTab {
  if (tab.pinned) {
    return tab;
  }
  const { expires_at: _expires, ...rest } = tab;
  switch (tab.kind) {
    case "web":
      return { ...rest, pinned: true, pinned_url: tab.url };
    case "file":
      return { ...rest, pinned: true, ...(tab.path === undefined ? {} : { pinned_path: tab.path }), pinned_view: tab.view_state?.mode === "view" ? "view" : "edit" };
    case "terminal":
      return { ...rest, pinned: true, ...(tab.terminal?.cwd === undefined ? {} : { pinned_cwd: tab.terminal.cwd }) };
    default:
      return { ...rest, pinned: true };
  }
}

/** A tab with its pins dropped, as one is that lands in the temporary tier. */
function unpinned(tab: NasWebTab): NasWebTab {
  const { pinned_url: _url, pinned_path: _path, pinned_view: _view, pinned_cwd: _cwd, ...rest } = tab;
  return { ...rest, pinned: false };
}

/** The panes of `composed` as Nas keeps them: each points at it, sits in its workspace, folder and tier, and is numbered in reading order. */
function seated(tabs: NasWebTab[], composed: NasWebTab): NasWebTab[] {
  const order = composed.layout === undefined ? [] : leavesOf(composed.layout);
  return tabs.map((tab) => {
    const at = order.indexOf(tab.id);
    if (at < 0) {
      return tab;
    }
    const { folder_id: _folder, ...rest } = composed.pinned ? pinnedHere(tab) : unpinned(tab);
    return { ...rest, composed_in: composed.id, workspace_id: composed.workspace_id, order: at, ...(composed.folder_id === undefined ? {} : { folder_id: composed.folder_id }) };
  });
}

/** The tree once the composed tab `id` has changed tier or folder: its panes follow it, and it has a pinned layout exactly while it is pinned. */
export function withPanesFollowing(tree: NasWebTree, id: string): NasWebTree {
  const held = tree.tabs.find((tab) => tab.id === id);
  if (held === undefined || held.kind !== "composed" || held.layout === undefined) {
    return tree;
  }
  const { pinned_layout: was, ...bare } = held;
  const composed: NasWebTab = held.pinned ? { ...bare, pinned_layout: was ?? held.layout } : bare;
  const members = tree.tabs.filter((tab) => tab.composed_in === id);
  if ((was === undefined) !== held.pinned && members.every((tab) => tab.pinned === held.pinned && folderIdOf(tab) === folderIdOf(held))) {
    return tree;
  }
  return { ...tree, tabs: [...tree.tabs.filter((tab) => tab.id !== id && tab.composed_in !== id), composed, ...seated(members, composed)] };
}

/** The tree with `id` taken out of the composed tab it is a pane of, when that is not `keep`: the layout closes over it and that composed tab ends at one pane. The tab itself is left as it is for the caller to seat. */
function detached(tree: NasWebTree, id: string, keep: string): NasWebTree {
  const tab = tree.tabs.find((held) => held.id === id);
  const from = tab === undefined ? undefined : composedOf(tree, tab);
  return from === undefined || from.id === keep ? tree : withPaneRemoved(tree, from.id, id, {});
}

/**
 * The tree after `POST /web/compose`, as Nas makes it: the composed tab in the seat of the host (of the first pinned tab, when the host is temporary and another is pinned, and then it is pinned), every tab of the request a
 * pane of it, a tab that was a pane elsewhere taken out of there. `made` holds what the device shows for the tabs the request makes. The same tree when the composed tab is already there.
 */
export function withComposed(tree: NasWebTree, body: NasWebCompose, made: readonly NasWebTab[]): NasWebTree {
  if (tree.tabs.some((tab) => tab.id === body.id)) {
    return tree;
  }
  const ids = body.tabs.map((entry) => entry.id);
  const left = ids.reduce((held, id) => detached(held, id, body.id), tree);
  const known = new Map([...made, ...left.tabs].map((tab) => [tab.id, tab]));
  const members = ids.flatMap((id) => (known.has(id) ? [known.get(id)!] : []));
  const host = known.get(body.host);
  if (host === undefined || members.length !== ids.length) {
    return tree;
  }
  const seat = host.pinned ? host : (members.find((tab) => tab.pinned) ?? host);
  const composed: NasWebTab = {
    id: body.id,
    workspace_id: body.workspace_id,
    kind: "composed",
    name: body.name ?? COMPOSED_NAME,
    layout: body.layout,
    pinned: seat.pinned,
    ...(seat.pinned ? { pinned_layout: body.pinned_layout ?? body.layout } : {}),
    ...(seat.folder_id === undefined ? {} : { folder_id: seat.folder_id }),
    order: seat.order,
    where: "box",
    state: "frozen",
    url: "",
    title: "",
    loading: false,
    snapshot_version: 0,
    can_back: false,
    can_forward: false,
    created_by: "user",
    created_at: host.created_at,
    last_used_at: host.last_used_at,
    ...(seat.pinned || host.expires_at === undefined ? {} : { expires_at: host.expires_at }),
  };
  const rest = left.tabs.filter((tab) => !ids.includes(tab.id));
  return { ...left, tabs: [...rest, composed, ...seated(members, composed)] };
}

/** The tree after a tab joined the composed tab `id` with the arrangement `layout` (and `pinned`, its pinned one with the tab in; left out, the pinned one is `layout` until the box says where it put the tab). A pinned tab joining a temporary composed tab pins it, in that tab's seat. The same tree when the tab is already a pane of it. */
export function withPaneAdded(tree: NasWebTree, id: string, entry: NasWebPaneTab, layout: NasWebLayout, pinned: NasWebLayout | undefined, made: NasWebTab | undefined): NasWebTree {
  const before = tree.tabs.find((tab) => tab.id === id && tab.kind === "composed");
  const known = tree.tabs.find((tab) => tab.id === entry.id) ?? made;
  if (before === undefined || known === undefined || known.composed_in === id) {
    return tree;
  }
  const left = detached(tree, entry.id, id);
  const joining = left.tabs.find((tab) => tab.id === entry.id) ?? known;
  const rises = !before.pinned && joining.pinned;
  const { folder_id: _folder, expires_at: _expires, ...bare } = before;
  const composed: NasWebTab = rises
    ? { ...bare, layout, pinned: true, pinned_layout: pinned ?? layout, order: joining.order, ...(joining.folder_id === undefined ? {} : { folder_id: joining.folder_id }) }
    : { ...before, layout, ...(before.pinned ? { pinned_layout: pinned ?? (before.pinned_layout !== undefined && hasLeaf(before.pinned_layout, entry.id) ? before.pinned_layout : layout) } : {}) };
  const members = [...left.tabs.filter((tab) => tab.composed_in === id), joining];
  const rest = left.tabs.filter((tab) => tab.id !== id && tab.id !== entry.id && tab.composed_in !== id);
  return { ...left, tabs: [...rest, composed, ...seated(members, composed)] };
}

/**
 * The tree after a pane was taken out of the composed tab `id`: the tab is an ordinary one again, where `to` says (left out: the composed tab's tier and folder, just after its row), the leaf leaves both layouts,
 * and with one pane left the composed tab ends and the survivor takes its seat. The same tree when the tab is not a pane of it.
 */
export function withPaneRemoved(tree: NasWebTree, id: string, pane: string, body: { layout?: NasWebLayout; to?: NasWebSeat }): NasWebTree {
  const composed = tree.tabs.find((tab) => tab.id === id && tab.kind === "composed");
  const leaving = tree.tabs.find((tab) => tab.id === pane);
  if (composed === undefined || leaving === undefined || leaving.composed_in !== id || composed.layout === undefined) {
    return tree;
  }
  const layout: Layout | null = body.layout ?? removeLeaf(composed.layout, pane);
  const pinnedLayout = composed.pinned_layout === undefined || !hasLeaf(composed.pinned_layout, pane) ? composed.pinned_layout : (removeLeaf(composed.pinned_layout, pane) ?? undefined);
  const to = body.to ?? {};
  const pinned = to.pinned ?? composed.pinned;
  const folder = to.folder_id !== undefined && to.folder_id !== "" ? to.folder_id : to.folder_id === "" ? null : folderIdOf(composed);
  const { composed_in: _in, folder_id: _folder, ...bare } = pinned || folder !== null ? leaving : unpinned(leaving);
  const out: NasWebTab = { ...bare, pinned: pinned || folder !== null };
  const ended = layout === null || leavesOf(layout).length < 2;
  const survivorId = ended && layout !== null ? leavesOf(layout)[0] : undefined;
  let tabs = tree.tabs.flatMap((tab): NasWebTab[] => {
    if (tab.id === pane) {
      return [out];
    }
    if (tab.id === id) {
      return ended ? [] : [{ ...composed, layout: layout!, ...(pinnedLayout === undefined ? {} : { pinned_layout: pinnedLayout }) }];
    }
    if (ended && tab.id === survivorId) {
      const { composed_in: _composed, ...survivor } = tab;
      return [{ ...survivor, order: composed.order }];
    }
    return [tab];
  });
  if (!ended && layout !== null) {
    const order = leavesOf(layout);
    tabs = tabs.map((tab) => (tab.composed_in === id && order.includes(tab.id) ? { ...tab, order: order.indexOf(tab.id) } : tab));
  }
  const held = { ...tree, tabs };
  const tier = out.pinned ? "pinned" : "temporary";
  const section = sectionOf(held, out.workspace_id, folder, tier).filter((other) => other !== pane);
  const anchor = to.after ?? (ended ? (survivorId ?? "") : id);
  const index = anchor === "" ? 0 : section.includes(anchor) ? section.indexOf(anchor) + 1 : section.length;
  return withTabIn(held, pane, tier, index, folder);
}

/** The tree with the composed tab `id` and its panes gone. */
export function withoutComposed(tree: NasWebTree, id: string): NasWebTree {
  return { ...tree, tabs: tree.tabs.filter((tab) => tab.id !== id && tab.composed_in !== id) };
}
