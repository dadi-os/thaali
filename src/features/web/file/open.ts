import { foldersOf } from "../tree";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { FILE_SCHEME, parseFileHref } from "../../../shared/lib/content/fileLink";
import { targetOf, type FileTarget } from "./target";

/** Whether `ancestor` is `path` or a folder above it. */
function covers(ancestor: string, path: string): boolean {
  return path === ancestor || path.startsWith(ancestor === "/" ? "/" : `${ancestor}/`);
}

/** Where a link to `target` lands in `workspace`: the tab already showing it, else the folder to make one in (null is the workspace root). */
export type FilePlacement = { tab: NasWebTab } | { tab: null; folder: string | null };

/**
 * Finds the tab for a `file://` link. A tab of this workspace that already points at the same path is focused, never duplicated, so a file has one buffer and one set of unsaved edits.
 * Otherwise the new tab goes in the folder whose bound `path` is the deepest one containing the target (so a file in a project lands with that project's tabs), else at the workspace root.
 */
export function placeFileTab(tree: NasWebTree, workspace: string, target: FileTarget): FilePlacement {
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
  let best: { id: string; depth: number } | null = null;
  for (const folder of foldersOf(tree, workspace)) {
    const bound = folder.path === undefined ? null : parseFileHref(folder.path.startsWith(FILE_SCHEME) ? folder.path : `${FILE_SCHEME}${folder.path}`);
    if (bound !== null && covers(bound.path, target.path) && (best === null || bound.path.length > best.depth)) {
      best = { id: folder.id, depth: bound.path.length };
    }
  }
  return { tab: null, folder: best === null ? null : best.id };
}
