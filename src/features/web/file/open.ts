import { folderIdOf } from "../tree";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { targetOf, type FileTarget } from "./target";

/** Where a link to `target` lands in `workspace`: the tab already showing it, else the folder to make one in (null is the workspace root). */
export type FilePlacement = { tab: NasWebTab } | { tab: null; folder: string | null };

/**
 * Finds the tab for a `file://` link. A tab of this workspace that already points at the same path is focused, never duplicated, so a file has one buffer and one set of unsaved edits.
 * Otherwise the new tab goes where it was opened from: in the folder of the tab on show (`from`) when it is in this workspace and in one, else at the workspace root.
 */
export function placeFileTab(tree: NasWebTree, workspace: string, target: FileTarget, from: string | null): FilePlacement {
  const existing = tree.tabs.find((tab) => {
    if (tab.workspace_id !== workspace || tab.kind !== "file" || tab.path === undefined) {
      return false;
    }
    const held = targetOf(tab);
    return held.path === target.path && held.folder === target.folder;
  });
  if (existing !== undefined) {
    return { tab: existing };
  }
  const opener = from === null ? undefined : tree.tabs.find((tab) => tab.id === from && tab.workspace_id === workspace);
  return { tab: null, folder: opener === undefined ? null : folderIdOf(opener) };
}
