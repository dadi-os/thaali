import type { DropEdge } from "../../../shared/interaction/useDragReorder";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { folderIdOf, insertIndex, isSystemOwned, sectionOf, tierOf, workspacesOf, type Tier } from "../tree";

/** The kinds of thing the sidebar drags and drops onto. A `zone` is a tier of the workspace's root tabs: `pinned` or `temporary`. */
export type DragKind = "tab" | "workspace" | "folder";
export type DropKind = DragKind | "zone";

/** A target named by a row's `data-drop`. */
export type DropTarget = { kind: DropKind; id: string };

/** The `data-drop` value of a target, and the id a drag of something carries (the same shape). */
export const dropKey = (kind: DropKind, id: string): string => `${kind}:${id}`;

/** Reads a `data-drop` value; null when it is not one of the sidebar's. */
export function parseDrop(key: string): DropTarget | null {
  const at = key.indexOf(":");
  const kind = key.slice(0, at);
  return at > 0 && (kind === "tab" || kind === "workspace" || kind === "folder" || kind === "zone") ? { kind, id: key.slice(at + 1) } : null;
}

/** What releasing a drag over a target would do. */
export type DropPlan =
  | { kind: "tab-place"; tab: string; tier: Tier; folder: string | null; index: number }
  | { kind: "tab-move"; tab: string; workspace: string }
  | { kind: "workspace-place"; workspace: string; index: number }
  | { kind: "folder-place"; folder: string; index: number }
  | { kind: "blocked" };

/** The ids of the tabs in `tier` of `folder` of the dragged tab's own workspace. */
function tierIds(tree: NasWebTree, tab: NasWebTab, tier: Tier, folder: string | null): string[] {
  return sectionOf(tree, tab.workspace_id, folder, tier);
}

/** Whether `tab` cannot sit in `tier` of `folder` (null is the root). A helper session never sits at the root, and a new tab is always temporary. */
function refuses(tab: NasWebTab, tier: Tier, folder: string | null): boolean {
  return (tab.kind === "session" && folder === null) || (tab.kind === "new" && (tier === "pinned" || folder !== null));
}

/**
 * What dropping `dragged` (a drop key naming the item) on `target`, on `edge` of it, would do. Null
 * when the target is no business of this drag, so nothing is said. A tab dropped on another workspace is a move, which reopens it there (only a
 * page can); a tab lands in the folder and tier of the tab it is dropped on, at the root's tier of a zone, or at the end of a folder it is dropped on. A folder
 * is dropped on another folder to take its place.
 */
export function planDrop(tree: NasWebTree, dragged: string, target: DropTarget, edge: DropEdge): DropPlan | null {
  const item = parseDrop(dragged);
  if (item === null) {
    return null;
  }
  if (item.kind === "tab") {
    const tab = tree.tabs.find((candidate) => candidate.id === item.id);
    if (tab === undefined) {
      return null;
    }
    if (isSystemOwned(tree, tab.workspace_id)) {
      return { kind: "blocked" };
    }
    const leavesFolder = folderIdOf(tab) !== null;
    const pinnedEnd = tierIds(tree, tab, "pinned", null).length;
    const place = (tier: Tier, folder: string | null, index: number): DropPlan => {
      return refuses(tab, tier, folder) ? { kind: "blocked" } : { kind: "tab-place", tab: tab.id, tier, folder, index };
    };
    if (target.kind === "tab") {
      const over = tree.tabs.find((candidate) => candidate.id === target.id);
      if (over === undefined || over.id === tab.id) {
        return null;
      }
      if (over.workspace_id !== tab.workspace_id) {
        return { kind: "blocked" };
      }
      const folder = folderIdOf(over);
      const tier = tierOf(over);
      return leavesFolder && tier === "temporary" ? place("pinned", null, pinnedEnd) : place(tier, folder, insertIndex(tierIds(tree, tab, tier, folder), tab.id, over.id, edge));
    }
    if (target.kind === "zone") {
      const tier = leavesFolder ? "pinned" : (target.id as Tier);
      return place(tier, null, tierIds(tree, tab, tier, null).filter((other) => other !== tab.id).length);
    }
    if (target.kind === "folder") {
      const folder = tree.folders.find((candidate) => candidate.id === target.id);
      if (folder === undefined) {
        return null;
      }
      if (folder.workspace_id !== tab.workspace_id) {
        return { kind: "blocked" };
      }
      return place("pinned", folder.id, tierIds(tree, tab, "pinned", folder.id).filter((other) => other !== tab.id).length);
    }
    if (target.kind === "workspace") {
      const destination = tree.workspaces.find((candidate) => candidate.id === target.id);
      if (destination === undefined) {
        return null;
      }
      if (isSystemOwned(tree, destination.id)) {
        return { kind: "blocked" };
      }
      if (destination.id === tab.workspace_id) {
        return { kind: "blocked" };
      }
      return tab.kind === "web"
        ? { kind: "tab-move", tab: tab.id, workspace: destination.id }
        : { kind: "blocked" };
    }
    return { kind: "blocked" };
  }
  if (item.kind === "folder") {
    const moving = tree.folders.find((candidate) => candidate.id === item.id);
    if (moving === undefined) {
      return null;
    }
    const ids = sectionOf(tree, moving.workspace_id, null, "pinned");
    if (target.kind === "zone") {
      return target.id === "pinned" ? { kind: "folder-place", folder: moving.id, index: ids.filter((other) => other !== moving.id).length } : { kind: "blocked" };
    }
    const over = target.kind === "folder" ? tree.folders.find((candidate) => candidate.id === target.id) : target.kind === "tab" ? tree.tabs.find((candidate) => candidate.id === target.id && folderIdOf(candidate) === null) : undefined;
    if (over === undefined || over.id === moving.id || over.workspace_id !== moving.workspace_id) {
      return null;
    }
    if ("kind" in over && !over.pinned) {
      return { kind: "blocked" };
    }
    return { kind: "folder-place", folder: moving.id, index: insertIndex(ids, moving.id, over.id, edge) };
  }
  const moving = tree.workspaces.find((candidate) => candidate.id === item.id);
  if (moving === undefined || target.kind !== "workspace" || isSystemOwned(tree, moving.id)) {
    return null;
  }
  const over = tree.workspaces.find((candidate) => candidate.id === target.id);
  if (over === undefined || over.id === moving.id || isSystemOwned(tree, over.id)) {
    return null;
  }
  return { kind: "workspace-place", workspace: moving.id, index: insertIndex(workspacesOf(tree).map((other) => other.id), moving.id, over.id, edge) };
}

/** Whether a plan can be carried out on release. */
export function isDroppable(plan: DropPlan | null): plan is Exclude<DropPlan, { kind: "blocked" }> {
  return plan !== null && plan.kind !== "blocked";
}

/** How a row is marked while something is dragged over it: `edge` draws the insertion line on one side, `hot` washes the whole row as the thing that takes the item. */
export type RowMark = { hot?: boolean; edge?: DropEdge };

/** The mark the row `kind`/`id` gets from the drag under way: its target and whether it takes the item, and the plan that release would carry out. */
export function markOf(over: DropTarget | null, edge: DropEdge | null, plan: DropPlan | null, kind: DropKind, id: string): RowMark {
  if (over === null || over.kind !== kind || over.id !== id || !isDroppable(plan)) {
    return {};
  }
  const reorders = (plan.kind === "tab-place" && kind === "tab") || (plan.kind === "workspace-place" && kind === "workspace") || (plan.kind === "folder-place" && (kind === "folder" || kind === "tab"));
  return reorders && edge !== null ? { edge } : { hot: true };
}
