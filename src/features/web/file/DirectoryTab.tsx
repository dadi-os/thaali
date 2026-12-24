import { useState } from "react";
import { FilePane } from "../../../shared/components/Files/FilePreview";
import { Explorer } from "../../../shared/components/Files/Explorer";
import { useOpenBox } from "./useOpenBox";
import type { NasFileEntry } from "../../../types/nas";

/** Props of {@link DirectoryTab}. */
export type DirectoryTabProps = {
  /** The folder the tab points at; the tab can go anywhere below the home from there, but it stays pointed at this one. */
  path: string;
};

/**
 * A folder as a tab: the explorer (folder tree, sortable list, filter, upload by drop, rename, move, trash, copy link, context menu and keyboard) with the selected file's preview beside the list.
 * A single press selects and previews; Enter or a double-click on a file opens it as its own tab, so a folder is a launcher.
 */
export function DirectoryTab({ path }: DirectoryTabProps) {
  const openBox = useOpenBox();
  const [folder, setFolder] = useState(path);
  const [selection, setSelection] = useState<NasFileEntry[]>([]);
  const [filter, setFilter] = useState("");
  const previewed = selection.length === 1 && selection[0]!.kind !== "folder" ? selection[0]! : null;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Explorer folder={folder} onFolderChange={setFolder} selection={selection} onSelectionChange={setSelection} filter={filter} onFilterChange={setFilter} onOpenFile={(entry) => void openBox(entry.path, false)}>
        {previewed === null ? undefined : <FilePane key={previewed.path} entry={previewed} />}
      </Explorer>
    </div>
  );
}
