import type { DropEdge } from "../../../shared/interaction/useDragReorder";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { favoritesOf, groupsOf, insertIndex, tabHost, tabsOf, tierOf, workspacesOf, type Tier } from "../tree";

/** The kinds of thing the sidebar drags and drops onto. A `zone` is a tier of tabs: the Favorites row, or the selected workspace's `pinned` or `temporary` list. */
export type DragKind = "tab" | "workspace" | "group";
export type DropKind = DragKind | "zone";

/** A target named by a row's `data-drop`. */
export type DropTarget = { kind: DropKind; id: string };

/** The `data-drop` value of a target, and the id a drag of something carries (the same shape). */
export const dropKey = (kind: DropKind, id: string): string => `${kind}:${id}`;

/** Reads a `data-drop` value; null when it is not one of the sidebar's. */
export function parseDrop(key: string): DropTarget | null {
  const at = key.indexOf(":");
  const kind = key.slice(0, at);
  return at > 0 && (kind === "tab" || kind === "workspace" || kind === "group" || kind === "zone") ? { kind, id: key.slice(at + 1) } : null;
}

/** What releasing a drag over a target would do. */
export type DropPlan =
  | { kind: "tab-place"; tab: string; tier: Tier; index: number; hint: string }
  | { kind: "tab-move"; tab: string; workspace: string; hint: string }
  | { kind: "workspace-place"; workspace: string; group: string | null; index: number; hint: string }
  | { kind: "group-place"; group: string; index: number; hint: string }
  | { kind: "blocked"; hint: string };

/** The words for putting a tab in `tier`, from where it is now. */
function tierHint(tab: NasWebTab, tier: Tier): string {
  const from = tierOf(tab);
  if (tier === "favorites") {
    return from === "favorites" ? "Put it here" : "Make it a favorite: it shows in every workspace";
  }
  if (tier === "pinned") {
    return from === "pinned" ? "Keep it pinned" : from === "favorites" ? "Keep it pinned here, out of the favorites" : "Pin it: it will not close on its own";
  }
  return from === "temporary" ? "Keep it temporary" : "Unpin it: it will close after 36 hours unused";
}

/** The ids of the tabs in `tier` as the dragged tab sees them: the shared Favorites row, or its own workspace's list. */
function tierIds(tree: NasWebTree, tab: NasWebTab, tier: Tier): string[] {
  return (tier === "favorites" ? favoritesOf(tree) : tabsOf(tree, tab.workspace_id)[tier]).map((other) => other.id);
}

/**
 * What dropping `dragged` (a drop key naming the item) on `target`, on `edge` of it, with `workspace` the one whose tabs are listed, would do, and the line to say so while it hovers. Null
 * when the target is no business of this drag, so nothing is said. A tab dropped on another workspace is a move, which reopens it there; a
 * tab crosses between the Favorites row, the pinned list and the temporary list by landing in or on any of them, and a favorite of another workspace stays in the row.
 */
export function planDrop(tree: NasWebTree, dragged: string, target: DropTarget, edge: DropEdge, workspace: string | null): DropPlan | null {
  const item = parseDrop(dragged);
  if (item === null) {
    return null;
  }
  if (item.kind === "tab") {
    const tab = tree.tabs.find((candidate) => candidate.id === item.id);
    if (tab === undefined) {
      return null;
    }
    const strayHint = () => `It belongs to ${tree.workspaces.find((workspace) => workspace.id === tab.workspace_id)?.name ?? "another workspace"}: open that workspace to move it`;
    if (target.kind === "tab") {
      const over = tree.tabs.find((candidate) => candidate.id === target.id);
      if (over === undefined || over.id === tab.id) {
        return null;
      }
      const tier = tierOf(over);
      if (tier !== "favorites" && over.workspace_id !== tab.workspace_id) {
        return { kind: "blocked", hint: tab.favorite ? strayHint() : "Drop it on a workspace to move it there" };
      }
      return { kind: "tab-place", tab: tab.id, tier, index: insertIndex(tierIds(tree, tab, tier), tab.id, over.id, edge), hint: tierHint(tab, tier) };
    }
    if (target.kind === "zone") {
      const tier = target.id as Tier;
      if (tier !== "favorites" && tab.favorite && tab.workspace_id !== workspace) {
        return { kind: "blocked", hint: strayHint() };
      }
      return { kind: "tab-place", tab: tab.id, tier, index: tierIds(tree, tab, tier).filter((other) => other !== tab.id).length, hint: tierHint(tab, tier) };
    }
    if (target.kind === "workspace") {
      const destination = tree.workspaces.find((candidate) => candidate.id === target.id);
      if (destination === undefined) {
        return null;
      }
      return destination.id === tab.workspace_id
        ? { kind: "blocked", hint: "It is already in this workspace" }
        : { kind: "tab-move", tab: tab.id, workspace: destination.id, hint: `Reopens in ${destination.name}, signed out of ${tabHost(tab)}` };
    }
    return { kind: "blocked", hint: "Drop a tab on a workspace to move it there" };
  }
  if (item.kind === "workspace") {
    const workspace = tree.workspaces.find((candidate) => candidate.id === item.id);
    if (workspace === undefined) {
      return null;
    }
    if (target.kind === "workspace") {
      const over = tree.workspaces.find((candidate) => candidate.id === target.id);
      if (over === undefined || over.id === workspace.id) {
        return null;
      }
      const ids = workspacesOf(tree, over.group_id).map((other) => other.id);
      return { kind: "workspace-place", workspace: workspace.id, group: over.group_id, index: insertIndex(ids, workspace.id, over.id, edge), hint: over.group_id === workspace.group_id ? "Put it here" : "Move it to this group" };
    }
    if (target.kind === "group") {
      const group = tree.groups.find((candidate) => candidate.id === target.id);
      if (group === undefined) {
        return null;
      }
      const count = workspacesOf(tree, group.id).filter((other) => other.id !== workspace.id).length;
      return { kind: "workspace-place", workspace: workspace.id, group: group.id, index: count, hint: `Move it to ${group.name}` };
    }
    return null;
  }
  if (target.kind !== "group" || target.id === item.id) {
    return null;
  }
  return { kind: "group-place", group: item.id, index: insertIndex(groupsOf(tree).map((group) => group.id), item.id, target.id, edge), hint: "Put the group here" };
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
  const reorders = (plan.kind === "tab-place" && kind === "tab") || (plan.kind === "workspace-place" && kind === "workspace") || (plan.kind === "group-place" && kind === "group");
  return reorders && edge !== null ? { edge } : { hot: true };
}
