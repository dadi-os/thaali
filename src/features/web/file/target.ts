import { BOX_SCHEME, parseBoxHref, boxHref } from "../../../shared/lib/content/boxLink";
import type { NasWebTab } from "../../../types/nas";

/** What a file tab points at: an absolute box path, a folder when it was linked with a trailing slash. */
export type FileTarget = {
  path: string;
  folder: boolean;
};

/**
 * The target of a file tab. The box stores `box://…` or an absolute path; a trailing slash marks a folder.
 * @throws When the tab names no readable box path.
 */
export function targetOf(tab: Pick<NasWebTab, "path">): FileTarget {
  const raw = tab.path ?? "";
  const parsed = parseBoxHref(raw.startsWith(BOX_SCHEME) ? raw : `${BOX_SCHEME}${raw}`);
  if (parsed === null) {
    throw new Error(`file tab names no box path: "${raw}"`);
  }
  return parsed;
}

/** The `path` a file tab is stored with for `target`. */
export function tabPathOf(target: FileTarget): string {
  return boxHref(target.path, target.folder);
}
