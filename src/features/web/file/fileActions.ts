import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { note } from "../../../contexts/note";
import { nas } from "../../../shared/api";
import { ApiError } from "../../../shared/api/errors";
import { copyText } from "../../../shared/desktop/clipboard";
import { saveFile } from "../../../shared/desktop/download";
import type { ActionList } from "../../../shared/interaction/actions";
import { fileHref, childPath, parentPath } from "../../../shared/lib/content/fileLink";
import type { NasFileEntry, NasFileList } from "../../../types/nas";
import { arrange, DEFAULT_SORT } from "./explorer/listing";
import { listKey } from "./explorer/useFolder";

/** What the actions on files need from the surface that shows them; an action whose handler is absent is not offered. */
export type FileActionDeps = {
  /** Open the entry: a folder lists, a file previews. */
  onOpen?: (entry: NasFileEntry) => void;
  /** Start renaming the entry in place. */
  onRename?: (entry: NasFileEntry) => void;
  /** Ask where the entries should move to. */
  onMove?: (entries: NasFileEntry[]) => void;
  /** Start a new folder in the open folder. */
  onNewFolder?: () => void;
  /** Ask before the entries go to the trash. */
  onTrash?: (entries: NasFileEntry[]) => void;
};

/** The `file://` link to an entry: a folder's ends in a slash. */
export function linkOf(entry: NasFileEntry): string {
  return fileHref(entry.path, entry.kind === "folder");
}

/** Put the entries' links on the clipboard as plain text, one a line. */
export function copyLinks(entries: readonly NasFileEntry[]): Promise<void> {
  return copyText(entries.map(linkOf).join("\n"));
}

/** Put the entries' absolute paths on the clipboard, one a line. */
export function copyPaths(entries: readonly NasFileEntry[]): Promise<void> {
  return copyText(entries.map((entry) => entry.path).join("\n"));
}

/** Download a file from the box and save it on this computer. */
export async function saveEntry(entry: NasFileEntry): Promise<void> {
  await saveFile(entry.name, await nas.getFileBlob(entry.path));
}

/**
 * Rename an entry in its folder.
 * @returns the new path
 * @throws When the name is empty or holds a slash, or Nas refuses (a 409 when the name is taken).
 */
export async function renameEntry(entry: NasFileEntry, name: string): Promise<string> {
  const next = name.trim();
  if (next === "" || next.includes("/")) {
    throw new Error("A name cannot be empty or contain a slash.");
  }
  return (await nas.moveFile(entry.path, childPath(parentPath(entry.path), next))).path;
}

/** One entry that went from one path to another, so it can be put back. */
export type Moved = { from: string; to: string };

/** Move each entry into `folder` under its own name, stopping at the first refusal; the ones before it have moved, and `moved` hears each. */
export async function moveEntries(entries: readonly NasFileEntry[], folder: string, moved?: (one: Moved) => void): Promise<void> {
  for (const entry of entries) {
    const to = childPath(folder, entry.name);
    await nas.moveFile(entry.path, to);
    moved?.({ from: entry.path, to });
  }
}

/** Puts moved entries back where they were, newest first. */
export async function putBack(moves: readonly Moved[]): Promise<void> {
  for (const { from, to } of [...moves].reverse()) {
    await nas.moveFile(to, from);
  }
}

/**
 * Make a folder named `name` inside `folder`.
 * @returns the new folder's path
 */
export async function createFolder(folder: string, name: string): Promise<string> {
  const next = name.trim();
  if (next === "" || next.includes("/")) {
    throw new Error("A name cannot be empty or contain a slash.");
  }
  return (await nas.makeFolder(childPath(folder, next))).path;
}

/**
 * Upload `files` into `folder`, one after another, stopping at the first failure (the ones before it are there).
 * @returns a line for each file that landed under another name because its own was taken, read from the path Nas answered with
 */
export async function uploadFiles(folder: string, files: readonly File[]): Promise<string[]> {
  const renamed: string[] = [];
  for (const file of files) {
    const landed = await nas.uploadFile(folder, file);
    if (landed.name !== file.name) {
      renamed.push(`${file.name} was taken, so it was saved as ${landed.name}.`);
    }
  }
  return renamed;
}

/** Move each entry to the trash, stopping at the first refusal; the ones before it are gone, and `moved` hears where each went. */
export async function trashEntries(entries: readonly NasFileEntry[], moved?: (one: Moved) => void): Promise<void> {
  for (const entry of entries) {
    const { path } = await nas.trashFile(entry.path);
    moved?.({ from: entry.path, to: path });
  }
}

/** A folder's listings that have loaded, with and without dotfiles. */
function listings(client: QueryClient, folder: string): Array<[QueryKey, NasFileList]> {
  return client.getQueriesData<NasFileList>({ queryKey: listKey(folder) }).filter((held): held is [QueryKey, NasFileList] => held[1] !== undefined);
}

function drop(client: QueryClient, key: QueryKey, path: string): void {
  client.setQueryData<NasFileList>(key, (held) => held && { ...held, entries: held.entries.filter((one) => one.path !== path) });
}

/** Adds `entry` where it sorts, folders first and then by name, leaving the rows already listed in the order they came. */
function insert(client: QueryClient, key: QueryKey, entry: NasFileEntry): void {
  client.setQueryData<NasFileList>(key, (held) => {
    if (held === undefined || held.entries.some((one) => one.path === entry.path)) {
      return held;
    }
    const after = held.entries.findIndex((one) => arrange([one, entry], DEFAULT_SORT, "")[0] === entry);
    const at = after < 0 ? held.entries.length : after;
    return { ...held, entries: [...held.entries.slice(0, at), entry, ...held.entries.slice(at)] };
  });
}

/**
 * Shows a write in the held listings at once: `from` leaves its folder and `to` appears in its own (a dotfile only where dotfiles are listed).
 * @returns what takes back exactly this change and no other, for a write that failed
 */
async function relist(client: QueryClient, from: NasFileEntry | null, to: NasFileEntry | null): Promise<() => void> {
  await Promise.all([from, to].flatMap((entry) => (entry === null ? [] : [client.cancelQueries({ queryKey: listKey(parentPath(entry.path)), predicate: (query) => query.state.data !== undefined })])));
  const left = from === null ? [] : listings(client, parentPath(from.path)).filter(([, list]) => list.entries.some((one) => one.path === from.path));
  left.forEach(([key]) => drop(client, key, from!.path));
  const entered = to === null ? [] : listings(client, parentPath(to.path)).filter(([key, list]) => (!to.name.startsWith(".") || key[4] === true) && !list.entries.some((one) => one.path === to.path));
  entered.forEach(([key]) => insert(client, key, to!));
  return () => {
    entered.forEach(([key]) => drop(client, key, to!.path));
    left.forEach(([key]) => insert(client, key, from!));
  };
}

/** The writes shown in the listings that Nas has not answered for yet. */
const writing = new WeakMap<QueryClient, number>();

/** A write is on its way: until {@link reread} hears of its end, no listing is read again on its account. */
function began(client: QueryClient): void {
  writing.set(client, (writing.get(client) ?? 0) + 1);
}

/** A write has ended: every listing and stat is read again, without waiting for it, once no other write is on its way (a listing read before Nas took that one would take it off the screen). */
function reread(client: QueryClient): void {
  const left = (writing.get(client) ?? 1) - 1;
  writing.set(client, left);
  if (left === 0) {
    void client.invalidateQueries({ queryKey: ["nas", "files"] });
  }
}

/**
 * Refuses names a held listing of `folder` already has, in Nas's words for it, so that nothing is sent.
 * @throws When one of the names is taken.
 */
export function refuseTaken(client: QueryClient, folder: string, names: readonly string[]): void {
  if (listings(client, folder).some(([, list]) => list.entries.some((one) => names.includes(one.name)))) {
    throw new Error("destination exists");
  }
}

/**
 * {@link renameEntry}, with the new name listed at once and the old one back if Nas refuses.
 * @returns the new path
 */
export async function renameAtOnce(client: QueryClient, entry: NasFileEntry, name: string): Promise<string> {
  const next = name.trim();
  began(client);
  const back = await relist(client, entry, { ...entry, name: next, path: childPath(parentPath(entry.path), next) });
  try {
    return await renameEntry(entry, name);
  } catch (failure) {
    back();
    throw failure;
  } finally {
    reread(client);
  }
}

/** Whether Nas has something at `path`. */
async function exists(path: string): Promise<boolean> {
  try {
    await nas.statFile(path);
    return true;
  } catch (failure) {
    if (failure instanceof ApiError && failure.status === 404) {
      return false;
    }
    throw failure;
  }
}

/**
 * Makes an empty file or folder named `name` in `folder`, listed at once and taken out again if Nas refuses. A file is written only where Nas has nothing:
 * a write replaces what is there, and a listing that hides dotfiles does not show that the name is taken.
 */
export async function createAtOnce(client: QueryClient, folder: string, name: string, kind: "file" | "folder"): Promise<void> {
  const path = childPath(folder, name);
  began(client);
  const back = await relist(client, null, { name, path, kind, size: 0, modified: new Date().toISOString(), media_type: "" });
  try {
    if (kind === "folder") {
      await createFolder(folder, name);
    } else if (await exists(path)) {
      throw new Error("destination exists");
    } else {
      await nas.writeFile(path, "");
    }
  } catch (failure) {
    back();
    throw failure;
  } finally {
    reread(client);
  }
}

/** Where each entry that was written went; and, when Nas refused one, which it was, why, and how many after it were left alone. */
export type Written = { moves: Moved[]; refused: { entry: NasFileEntry; failure: unknown; unsent: number } | null };

/** What a toast says of a write that stopped partway: the reason, and what did and did not happen to the others. */
export function refusalWords(written: Written, reason: string, did: string): string {
  const { refused, moves } = written;
  if (refused === null || moves.length + refused.unsent === 0) {
    return reason;
  }
  const rest = refused.unsent === 0 ? "" : ` ${refused.unsent === 1 ? "1 other was" : `${refused.unsent} others were`} left where ${refused.unsent === 1 ? "it was" : "they were"}.`;
  return `${refused.entry.name}: ${reason.replace(/\.$/, "")}.${moves.length === 0 ? "" : ` ${moves.length} ${moves.length === 1 ? "was" : "were"} ${did} before it.`}${rest}`;
}

/**
 * Lists every entry's change at once, then writes them one after another and stops at the first that Nas refuses, as {@link moveEntries} does: the refused one and those not yet sent are
 * put back, and the ones before it have been written.
 */
async function writeEach(client: QueryClient, entries: readonly NasFileEntry[], to: (entry: NasFileEntry) => NasFileEntry | null, write: (entry: NasFileEntry, moved: (one: Moved) => void) => Promise<void>): Promise<Written> {
  began(client);
  const backs = await Promise.all(entries.map((entry) => relist(client, entry, to(entry))));
  const written: Written = { moves: [], refused: null };
  for (const [index, entry] of entries.entries()) {
    try {
      await write(entry, (one) => written.moves.push(one));
    } catch (failure) {
      backs.slice(index).forEach((back) => back());
      written.refused = { entry, failure, unsent: entries.length - index - 1 };
      break;
    }
  }
  reread(client);
  return written;
}

/** {@link moveEntries}, with the entries leaving their folder and appearing in `folder` at once. A refusal stops it there. */
export function moveAtOnce(client: QueryClient, entries: readonly NasFileEntry[], folder: string): Promise<Written> {
  return writeEach(client, entries, (entry) => ({ ...entry, path: childPath(folder, entry.name) }), (entry, moved) => moveEntries([entry], folder, moved));
}

/** {@link trashEntries}, with the entries leaving their folder at once. A refusal stops it there. */
export function trashAtOnce(client: QueryClient, entries: readonly NasFileEntry[]): Promise<Written> {
  return writeEach(client, entries, () => null, (entry, moved) => trashEntries([entry], moved));
}

/**
 * The actions on one or several entries, declared once for the right-click menu, the click menu and the shortcuts:
 * open, copy the link or the path, download to this device, rename, move, a new folder and the trash. Moving, renaming and
 * trashing hand off to the surface (an inline field, a picker, a confirmation), which then calls the matching
 * function above; the ones that need only Nas run here and a failure reaches the person as a toast.
 */
export function fileActions(entries: readonly NasFileEntry[], deps: FileActionDeps): ActionList {
  if (entries.length === 0) {
    return deps.onNewFolder === undefined ? [] : [{ id: "file.new-folder", label: "New folder", icon: "folderPlus", run: () => deps.onNewFolder!() }];
  }
  const one = entries.length === 1 ? entries[0]! : null;
  const many = entries.length > 1 ? "Select a single item" : undefined;
  const saveable = one !== null && one.kind === "file" ? undefined : "Select a single file";
  const list: ActionList = [
    ...(deps.onOpen === undefined ? [] : [{ id: "file.open", label: "Open", icon: "chevron" as const, disabledReason: many, run: () => deps.onOpen!(one!) }]),
    { id: "file.copy-link", label: entries.length > 1 ? "Copy links" : "Copy link", icon: "link" as const, quick: true, shortcut: "mod+c", run: () => copyLinks(entries).then(() => note(entries.length > 1 ? "Links copied" : "Link copied")) },
    { id: "file.copy-path", label: entries.length > 1 ? "Copy paths" : "Copy path", icon: "copy" as const, run: () => copyPaths(entries).then(() => note(entries.length > 1 ? "Paths copied" : "Path copied")) },
    { id: "file.save", label: "Download to this device", icon: "download" as const, quick: true, disabledReason: saveable, run: () => saveEntry(one!) },
    ...(deps.onRename === undefined && deps.onMove === undefined && deps.onNewFolder === undefined ? [] : (["separator"] as const)),
    ...(deps.onRename === undefined ? [] : [{ id: "file.rename", label: "Rename", icon: "pencil" as const, quick: true, disabledReason: many, run: () => deps.onRename!(one!) }]),
    ...(deps.onMove === undefined ? [] : [{ id: "file.move", label: "Move to…", icon: "folder" as const, run: () => deps.onMove!([...entries]) }]),
    ...(deps.onNewFolder === undefined ? [] : [{ id: "file.new-folder", label: "New folder", icon: "folderPlus" as const, run: () => deps.onNewFolder!() }]),
    ...(deps.onTrash === undefined ? [] : (["separator"] as const)),
    ...(deps.onTrash === undefined ? [] : [{ id: "file.trash", label: "Move to trash", icon: "trash" as const, destructive: true, run: () => deps.onTrash!([...entries]) }]),
  ];
  return list;
}
