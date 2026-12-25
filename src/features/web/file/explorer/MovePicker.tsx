import { useEffect, useState } from "react";
import { Popover, type PopoverAnchor } from "../../../../shared/overlay/Popover";
import { Button } from "../../../../shared/ui/Button";
import { Truncate } from "../../../../shared/ui/Truncate";
import type { NasFileEntry } from "../../../../types/nas";
import { BOX_HOME } from "../../../../shared/lib/content/fileLink";
import { FolderTree } from "./FolderTree";
import { useRetained } from "../../../../shared/hooks/useRetained";

/** Props of {@link MovePicker}. */
export type MovePickerProps = {
  /** What is being moved; the picker shows while there are some. */
  entries: NasFileEntry[] | null;
  /** Where it opens beside: the row (or heading) of what is being moved. */
  anchor: PopoverAnchor;
  /** The folder the entries are in, where the picker starts. */
  folder: string;
  /** The move is in flight: Move here rests until it settles. */
  pending: boolean;
  /** Why the last attempt failed, kept until the next attempt. */
  error: string | null;
  /** Leave without moving: Escape, or a press outside. */
  onCancel: () => void;
  /** Move the entries into the chosen folder. */
  onMove: (folder: string) => void;
  /** A folder's children could not be loaded. */
  onTreeError: (err: unknown) => void;
};

/** A folder's path as the picker says it: under the home, without it ("Projects/thaali"), or "Home". */
function placeOf(folder: string): string {
  return folder === BOX_HOME ? "Home" : folder.startsWith(`${BOX_HOME}/`) ? folder.slice(BOX_HOME.length + 1) : folder;
}

/**
 * Where to move files, asked beside them: a panel anchored to the row being moved, holding the folder tree (the shared Tree)
 * with the chosen folder marked, and Move here. No close button: Escape or a press outside leaves it.
 */
export function MovePicker({ entries, anchor, folder, pending, error, onCancel, onMove, onTreeError }: MovePickerProps) {
  const [target, setTarget] = useState(folder);
  useEffect(() => setTarget(folder), [folder, entries]);
  const shown = useRetained(entries);
  const what = shown === null ? "" : shown.length === 1 ? shown[0]!.name : `${shown.length} items`;
  return (
    <Popover open={entries !== null} anchor={anchor} onClose={() => !pending && onCancel()} widthPx={320} maxHeightPx={440} reserveRoom={false} aria-label={`Move ${what}`}>
      <div className="flex min-h-0 flex-1 flex-col gap-2.5 p-3">
        <div className="flex min-w-0 flex-col gap-0.5 px-1">
          <Truncate text={`Move ${what}`} className="text-[14px] font-semibold" />
          <Truncate text={target === folder ? "Choose the folder it goes into" : `Into ${placeOf(target)}`} className="text-[12.5px] text-ink-muted" />
        </div>
        <div className="scroll min-h-0 flex-1 overflow-auto" style={{ maxHeight: 280 }}>
          <FolderTree current={target} onOpenFolder={setTarget} onError={onTreeError} label="Destination folders" />
        </div>
        {error === null ? null : (
          <span role="alert" data-selectable className="px-1 text-[13px] leading-[18px] text-error [overflow-wrap:anywhere]">
            {error}
          </span>
        )}
        <Button tone="fill" size="lg" disabled={pending || target === folder} onClick={() => onMove(target)}>
          {pending ? "Moving…" : "Move here"}
        </Button>
      </div>
    </Popover>
  );
}
