import type { SplitBounds } from "../../shared/ui/Splitter";

/** The page is narrower than this before the folder pane goes and the list and the open item share it, in px. */
export const FOLDERS_FROM_PX = 800;
/** The gap after a column, in px: part of the column's width, and where its divider is grabbed. */
export const COLUMN_GAP_PX = 14;
/** The least the open item keeps while the other columns are dragged, in px. */
export const DETAIL_MIN_PX = 260;
/** Where the columns' chosen widths are saved on this device. */
export const FOLDERS_WIDTH_KEY = "thaali.chaaviFoldersWidth";
export const LIST_WIDTH_KEY = "thaali.chaaviListWidth";

const FOLDERS = { min: 164, max: 374, start: 246 };
const LIST = { min: 214, max: 574, start: 414 };

/** The folder pane's bounds on a page `width` wide: the list's least and the open item's least always stay free. */
export function folderBounds(width: number): SplitBounds {
  const max = Math.max(FOLDERS.min, Math.min(FOLDERS.max, width - LIST.min - DETAIL_MIN_PX));
  return { min: FOLDERS.min, max, fallback: Math.min(FOLDERS.start, Math.round(width * 0.25)) };
}

/** The list's bounds in the `width` the folder pane leaves: the open item's least stays free, and by default the open item is the wider of the two. */
export function listBounds(width: number): SplitBounds {
  const max = Math.max(LIST.min, Math.min(LIST.max, width - DETAIL_MIN_PX));
  return { min: LIST.min, max, fallback: Math.min(LIST.start, Math.round(width * 0.39)) };
}
