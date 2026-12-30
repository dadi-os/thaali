import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { pushToast } from "../../../../contexts/toasts";
import { recordUndo } from "../../../../contexts/undo";
import { nas } from "../../../../shared/api";
import { openWithDefaultApp } from "../../../../shared/desktop/download";
import type { ActionList } from "../../../../shared/interaction/actions";
import { childPath, parentPath } from "../../../../shared/lib/content/fileLink";
import { failureFacts } from "../../../../shared/states/failure";
import type { NasFileEntry } from "../../../../types/nas";
import { MovePicker } from "../explorer";
import type { PopoverAnchor } from "../../../../shared/overlay/Popover";
import { listKey, useRefreshFiles } from "../explorer/useFolder";
import { createAtOnce, fileActions, moveAtOnce, putBack, refusalWords, refuseTaken, renameAtOnce, trashAtOnce, type Moved } from "../fileActions";
import { useOpenFile } from "../useOpenFile";
import type { Naming, Session } from "./session";

/**
 * The actions on the entries of an IDE tab: new file and folder (made at once under a default name, typed over in place, Cmd-Z takes them back), rename in place, move, trash with Cmd-Z, copy link or path, download, open with the default app, open in a tab of its own.
 * Each write is listed at once and sent after; a refused one is taken back and said in a toast, or under the name where the field is still open.
 * What the tab shows follows its files once Nas answers: a renamed or moved file keeps its edits and its place, and a trashed one that was on show gives way to its folder.
 * @returns `actionsFor`, the menu for an entry (null is the root's own space), `naming`, which keeps or leaves the name typed in place, and `dialogs`, to be drawn once.
 */
/** Where the move picker opens: beside the moved entry's row in the tree, else beside its heading, else where focus is. */
function anchorOf(path: string): PopoverAnchor {
  const row = document.querySelector(`[role=treeitem][data-path="${CSS.escape(path)}"]`) ?? document.querySelector("header nav") ?? document.activeElement;
  const box = row?.getBoundingClientRect();
  return box === undefined ? { x: 0, y: 0, radius: 0 } : { x: box.right, y: box.top + box.height / 2, radius: 0 };
}

export function useEntryActions(session: Session): { actionsFor: (entry: NasFileEntry | null, at?: "tree" | "header", clicks?: boolean) => ActionList; naming: { submit: (name: string) => Promise<void>; cancel: () => void }; dialogs: ReactNode } {
  const openBox = useOpenFile();
  const queryClient = useQueryClient();
  const refresh = useRefreshFiles();
  const [moving, setMoving] = useState<{ entries: NasFileEntry[]; anchor: PopoverAnchor } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const undoable = (label: string, moves: readonly Moved[]) => {
    if (moves.length > 0) {
      recordUndo({ label, undo: () => putBack(moves).then(() => moves.forEach((one) => session.moved(one.to, one.from))).finally(refresh) });
    }
  };
  const sayFailed = (key: string, title: string, failure: unknown) => pushToast({ key, tone: "error", title, body: failureFacts(failure).message });
  const folderOf = (entry: NasFileEntry | null) => (entry === null ? session.root : entry.kind === "folder" ? entry.path : parentPath(entry.path));
  const make = async (naming: Extract<Naming, { kind: "create" }>, name: string) => {
    const path = childPath(naming.folder, name);
    await createAtOnce(queryClient, naming.folder, name, naming.type);
    recordUndo({
      label: `make ${name}`,
      undo: () =>
        nas
          .trashFile(path)
          .then(() => {
            session.removed(path);
            session.forget(path);
          })
          .finally(refresh),
    });
    session.land(path);
    session.uncover(path);
    session.look(path);
  };
  const rename = async (entry: NasFileEntry, name: string) => {
    const moved = await renameAtOnce(queryClient, entry, name);
    session.moved(entry.path, moved);
    undoable(`rename ${entry.name}`, [{ from: entry.path, to: moved }]);
    session.land(moved);
  };
  /**
   * Moves entries to the trash at once (it is kept 14 days, so nothing asks first). Once Nas says where they went, the tree shows an Undo row where the first stood, and Cmd-Z works too.
   * A refusal stops it: the refused entry and those after it come back, the ones before it stay gone with their undo, and a toast says which, why and how many.
   */
  const trash = async (entries: NasFileEntry[]) => {
    const folder = parentPath(entries[0]!.path);
    const listed = queryClient.getQueriesData<{ entries: NasFileEntry[] }>({ queryKey: listKey(folder) }).find(([, data]) => data !== undefined)?.[1]?.entries ?? [];
    const at = listed.findIndex((one) => one.path === entries[0]!.path);
    const after = at > 0 ? listed[at - 1]!.path : null;
    const written = await trashAtOnce(queryClient, entries);
    const { moves, refused } = written;
    if (refused !== null) {
      pushToast({ key: `trash:${folder}`, tone: "error", title: `Couldn’t move ${entries.length === 1 ? "it" : "all of them"} to the trash`, body: refusalWords(written, failureFacts(refused.failure).message, "moved to the trash") });
    }
    for (const one of moves) {
      session.removed(one.from);
      session.forget(one.from);
    }
    if (moves.length > 0) {
      const entry = { label: "move to the trash", undo: () => putBack(moves).then(() => moves.forEach((one) => session.land(one.from))).finally(refresh) };
      recordUndo(entry);
      const name = entries.find((one) => one.path === moves[0]!.from)!.name;
      session.setGone({ folder, after, entry, text: moves.length === 1 ? name : `${moves.length} items` });
    }
  };
  /** Moves entries into `folder` at once. A refusal stops it: the refused entry and those after it come back, and a toast says which, why and how many. */
  const move = async (entries: NasFileEntry[], folder: string) => {
    const written = await moveAtOnce(queryClient, entries, folder);
    const { moves, refused } = written;
    if (refused !== null) {
      pushToast({ key: `move:${folder}`, tone: "error", title: `Couldn’t move ${entries.length === 1 ? "it" : "all of them"}`, body: refusalWords(written, failureFacts(refused.failure).message, "moved") });
    }
    moves.forEach((one) => session.moved(one.from, one.to));
    undoable("move", moves);
  };

  const naming = {
    // A taken name rejects into the field before anything is sent. The field then closes at once, except in the heading, which keeps the new name until Nas answers and shows a refusal under it.
    submit: async (name: string) => {
      const now = session.naming;
      if (now?.kind === "create") {
        refuseTaken(queryClient, now.folder, [name]);
        session.name(null);
        void make(now, name).catch((failure: unknown) => sayFailed(`new:${childPath(now.folder, name)}`, "Couldn’t make it", failure));
      } else if (now?.kind === "rename") {
        refuseTaken(queryClient, parentPath(now.entry.path), [name]);
        if (now.at === "header") {
          await rename(now.entry, name);
          session.name(null);
        } else {
          session.name(null);
          void rename(now.entry, name).catch((failure: unknown) => sayFailed(`rename:${now.entry.path}`, "Couldn’t rename it", failure));
        }
      }
    },
    cancel: () => session.name(null),
  };

  const actionsFor = (entry: NasFileEntry | null, at: "tree" | "header" = "tree", clicks = false): ActionList => {
    const folder = folderOf(entry);
    return [
      { id: "ide.new-file", label: "New file", icon: "doc", run: () => session.name({ kind: "create", folder, type: "file" }) },
      ...fileActions(entry === null ? [] : [entry], {
        onNewFolder: () => session.name({ kind: "create", folder, type: "folder" }),
        onOpen: entry === null || clicks ? undefined : (one) => session.look(one.path),
        onRename: (one) => session.name({ kind: "rename", entry: one, at }),
        onMove: (entries) => {
          setError(null);
          setMoving({ entries, anchor: anchorOf(entries[0]!.path) });
        },
        onTrash: (entries) => void trash(entries),
      }),
      ...(entry === null
        ? []
        : [
            "separator" as const,
            ...(clicks ? [] : [{ id: "ide.open-tab", label: "Open in a new tab", icon: "external" as const, run: () => openBox(entry.path, entry.kind === "folder", { background: true }) }]),
            ...(entry.kind === "file" ? [{ id: "ide.open-with", label: "Open with default app", icon: "external" as const, run: async () => openWithDefaultApp(entry.name, await nas.getFileBlob(entry.path)).catch((failure: unknown) => pushToast({ key: `open-with:${entry.path}`, tone: "error" as const, title: "Couldn’t open it", body: failureFacts(failure).message })) }] : []),
          ]),
    ];
  };

  const first = moving?.entries[0];
  const dialogs = (
    <>
      <MovePicker
        entries={moving?.entries ?? null}
        anchor={moving?.anchor ?? { x: 0, y: 0, radius: 0 }}
        folder={first === undefined ? session.root : parentPath(first.path)}
        error={error}
        onCancel={() => setMoving(null)}
        onMove={(folder) => {
          try {
            refuseTaken(queryClient, folder, moving!.entries.map((one) => one.name));
          } catch (failure) {
            setError(failureFacts(failure).message);
            return;
          }
          setMoving(null);
          void move(moving!.entries, folder);
        }}
        onTreeError={(failure) => setError(failureFacts(failure).message)}
      />
    </>
  );
  return { actionsFor, naming, dialogs };
}
