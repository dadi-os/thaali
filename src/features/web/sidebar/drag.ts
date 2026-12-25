import type { DropEdge } from "../../../shared/interaction/useDragReorder";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { folderIdOf, insertIndex, isSystemOwned, sectionOf, tabHost, tierOf, workspacesOf, type Tier } from "../tree";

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
  | { kind: "tab-place"; tab: string; tier: Tier; folder: string | null; index: number; hint: string }
  | { kind: "tab-move"; tab: string; workspace: string; hint: string }
  | { kind: "workspace-place"; workspace: string; index: number; hint: string }
  | { kind: "folder-place"; folder: string; index: number; hint: string }
  | { kind: "blocked"; hint: string };

/** The words for putting `tab` in `tier` of `folder` (null is the root), from where it is now. */
function placeHint(tree: NasWebTree, tab: NasWebTab, tier: Tier, folder: string | null): string {
  const target = folder === null ? undefined : tree.folders.find((candidate) => candidate.id === folder);
  const where = folderIdOf(tab) === folder ? null : target === undefined ? "Take it out of its folder" : `Put it in ${target.name}`;
  const web = tab.kind === "web";
  const how =
    tierOf(tab) === tier
      ? null
      : tier === "pinned"
        ? web ? "pin it: it will not close on its own" : "pin it"
        : web ? "unpin it: it will close after 36 hours unused" : "unpin it";
  if (where !== null) {
    return how === null ? where : `${where} and ${how}`;
  }
  return how === null ? (tier === "pinned" ? "Keep it pinned" : "Keep it temporary") : `${how[0]!.toUpperCase()}${how.slice(1)}`;
}

const FOLDER_STAYS_PINNED = "A folder stays with the pinned tabs";

/** The ids of the tabs in `tier` of `folder` of the dragged tab's own workspace. */
function tierIds(tree: NasWebTree, tab: NasWebTab, tier: Tier, folder: string | null): string[] {
  return sectionOf(tree, tab.workspace_id, folder, tier);
}

/** Why `tab` cannot sit in `folder` (null is the root), or null when it can. A helper session never sits at the root. */
function refusal(tab: NasWebTab, folder: string | null): string | null {
  return tab.kind === "session" && folder === null ? "A helper session stays in a folder" : null;
}

/**
 * What dropping `dragged` (a drop key naming the item) on `target`, on `edge` of it, would do, and the line to say so while it hovers. Null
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
      return { kind: "blocked", hint: "An agent's tabs stay where the agent keeps them" };
    }
    const leavesFolder = folderIdOf(tab) !== null;
    const pinnedEnd = tierIds(tree, tab, "pinned", null).length;
    const place = (tier: Tier, folder: string | null, index: number): DropPlan => {
      const why = refusal(tab, folder);
      return why === null ? { kind: "tab-place", tab: tab.id, tier, folder, index, hint: placeHint(tree, tab, tier, folder) } : { kind: "blocked", hint: why };
    };
    if (target.kind === "tab") {
      const over = tree.tabs.find((candidate) => candidate.id === target.id);
      if (over === undefined || over.id === tab.id) {
        return null;
      }
      if (over.workspace_id !== tab.workspace_id) {
        return { kind: "blocked", hint: "Drop it on a workspace to move it there" };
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
        return { kind: "blocked", hint: "Drop it on a workspace to move it there" };
      }
      return place("pinned", folder.id, tierIds(tree, tab, "pinned", folder.id).filter((other) => other !== tab.id).length);
    }
    if (target.kind === "workspace") {
      const destination = tree.workspaces.find((candidate) => candidate.id === target.id);
      if (destination === undefined) {
        return null;
      }
      if (isSystemOwned(tree, destination.id)) {
        return { kind: "blocked", hint: "Agents' workspaces are theirs; tabs can't be moved into them" };
      }
      if (destination.id === tab.workspace_id) {
        return { kind: "blocked", hint: "It is already in this workspace" };
      }
      return tab.kind === "web"
        ? { kind: "tab-move", tab: tab.id, workspace: destination.id, hint: `Reopens in ${destination.name}, signed out of ${tabHost(tab)}` }
        : { kind: "blocked", hint: "Only a page can move to another workspace" };
    }
    return { kind: "blocked", hint: "Drop a tab on a workspace to move it there" };
  }
  if (item.kind === "folder") {
    const moving = tree.folders.find((candidate) => candidate.id === item.id);
    if (moving === undefined) {
      return null;
    }
    const ids = sectionOf(tree, moving.workspace_id, null, "pinned");
    if (target.kind === "zone") {
      return target.id === "pinned" ? { kind: "folder-place", folder: moving.id, index: ids.filter((other) => other !== moving.id).length, hint: "Put it here" } : { kind: "blocked", hint: FOLDER_STAYS_PINNED };
    }
    const over = target.kind === "folder" ? tree.folders.find((candidate) => candidate.id === target.id) : target.kind === "tab" ? tree.tabs.find((candidate) => candidate.id === target.id && folderIdOf(candidate) === null) : undefined;
    if (over === undefined || over.id === moving.id || over.workspace_id !== moving.workspace_id) {
      return null;
    }
    if ("kind" in over && !over.pinned) {
      return { kind: "blocked", hint: FOLDER_STAYS_PINNED };
    }
    return { kind: "folder-place", folder: moving.id, index: insertIndex(ids, moving.id, over.id, edge), hint: "Put it here" };
  }
  const moving = tree.workspaces.find((candidate) => candidate.id === item.id);
  if (moving === undefined || target.kind !== "workspace" || isSystemOwned(tree, moving.id)) {
    return null;
  }
  const over = tree.workspaces.find((candidate) => candidate.id === target.id);
  if (over === undefined || over.id === moving.id || isSystemOwned(tree, over.id)) {
    return null;
  }
  return { kind: "workspace-place", workspace: moving.id, index: insertIndex(workspacesOf(tree).map((other) => other.id), moving.id, over.id, edge), hint: "Put it here" };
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
