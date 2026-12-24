import { BOX_HOME, ancestorsOf, parentPath } from "../../../../shared/lib/content/fileLink";
import type { NasFileEntry } from "../../../../types/nas";
import type { FileTarget } from "../target";

/** The folder the IDE's tree is rooted at for a link: the folder itself, or the folder a file is in. Never above the box home. */
export function rootOf(target: FileTarget): string {
  const root = target.folder ? target.path : parentPath(target.path);
  return root.startsWith(BOX_HOME) ? root : BOX_HOME;
}

/** A folder's listing as the tree holds it. */
export type Listing = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; entries: readonly NasFileEntry[] };

/** One line of the tree: an entry, or what stands in for the entries of a folder that has none to show yet. */
export type TreeRow =
  | { kind: "entry"; path: string; entry: NasFileEntry; depth: number; open: boolean }
  | { kind: "loading"; path: string; depth: number }
  | { kind: "empty"; path: string; depth: number }
  | { kind: "error"; path: string; depth: number; message: string };

/** The rows under `root` in reading order: each expanded folder is followed by its entries, as many levels down as are open. */
export function flatten(root: string, expanded: ReadonlySet<string>, listings: ReadonlyMap<string, Listing>): TreeRow[] {
  const rows: TreeRow[] = [];
  const walk = (folder: string, depth: number) => {
    const listing = listings.get(folder);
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
      }
    }
  };
  walk(root, 0);
  return rows;
}

/** What a key does in the tree: where the keyboard's place goes and, for the arrows, whether a folder opens or closes. */
export type TreeMove = { index: number; toggle?: { path: string; open: boolean }; open?: string };

/** The tree's keyboard (the ARIA tree pattern): arrows move, Right opens a folder or steps into it, Left closes it or steps out, Enter opens the row. Rows that are not entries are skipped. */
export function treeKey(rows: readonly TreeRow[], at: number, key: string): TreeMove | null {
  const entries = rows.flatMap((row, index) => (row.kind === "entry" ? [index] : []));
  if (entries.length === 0) {
    return null;
  }
  const here = rows[at];
  const slot = entries.indexOf(at);
  const row = here?.kind === "entry" ? here : null;
  switch (key) {
    case "ArrowDown":
      return { index: entries[Math.min(entries.length - 1, slot + 1)]! };
    case "ArrowUp":
      return { index: entries[Math.max(0, slot - 1)]! };
    case "Home":
      return { index: entries[0]! };
    case "End":
      return { index: entries[entries.length - 1]! };
    case "ArrowRight":
      if (row === null || row.entry.kind !== "folder") {
        return null;
      }
      return row.open ? (entries[slot + 1] !== undefined && rows[entries[slot + 1]!]!.depth > row.depth ? { index: entries[slot + 1]! } : null) : { index: at, toggle: { path: row.path, open: true } };
    case "ArrowLeft": {
      if (row === null) {
        return null;
      }
      if (row.open) {
        return { index: at, toggle: { path: row.path, open: false } };
      }
      const above = entries.slice(0, slot).reverse().find((index) => rows[index]!.depth < row.depth);
      return above === undefined ? null : { index: above };
    }
    case "Enter":
      return row === null ? null : { index: at, open: row.path };
    default:
      return null;
  }
}

/** The rows of a long list that are on screen, with a few either side so a fast scroll never shows a gap. */
export function windowOf(scrollTop: number, viewport: number, rowHeight: number, count: number, overscan = 8): { from: number; to: number } {
  return { from: Math.max(0, Math.floor(scrollTop / rowHeight) - overscan), to: Math.min(count, Math.ceil((scrollTop + viewport) / rowHeight) + overscan) };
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
