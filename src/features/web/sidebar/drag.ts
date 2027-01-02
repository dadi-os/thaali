import type { DropEdge } from "../../../shared/interaction/drag";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { folderIdOf, insertIndex, isPane, isSystemOwned, rootEntries, sectionOf, tierOf, workspacesOf, type Tier } from "../tree";
import { leavesOf, MAX_PANES } from "../composed/layout";
import { canBePane, isComposed } from "../composed/model";

/**
 * The kinds of thing the sidebar drags and drops onto. A `zone` is a tier of the workspace's root tabs, `pinned` or `temporary`, which takes a thing at its
 * end, or `first`, the head of the temporary tabs (the Blank tab row above them), or `agents`, the Agents folder, which takes nothing of his. `within` is the inside of an open folder that holds nothing yet.
 */
export type DragKind = "tab" | "workspace" | "folder";
export type DropKind = DragKind | "zone" | "within";

/** A target named by a row's `data-drop`. */
export type DropTarget = { kind: DropKind; id: string };

/** What the sidebar takes: one of its own rows, or a file or folder of the box carried in from a file tab or a result (it opens as a tab where it is dropped). */
export type Held = { kind: DragKind; id: string } | { kind: "file"; path: string; folder: boolean };

/** The `data-drop` value of a target. */
export const dropKey = (kind: DropKind, id: string): string => `${kind}:${id}`;

/** Reads a `data-drop` value; null when it is not one of the sidebar's. */
export function parseDrop(key: string): DropTarget | null {
  const at = key.indexOf(":");
  const kind = key.slice(0, at);
  return at > 0 && (kind === "tab" || kind === "workspace" || kind === "folder" || kind === "zone" || kind === "within") ? { kind, id: key.slice(at + 1) } : null;
}

/** A place among a workspace's tabs: a tier of the root or a folder, and the position there. */
export type Place = { tier: Tier; folder: string | null; index: number };

/** What releasing a drag over a target would do. */
export type DropPlan =
  | ({ kind: "tab-place"; tab: string } & Place)
  /** The tab is put beside `host` in one view, on its `side`: a composed tab is made of the two, or `host`, a composed tab already, takes one more pane. */
  | { kind: "tab-beside"; tab: string; host: string; side: "left" | "right" }
  /** The tab goes to another workspace: to `place` there when it was carried to one, else last among the tabs of its tier. */
  | { kind: "tab-move"; tab: string; workspace: string; place: Place | null }
  /** A file or folder of the box opens as a tab of `workspace` at `place` (null is last among the temporary tabs). */
  | { kind: "file-open"; path: string; folder: boolean; workspace: string; place: Place | null }
  | { kind: "workspace-place"; workspace: string; index: number }
  | { kind: "folder-place"; folder: string; index: number }
  | { kind: "blocked" };

/**
 * How a plan shows: a gap on one `edge` of the row under the pointer, or of the row or tier named by `on` (a `data-drop` key) when the thing lands somewhere
 * other than under the pointer; the target taking it whole, which opens first (`spring`) when it is a closed folder or another workspace; or a refusal.
 */
export type DropMark =
  | { type: "insert"; edge: DropEdge; inside?: boolean; on?: string }
  | { type: "into"; spring: "folder" | "workspace" | "tab" | null }
  | { type: "refuse" };

/** A plan and how it shows. */
export type Planned = { plan: DropPlan; mark: DropMark };

/** What the plan needs to know of the sidebar as it stands: the workspace whose tabs are listed and which folders are open. */
export type Shown = { workspace: string | null; isOpen: (folder: string) => boolean };

/** The part of a folder row, from its top, that takes a thing before the folder; the rest of the row takes it in. */
const BEFORE_FOLDER = 0.28;

/** The part of a tab row, from its top and from its bottom, that takes a tab before or after it; the middle puts the tab beside it in one view. */
const BESIDE_EDGE = 0.28;

const BLOCKED: Planned = { plan: { kind: "blocked" }, mark: { type: "refuse" } };
const endOf = (tier: Tier): DropMark => ({ type: "insert", edge: "after", inside: true, on: dropKey("zone", tier) });

/** Whether `tab` cannot sit in `folder` (null is the root). A helper session never sits at the root. */
function refuses(tab: NasWebTab, folder: string | null): boolean {
  return tab.kind === "session" && folder === null;
}

/** The mark for landing at `index` of the pinned root, which a folder with its tabs open below it cannot show as a gap under its own row: the gap is before the entry that follows, or at the tier's end. */
function rootMark(tree: NasWebTree, workspace: string, moving: string, index: number): DropMark {
  const rest = rootEntries(tree, workspace).pinned.filter((entry) => (entry.kind === "tab" ? entry.tab.id : entry.folder.id) !== moving);
  const next = rest[index];
  return next === undefined ? endOf("pinned") : { type: "insert", edge: "before", on: next.kind === "tab" ? dropKey("tab", next.tab.id) : dropKey("folder", next.folder.id) };
}

/**
 * Where a tab-like thing (a tab of `workspace`, or a file to open there; `moving` is its id when it is already listed) lands on `target`. A tab row takes it
 * before or after itself, in its folder and tier; a tier takes it at its end; a folder takes it before itself along its top edge and otherwise in, at its end.
 */
function placeOn(tree: NasWebTree, workspace: string, moving: string, target: DropTarget, at: { edge: DropEdge; fy: number }, shown: Shown): { place: Place; mark: DropMark } | null {
  if (target.kind === "tab") {
    const over = tree.tabs.find((candidate) => candidate.id === target.id);
    if (over === undefined || over.id === moving || over.workspace_id !== workspace) {
      return null;
    }
    const folder = folderIdOf(over);
    const tier = tierOf(over);
    return { place: { tier, folder, index: insertIndex(sectionOf(tree, workspace, folder, tier), moving, over.id, at.edge) }, mark: { type: "insert", edge: at.edge } };
  }
  if (target.kind === "zone" && target.id === "first") {
    return { place: { tier: "temporary", folder: null, index: 0 }, mark: { type: "insert", edge: "before", inside: true, on: dropKey("zone", "temporary") } };
  }
  if (target.kind === "within") {
    return tree.folders.some((folder) => folder.id === target.id && folder.workspace_id === workspace) ? { place: { tier: "pinned", folder: target.id, index: 0 }, mark: { type: "insert", edge: "before" } } : null;
  }
  if (target.kind === "zone") {
    const tier = target.id as Tier;
    return { place: { tier, folder: null, index: sectionOf(tree, workspace, null, tier).filter((other) => other !== moving).length }, mark: endOf(tier) };
  }
  if (target.kind === "folder") {
    const folder = tree.folders.find((candidate) => candidate.id === target.id);
    if (folder === undefined || folder.workspace_id !== workspace) {
      return null;
    }
    if (at.fy < BEFORE_FOLDER) {
      return { place: { tier: "pinned", folder: null, index: insertIndex(sectionOf(tree, workspace, null, "pinned"), moving, folder.id, "before") }, mark: { type: "insert", edge: "before" } };
    }
    return { place: { tier: "pinned", folder: folder.id, index: sectionOf(tree, workspace, folder.id, "pinned").filter((other) => other !== moving).length }, mark: { type: "into", spring: shown.isOpen(folder.id) ? null : "folder" } };
  }
  return null;
}

/**
 * What dropping `held` on `target` would do and how that shows. Null when the target is no business of this drag (or the thing would land where it already is), so nothing is said.
 * A tab lands where it is dropped among the tabs listed, which are another workspace's once it has been carried there (a move, which reopens a page signed out; only a page can);
 * dropped on another workspace's row it lands last there. A folder takes another's place among the pinned. A file or folder of the box opens as a tab where it is dropped.
 */
export function planDrop(tree: NasWebTree, held: Held, target: DropTarget, at: { edge: DropEdge; fy: number; fx?: number }, shown: Shown): Planned | null {
  if (held.kind === "tab" || held.kind === "file") {
    const tab = held.kind === "tab" ? tree.tabs.find((candidate) => candidate.id === held.id) : undefined;
    if (held.kind === "tab" && tab === undefined) {
      return null;
    }
    if (tab !== undefined && isSystemOwned(tree, tab.workspace_id)) {
      return BLOCKED;
    }
    if (target.kind === "workspace") {
      const destination = tree.workspaces.find((candidate) => candidate.id === target.id);
      if (destination === undefined) {
        return null;
      }
      if (isSystemOwned(tree, destination.id)) {
        return BLOCKED;
      }
      if (destination.id === shown.workspace) {
        // The workspace whose tabs are listed: the list above is where the thing is placed.
        return tab !== undefined && tab.workspace_id !== destination.id ? { plan: { kind: "tab-move", tab: tab.id, workspace: destination.id, place: null }, mark: { type: "into", spring: null } } : null;
      }
      if (tab === undefined) {
        return { plan: { kind: "file-open", path: (held as Extract<Held, { kind: "file" }>).path, folder: (held as Extract<Held, { kind: "file" }>).folder, workspace: destination.id, place: null }, mark: { type: "into", spring: "workspace" } };
      }
      if (tab.kind !== "web") {
        return BLOCKED;
      }
      return tab.workspace_id === destination.id ? { plan: { kind: "blocked" }, mark: { type: "into", spring: "workspace" } } : { plan: { kind: "tab-move", tab: tab.id, workspace: destination.id, place: null }, mark: { type: "into", spring: "workspace" } };
    }
    if (target.kind === "zone" && target.id === "agents") {
      return BLOCKED;
    }
    const workspace = shown.workspace;
    if (workspace === null || isSystemOwned(tree, workspace)) {
      return null;
    }
    const moving = tab?.id ?? "";
    if (tab !== undefined && target.kind === "tab" && at.fy >= BESIDE_EDGE && at.fy <= 1 - BESIDE_EDGE) {
      // The middle of a tab's row: the two share a view. What cannot be a pane falls through to being placed before or after the row.
      const over = tree.tabs.find((candidate) => candidate.id === target.id);
      if (over !== undefined && over.id !== tab.id && over.workspace_id === workspace && tab.workspace_id === workspace && tab.composed_in !== over.id && canBePane(tab) && (isComposed(over) || (canBePane(over) && !isPane(over)))) {
        if (isComposed(over) && over.layout !== undefined && leavesOf(over.layout).length >= MAX_PANES) {
          return BLOCKED;
        }
        return { plan: { kind: "tab-beside", tab: tab.id, host: over.id, side: (at.fx ?? 1) < 0.5 ? "left" : "right" }, mark: { type: "into", spring: "tab" } };
      }
    }
    const found = placeOn(tree, workspace, moving, target, at, shown);
    if (found === null) {
      return null;
    }
    let { place, mark } = found;
    if (tab === undefined) {
      const file = held as Extract<Held, { kind: "file" }>;
      return { plan: { kind: "file-open", path: file.path, folder: file.folder, workspace, place }, mark };
    }
    if (refuses(tab, place.folder)) {
      return BLOCKED;
    }
    if (tab.workspace_id !== workspace) {
      return tab.kind === "web" ? { plan: { kind: "tab-move", tab: tab.id, workspace, place }, mark } : BLOCKED;
    }
    if (folderIdOf(tab) !== null && place.folder === null && place.tier === "temporary") {
      // A tab taken out of a folder stays pinned: over the temporary tabs it lands last among the pinned, and the gap shows there.
      place = { tier: "pinned", folder: null, index: sectionOf(tree, workspace, null, "pinned").length };
      mark = endOf("pinned");
    }
    const here = sectionOf(tree, workspace, folderIdOf(tab), tierOf(tab));
    if (place.folder === folderIdOf(tab) && place.tier === tierOf(tab) && place.index === here.indexOf(tab.id) && mark.type === "insert") {
      return null;
    }
    return { plan: { kind: "tab-place", tab: tab.id, ...place }, mark };
  }
  if (held.kind === "folder") {
    const moving = tree.folders.find((candidate) => candidate.id === held.id);
    if (moving === undefined) {
      return null;
    }
    const ids = sectionOf(tree, moving.workspace_id, null, "pinned");
    const land = (index: number): Planned | null => (index === ids.indexOf(moving.id) ? null : { plan: { kind: "folder-place", folder: moving.id, index }, mark: rootMark(tree, moving.workspace_id, moving.id, index) });
    if (target.kind === "within" || target.id === "agents") {
      return null;
    }
    if (target.kind === "zone") {
      return target.id === "pinned" ? land(ids.length - 1) : BLOCKED;
    }
    const over = target.kind === "folder" ? tree.folders.find((candidate) => candidate.id === target.id) : target.kind === "tab" ? tree.tabs.find((candidate) => candidate.id === target.id && folderIdOf(candidate) === null) : undefined;
    if (over === undefined || over.id === moving.id || over.workspace_id !== moving.workspace_id) {
      return null;
    }
    if ("kind" in over && !over.pinned) {
      return BLOCKED;
    }
    return land(insertIndex(ids, moving.id, over.id, at.edge));
  }
  const moving = tree.workspaces.find((candidate) => candidate.id === held.id);
  if (moving === undefined || target.kind !== "workspace" || isSystemOwned(tree, moving.id)) {
    return null;
  }
  const over = tree.workspaces.find((candidate) => candidate.id === target.id);
  if (over === undefined || over.id === moving.id || isSystemOwned(tree, over.id)) {
    return null;
  }
  const mine = workspacesOf(tree).map((other) => other.id);
  const index = insertIndex(mine, moving.id, over.id, at.edge);
  return index === mine.indexOf(moving.id) ? null : { plan: { kind: "workspace-place", workspace: moving.id, index }, mark: { type: "insert", edge: at.edge } };
}

/** Whether a plan can be carried out on release. */
export function isDroppable(plan: DropPlan | null): plan is Exclude<DropPlan, { kind: "blocked" }> {
  return plan !== null && plan.kind !== "blocked";
}
