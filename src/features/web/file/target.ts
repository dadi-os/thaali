import { FILE_SCHEME, parseFileHref, fileHref, type LineRange } from "../../../shared/lib/content/fileLink";
import type { NasWebTab } from "../../../types/nas";

/** What a file tab points at: an absolute box path, a folder when it was linked with a trailing slash. */
export type FileTarget = {
  path: string;
  folder: boolean;
  /** The lines to show, from a `#L40-L52` anchor. */
  line?: LineRange;
};

/**
 * The target of a file tab. The box stores `file://…` or an absolute path; a trailing slash marks a folder.
 * @throws When the tab names no readable box path.
 */
export function targetOf(tab: Pick<NasWebTab, "path">): FileTarget {
  const raw = tab.path ?? "";
  const parsed = parseFileHref(raw.startsWith(FILE_SCHEME) ? raw : `${FILE_SCHEME}${raw}`);
  if (parsed === null) {
    throw new Error(`file tab names no box path: "${raw}"`);
  }
  return parsed;
}

/** The `path` a file tab is stored with for `target`. */
export function tabPathOf(target: FileTarget): string {
  return fileHref(target.path, target.folder, target.line);
}
