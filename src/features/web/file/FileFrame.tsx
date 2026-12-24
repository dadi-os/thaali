import { useState, type ReactNode } from "react";
import { note } from "../../../contexts/note";
import { recordUndo } from "../../../contexts/undo";
import { pushToast } from "../../../contexts/toasts";
import { openWithDefaultApp } from "../../../shared/desktop/download";
import { failureFacts } from "../../../shared/states/failure";
import { nas } from "../../../shared/api";
import { AnchoredMenu } from "../../../shared/overlay/AnchoredMenu";
import { Button } from "../../../shared/ui/Button";
import { MovePicker } from "../../../shared/components/Files/Explorer";
import { ConfirmDialog } from "../../../shared/overlay/ConfirmDialog";
import { fileActions, moveEntries, putBack, renameEntry, trashEntries, type Moved } from "../../../shared/components/Files/fileActions";
import { useRefreshFiles } from "../../../shared/components/Files/Explorer/useFolder";
import { parentPath } from "../../../shared/lib/content/boxLink";
import type { NasFileEntry, NasWebTab } from "../../../types/nas";
import { useWebActions } from "../data/useWebActions";
import { FieldDialog, type FieldAsk } from "../sidebar/dialogs";
import { Header } from "./Header";
import { useOpenBox } from "./useOpenBox";

/** Props of {@link FileFrame}. */
export type FileFrameProps = {
  tab: NasWebTab;
  entry: NasFileEntry;
  /** What the file is doing now, after its name. */
  status?: ReactNode;
  /** The mode switch, before the actions menu. */
  controls?: ReactNode;
  /** A line under the header that asks something of the person: a conflict, a change made under their edits. */
  banner?: ReactNode;
  children: ReactNode;
};

/**
 * The frame of a file tab: header with the path as links, the actions every file has (copy link or path, download, open with the default app, rename, move, trash)
 * and the dialogs they need. A renamed or moved file keeps its tab: the tab for the new path is opened and this one closes. A trashed file stays on screen as gone, and Cmd-Z puts it back.
 */
export function FileFrame({ tab, entry, status, controls, banner, children }: FileFrameProps) {
  const openBox = useOpenBox();
  const web = useWebActions();
  const refresh = useRefreshFiles();
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const [field, setField] = useState<FieldAsk | null>(null);
  const [moving, setMoving] = useState<NasFileEntry[] | null>(null);
  const [trashing, setTrashing] = useState<NasFileEntry[] | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const follow = async (path: string) => {
    await openBox(path, false);
    await web.deleteTab(tab);
  };
  const undoable = (label: string, moves: readonly Moved[]) => {
    if (moves.length > 0) {
      recordUndo({ label, undo: () => putBack(moves).finally(refresh) });
    }
  };
  const settle = async (work: () => Promise<void>, done: () => void) => {
    setPending(true);
    setError(null);
    try {
      await work();
      done();
    } catch (failure) {
      setError(failureFacts(failure).message);
    } finally {
      setPending(false);
      await refresh();
    }
  };

  const actions = [
    ...fileActions([entry], {
      onRename: () => setField({ title: "Rename file", label: "Name", initial: entry.name, confirm: "Rename", submit: async (value) => {
        const moved = await renameEntry(entry, value);
        undoable(`rename ${entry.name}`, [{ from: entry.path, to: moved }]);
        await follow(moved);
      } }),
      onMove: (entries) => {
        setError(null);
        setMoving(entries);
      },
      onTrash: (entries) => {
        setError(null);
        setTrashing(entries);
      },
    }),
    "separator" as const,
    { id: "file.open-with", label: "Open with default app", run: async () => openWithDefaultApp(entry.name, await nas.getFileBlob(entry.path)).catch((failure: unknown) => pushToast({ key: `open-with:${entry.path}`, tone: "error", title: "Couldn’t open it", body: failureFacts(failure).message })) },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Header path={entry.path} onFolder={(path) => void openBox(path, true)} status={status}>
        {controls}
        <Button tone="quiet" size="sm" aria-haspopup="menu" onClick={(event) => setMenu(event.currentTarget.getBoundingClientRect())}>
          Actions
        </Button>
      </Header>
      {banner}
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      <AnchoredMenu actions={actions} anchor={menu} onClose={() => setMenu(null)} width={230} />
      <FieldDialog ask={field} onClose={() => setField(null)} />
      <MovePicker
        key={moving === null ? "closed" : "open"}
        entries={moving}
        folder={parentPath(entry.path)}
        pending={pending}
        error={error}
        onCancel={() => setMoving(null)}
        onMove={(folder) =>
          void settle(
            async () => {
              const moves: Moved[] = [];
              try {
                await moveEntries(moving!, folder, (one) => moves.push(one));
              } finally {
                undoable("move", moves);
              }
              await follow(moves[0]!.to);
            },
            () => setMoving(null),
          )
        }
        onTreeError={(failure) => setError(failureFacts(failure).message)}
      />
      <ConfirmDialog
        open={trashing !== null}
        title={`Move ${entry.name} to the trash?`}
        detail="It stays in the trash for 14 days, then it is removed."
        confirmLabel="Move to trash"
        pending={pending}
        error={error}
        onCancel={() => setTrashing(null)}
        onConfirm={() =>
          void settle(
            async () => {
              const moves: Moved[] = [];
              try {
                await trashEntries(trashing!, (one) => moves.push(one));
              } finally {
                undoable("move to the trash", moves);
              }
              note("Moved to the trash. Cmd-Z puts it back.");
            },
            () => setTrashing(null),
          )
        }
      />
    </div>
  );
}
