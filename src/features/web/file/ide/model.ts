import { BOX_HOME, ancestorsOf, baseName, parentPath } from "../../../../shared/lib/content/fileLink";
import type { NasFileEntry } from "../../../../types/nas";
import type { FileTarget } from "../target";

/** The folder the IDE's tree is rooted at for a link: the folder itself, or the folder a file is in (the box home for a file outside it). */
export function rootOf(target: FileTarget): string {
  if (target.folder) {
    return target.path;
  }
  const root = parentPath(target.path);
  return root === BOX_HOME || root.startsWith(`${BOX_HOME}/`) ? root : BOX_HOME;
}

/** The folders from the root down to `path`, each with its path: the address's links. */
export function crumbs(root: string, path: string): Array<{ name: string; path: string }> {
  const out = [{ name: baseName(root), path: root }];
  if (path !== root && path.startsWith(`${root}/`)) {
    let at = root;
    for (const part of path.slice(root.length + 1).split("/")) {
      at = `${at}/${part}`;
      out.push({ name: part, path: at });
    }
  }
  return out;
}

/** A folder's listing as the tree holds it. */
export type Listing = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; entries: readonly NasFileEntry[] };

/** One line of the tree: an entry, or what stands in for the entries of a folder that has none to show yet. */
export type TreeRow =
  | { kind: "entry"; path: string; entry: NasFileEntry; depth: number; open: boolean }
  | { kind: "loading"; path: string; depth: number }
  | { kind: "empty"; path: string; depth: number }
  | { kind: "error"; path: string; depth: number; message: string }
  /** Something new being named at the top of the folder `path`. */
  | { kind: "draft"; path: string; depth: number }
  /** Where an entry of the folder `path` was just removed: its Undo. */
  | { kind: "gone"; path: string; depth: number }
  /** A file from the Mac on its way into the folder, or one that did not get there; `path` is the upload's id. */
  | { kind: "upload"; path: string; depth: number };

/** Where a removed entry stood: its folder, and the entry it came after (null: first). */
export type GonePlace = { folder: string; after: string | null };

/** The rows under `root` in reading order: each expanded folder is followed by its entries, as many levels down as are open. `draft` is a folder something new is being named in: its row leads that folder's entries (in place of Empty). `uploads` are files on their way into a folder, which lead its entries. `gone` is where an entry was just removed: its Undo row stands there, after the entry it followed (and that entry's open rows). */
export function flatten(root: string, expanded: ReadonlySet<string>, listings: ReadonlyMap<string, Listing>, draft: string | null = null, gone: GonePlace | null = null, uploads: ReadonlyArray<{ id: string; folder: string }> = []): TreeRow[] {
  const rows: TreeRow[] = [];
  const walk = (folder: string, depth: number) => {
    const listing = listings.get(folder);
    if (folder === draft) {
      rows.push({ kind: "draft", path: folder, depth });
    }
    const arriving = uploads.filter((one) => one.folder === folder);
    arriving.forEach((one) => rows.push({ kind: "upload", path: one.id, depth }));
    if (gone?.folder === folder && gone.after === null) {
      rows.push({ kind: "gone", path: folder, depth });
    }
    if ((folder === draft || gone?.folder === folder || arriving.length > 0) && listing?.state === "ready" && listing.entries.length === 0) {
      return;
    }
    if (listing === undefined || listing.state === "loading") {
      rows.push({ kind: "loading", path: folder, depth });
    } else if (listing.state === "error") {
      rows.push({ kind: "error", path: folder, depth, message: listing.message });
    } else if (listing.entries.length === 0) {
      rows.push({ kind: "empty", path: folder, depth });
    } else {
      for (const entry of listing.entries) {
        const open = entry.kind === "folder" && expanded.has(entry.path);
        rows.push({ kind: "entry", path: entry.path, entry, depth, open });
        if (open) {
          walk(entry.path, depth + 1);
        }
        if (gone?.folder === folder && gone.after === entry.path) {
          rows.push({ kind: "gone", path: folder, depth });
        }
      }
    }
  };
  walk(root, 0);
  return rows;
}

export { windowOf } from "../../../../shared/components/Tree/model";

/** `base`, or `base 2`, `base 3`… : the first that no name in `taken` already is, compared as the box's file system does (case matters). */
export function freeName(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) {
    return base;
  }
  let n = 2;
  while (taken.has(`${base} ${n}`)) {
    n += 1;
  }
  return `${base} ${n}`;
}

/** The folders from `root` down to `path`'s parent, outermost first: what must be open for `path` to show in the tree. */
export function opensFor(root: string, path: string): string[] {
  return ancestorsOf(path).filter((folder) => folder === root || folder.startsWith(`${root}/`));
}

/** What the search field holds and how it is read. */
export type SearchTerms = { text: string; regex: boolean; matchCase: boolean };

/** The ripgrep pattern for what was typed: the text itself unless it is a regular expression, matched ignoring case unless asked otherwise. Empty text is no search. */
export function patternOf(terms: SearchTerms): string {
  if (terms.text === "") {
    return "";
  }
  const body = terms.regex ? terms.text : terms.text.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
  return terms.matchCase ? body : `(?i)${body}`;
}

/** A line of the results list: a file's name with how many lines matched in it, or one matching line. */
export type ResultRow = { kind: "file"; path: string; count: number } | { kind: "match"; path: string; line: number; text: string; index: number };

/** Groups matches by file, in the order the files first matched, each file's name above its lines. `index` numbers the matching lines for the keyboard. */
export function resultRows(matches: ReadonlyArray<{ path: string; line: number; text: string }>): ResultRow[] {
  const groups = new Map<string, Array<{ line: number; text: string }>>();
  for (const match of matches) {
    const held = groups.get(match.path) ?? [];
    held.push({ line: match.line, text: match.text.trim() });
    groups.set(match.path, held);
  }
  const rows: ResultRow[] = [];
  let index = 0;
  for (const [path, lines] of groups) {
    rows.push({ kind: "file", path, count: lines.length });
    for (const one of lines) {
      rows.push({ kind: "match", path, line: one.line, text: one.text, index });
      index += 1;
    }
  }
  return rows;
}
