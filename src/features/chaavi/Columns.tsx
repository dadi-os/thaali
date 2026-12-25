import type { ReactNode } from "react";
import { Splitter, useSplit } from "../../shared/ui/Splitter";
import { DETAIL_MIN_PX, folderBounds, listBounds, COLUMN_GAP_PX, FOLDERS_FROM_PX, FOLDERS_WIDTH_KEY, LIST_WIDTH_KEY } from "./layout";

/** Props of {@link Columns}. */
export type ColumnsProps = {
  /** The page's width, in px. */
  width: number;
  /** The folder pane; it leaves when the page is narrower than {@link FOLDERS_FROM_PX}. */
  folders: ReactNode;
  /** The list of items. */
  list: ReactNode;
  /** The open item, or the form that makes or edits one: it takes the room the other two leave. */
  detail: ReactNode;
};

/**
 * The vault's columns: folders, items and the open item, the first two resized by dragging the gap after them (double click for the
 * default width) and remembered on this device. However they are dragged the open item keeps {@link DETAIL_MIN_PX}.
 */
export function Columns({ width, folders, list, detail }: ColumnsProps) {
  const showsFolders = width >= FOLDERS_FROM_PX;
  const folderSplit = useSplit({ storageKey: FOLDERS_WIDTH_KEY, container: width, bounds: folderBounds });
  const listSplit = useSplit({ storageKey: LIST_WIDTH_KEY, container: showsFolders ? width - folderSplit.width : width, bounds: listBounds });
  return (
    <div className="flex min-h-0 min-w-0 flex-1 items-stretch">
      {showsFolders ? (
        <div className="relative flex min-h-0 flex-none" style={{ width: folderSplit.width, paddingRight: COLUMN_GAP_PX }}>
          {folders}
          <Splitter split={folderSplit} label="Resize folders" />
        </div>
      ) : null}
      <div className="relative flex min-h-0 flex-none" style={{ width: listSplit.width, paddingRight: COLUMN_GAP_PX }}>
        {list}
        <Splitter split={listSplit} label="Resize items" />
      </div>
      {detail}
    </div>
  );
}
