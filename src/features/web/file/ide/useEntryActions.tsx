import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { pushToast } from "../../../../contexts/toasts";
import { recordUndo } from "../../../../contexts/undo";
import { nas } from "../../../../shared/api";
import { openWithDefaultApp } from "../../../../shared/desktop/download";
import type { ActionList } from "../../../../shared/interaction/actions";
import { useDragReorder, type Carried } from "../../../../shared/interaction/useDragReorder";
import { baseName, childPath, parentPath } from "../../../../shared/lib/content/fileLink";
import { failureFacts } from "../../../../shared/states/failure";
import type { NasFileEntry } from "../../../../types/nas";
import { MovePicker } from "../explorer";
import type { PopoverAnchor } from "../../../../shared/overlay/Popover";
import { listKey, useRefreshFiles } from "../explorer/useFolder";
import { createAtOnce, fileActions, moveAtOnce, putBack, refusalWords, refuseTaken, renameAtOnce, trashAtOnce, type Moved } from "../fileActions";
import { fileOf, folderDropKey, parseFolderDrop } from "../fileDrag";
import { useOpenFile } from "../useOpenFile";
import type { Naming, Session, Upload } from "./session";

/**
 * The actions on the entries of an IDE tab: new file and folder (made at once under a default name, typed over in place, Cmd-Z takes them back), rename in place, move, trash with Cmd-Z, copy link or path, download, open with the default app, open in a tab of its own.
 * Each write is listed at once and sent after; a refused one is taken back and said in a toast, or under the name where the field is still open.
 * What the tab shows follows its files once Nas answers: a renamed or moved file keeps its edits and its place, and a trashed one that was on show gives way to its folder.
 * A file or folder row dragged onto a folder moves into it (a taken name, itself or a folder inside itself refuse it), and files dragged in from the Mac upload into the folder they are dropped on, each listed
 * there while it is on its way; Cmd-Z takes either back.
 * @returns `actionsFor`, the menu for an entry (null is the root's own space), `naming`, which keeps or leaves the name typed in place, `uploads`, which sends a failed upload again or lets it go, and `dialogs`, to be drawn once.
 */
/** Where the move picker opens: beside the moved entry's row in the tree, else beside its heading, else where focus is. */
function anchorOf(path: string): PopoverAnchor {
  const row = document.querySelector(`[role=treeitem][data-path="${CSS.escape(path)}"]`) ?? document.querySelector("header nav") ?? document.activeElement;
  const box = row?.getBoundingClientRect();
  return box === undefined ? { x: 0, y: 0, radius: 0 } : { x: box.right, y: box.top + box.height / 2, radius: 0 };
}

export function useEntryActions(session: Session): { actionsFor: (entry: NasFileEntry | null, at?: "tree" | "header", clicks?: boolean) => ActionList; naming: { submit: (name: string) => Promise<void>; cancel: () => void }; uploads: { retry: (id: string) => void; dismiss: (id: string) => void }; dialogs: ReactNode } {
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

  /** Sends one file from the Mac into its folder: listed there while it is on its way, and kept with the reason if it does not arrive. */
  const send = async (upload: Upload): Promise<string | null> => {
    session.setUpload(upload.id, { ...upload, failed: null });
    try {
      const landed = await nas.uploadFile(upload.folder, upload.file);
      session.setUpload(upload.id, null);
      refresh();
      session.land(landed.path);
      return landed.path;
    } catch (failure) {
      session.setUpload(upload.id, { ...upload, failed: failureFacts(failure).message });
      return null;
    }
  };
  /** Uploads files into `folder`, one after another, and records one undo for those that arrived (it moves them to the trash). */
  const upload = async (files: readonly File[], folder: string) => {
    const stamp = Date.now();
    const queued = files.map((file, index): Upload => ({ id: `${stamp}:${index}:${file.name}`, folder, file, failed: null }));
    queued.forEach((one) => session.setUpload(one.id, one));
    const landed: string[] = [];
    for (const one of queued) {
      const path = await send(one);
      if (path !== null) landed.push(path);
    }
    if (landed.length > 0) {
      recordUndo({ label: landed.length === 1 ? `upload ${baseName(landed[0]!)}` : `upload ${landed.length} files`, undo: () => Promise.all(landed.map((path) => nas.trashFile(path))).finally(refresh) });
    }
  };
  const uploads = {
    retry: (id: string) => {
      const failed = session.uploads.find((one) => one.id === id);
      if (failed !== undefined) {
        void send(failed).then((path) => path !== null && recordUndo({ label: `upload ${baseName(path)}`, undo: () => nas.trashFile(path).finally(refresh) }));
      }
    },
    dismiss: (id: string) => session.setUpload(id, null),
  };

  /** Why `folder` will not take the carried file: it is the file's own folder (`"stay"`), the file itself or inside it, or a name there is taken. */
  const moveInto = (held: Carried, folder: string): "ok" | "stay" | "refuse" => {
    const file = fileOf(held)!;
    if (parentPath(file.path) === folder) {
      return "stay";
    }
    if (folder === file.path || folder.startsWith(`${file.path}/`)) {
      return "refuse";
    }
    try {
      refuseTaken(queryClient, folder, [baseName(file.path)]);
    } catch {
      return "refuse";
    }
    return "ok";
  };
  useDragReorder<{ folder: string; self: boolean }>({
    parseTarget: (key) => {
      const target = parseFolderDrop(key);
      // Another file tab's folders are that tab's: only what this tab shows is answered for.
      return target !== null && (target.folder === session.root || target.folder.startsWith(`${session.root}/`) || target.folder === parentPath(session.current)) ? target : null;
    },
    plan: (held, target, at) => {
      const moving = fileOf(held) !== null;
      if (!moving && held.kind !== "files") {
        return null;
      }
      const answer = moving ? moveInto(held, target.folder) : "ok";
      if (answer === "stay") {
        return "stay";
      }
      if (answer === "refuse") {
        return { type: "refuse" };
      }
      // A closed folder in the tree opens under a thing that rests on it, so a folder inside it can be reached.
      const closed = target.self && at.element.getAttribute("aria-expanded") === "false";
      return { type: "into", ...(closed ? { spring: () => session.toggle(target.folder, true) } : {}), ...(target.self ? {} : { on: folderDropKey(target.folder) }) };
    },
    onDrop: (held, target) => {
      const file = fileOf(held);
      if (file === null) {
        // A closed folder opens for what was dropped on it, so each file is seen on its way and one that fails is not lost inside it.
        if (target.folder.startsWith(`${session.root}/`)) {
          session.toggle(target.folder, true);
        }
        void upload(held.files ?? [], target.folder);
        return undefined;
      }
      const name = baseName(file.path);
      void move([file.entry ?? { name, path: file.path, kind: file.folder ? "folder" : "file", size: 0, modified: new Date().toISOString(), media_type: "" }], target.folder);
      return { at: `[data-path="${CSS.escape(childPath(target.folder, name))}"]`, whole: true };
    },
  });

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
  return { actionsFor, naming, uploads, dialogs };
}
