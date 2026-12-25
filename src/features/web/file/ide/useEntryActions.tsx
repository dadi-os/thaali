import { useState, type ReactNode } from "react";
import { note } from "../../../../contexts/note";
import { pushToast } from "../../../../contexts/toasts";
import { recordUndo } from "../../../../contexts/undo";
import { nas } from "../../../../shared/api";
import { openWithDefaultApp } from "../../../../shared/desktop/download";
import type { ActionList } from "../../../../shared/interaction/actions";
import { childPath, parentPath } from "../../../../shared/lib/content/fileLink";
import { ConfirmDialog } from "../../../../shared/overlay/ConfirmDialog";
import { failureFacts } from "../../../../shared/states/failure";
import type { NasFileEntry } from "../../../../types/nas";
import { MovePicker } from "../explorer";
import { useRefreshFiles } from "../explorer/useFolder";
import { createFolder, fileActions, moveEntries, putBack, renameEntry, trashEntries, type Moved } from "../fileActions";
import { useOpenFile } from "../useOpenFile";
import type { Naming, Session } from "./session";

/**
 * The actions on the entries of an IDE tab: new file and folder (made at once under a default name, typed over in place, Cmd-Z takes them back), rename in place, move, trash with Cmd-Z, copy link or path, download, open with the default app, open in a tab of its own.
 * What the tab shows follows its files: a renamed or moved file keeps its edits and its place, and a trashed one that was on show gives way to its folder.
 * @returns `actionsFor`, the menu for an entry (null is the root's own space), `naming`, which keeps or leaves the name typed in place, and `dialogs`, to be drawn once.
 */
export function useEntryActions(session: Session): { actionsFor: (entry: NasFileEntry | null, at?: "tree" | "header") => ActionList; naming: { submit: (name: string) => Promise<void>; cancel: () => void }; dialogs: ReactNode } {
  const openBox = useOpenFile();
  const refresh = useRefreshFiles();
  const [moving, setMoving] = useState<NasFileEntry[] | null>(null);
  const [trashing, setTrashing] = useState<NasFileEntry[] | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const undoable = (label: string, moves: readonly Moved[]) => {
    if (moves.length > 0) {
      recordUndo({ label, undo: () => putBack(moves).then(() => moves.forEach((one) => session.moved(one.to, one.from))).finally(refresh) });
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
  const folderOf = (entry: NasFileEntry | null) => (entry === null ? session.root : entry.kind === "folder" ? entry.path : parentPath(entry.path));
  const make = async (naming: Extract<Naming, { kind: "create" }>, name: string) => {
    const path = childPath(naming.folder, name);
    if (naming.type === "folder") {
      await createFolder(naming.folder, name);
    } else {
      await nas.writeFile(path, "");
    }
    recordUndo({
      label: `make ${name}`,
      undo: () =>
        nas
          .trashFile(path)
          .then(() => {
            if (session.current === path || session.current.startsWith(`${path}/`)) {
              session.show(naming.folder);
            }
            session.forget(path);
          })
          .finally(refresh),
    });
    await refresh();
    session.name(null);
    session.land(path);
    session.show(path);
  };
  const rename = async (entry: NasFileEntry, name: string) => {
    const moved = await renameEntry(entry, name);
    session.moved(entry.path, moved);
    undoable(`rename ${entry.name}`, [{ from: entry.path, to: moved }]);
    await refresh();
    session.name(null);
    session.land(moved);
  };
  const naming = {
    submit: async (name: string) => {
      const now = session.naming;
      if (now?.kind === "create") {
        await make(now, name);
      } else if (now?.kind === "rename") {
        await rename(now.entry, name);
      }
    },
    cancel: () => session.name(null),
  };

  const actionsFor = (entry: NasFileEntry | null, at: "tree" | "header" = "tree"): ActionList => {
    const folder = folderOf(entry);
    return [
      { id: "ide.new-file", label: "New file", icon: "plus", run: () => session.name({ kind: "create", folder, type: "file" }) },
      ...fileActions(entry === null ? [] : [entry], {
        onNewFolder: () => session.name({ kind: "create", folder, type: "folder" }),
        onOpen: entry === null ? undefined : (one) => session.show(one.path),
        onRename: (one) => session.name({ kind: "rename", entry: one, at }),
        onMove: (entries) => {
          setError(null);
          setMoving(entries);
        },
        onTrash: (entries) => {
          setError(null);
          setTrashing(entries);
        },
      }),
      ...(entry === null
        ? []
        : [
            "separator" as const,
            { id: "ide.open-tab", label: "Open in a new tab", icon: "external" as const, shortcut: "mod+click", run: () => openBox(entry.path, entry.kind === "folder", { background: true }) },
            ...(entry.kind === "file" ? [{ id: "ide.open-with", label: "Open with default app", icon: "external" as const, run: async () => openWithDefaultApp(entry.name, await nas.getFileBlob(entry.path)).catch((failure: unknown) => pushToast({ key: `open-with:${entry.path}`, tone: "error" as const, title: "Couldn’t open it", body: failureFacts(failure).message })) }] : []),
          ]),
    ];
  };

  const first = moving?.[0] ?? trashing?.[0];
  const dialogs = (
    <>
      <MovePicker
        key={moving === null ? "closed" : "open"}
        entries={moving}
        folder={first === undefined ? session.root : parentPath(first.path)}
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
                moves.forEach((one) => session.moved(one.from, one.to));
                undoable("move", moves);
              }
            },
            () => setMoving(null),
          )
        }
        onTreeError={(failure) => setError(failureFacts(failure).message)}
      />
      <ConfirmDialog
        open={trashing !== null}
        title={trashing === null ? "" : trashing.length === 1 ? `Move ${trashing[0]!.name} to the trash?` : `Move ${trashing.length} items to the trash?`}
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
                for (const one of moves) {
                  if (session.current === one.from || session.current.startsWith(`${one.from}/`)) {
                    session.show(parentPath(one.from));
                  }
                  session.forget(one.from);
                }
                undoable("move to the trash", moves);
              }
              note("Moved to the trash. Cmd-Z puts it back.");
            },
            () => setTrashing(null),
          )
        }
      />
    </>
  );
  return { actionsFor, naming, dialogs };
}
