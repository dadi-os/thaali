import { BOX_HOME, baseName, parentPath } from "../../../shared/lib/content/fileLink";
import { closeMatch } from "../../../shared/lib/ux/fuzzy";
import { classifyAddress, SEARCH_ENGINES, type SearchEngine } from "../address";
import { targetOf } from "../file/target";
import { tabHost, tabName, visualTabs } from "../tree";
import type { NasWebTab, NasWebTree } from "../../../types/nas";

/** What a row opens, which is also the type mark it carries. */
export type Mark = "web" | "file" | "folder" | "terminal";

/** What Enter does on a row. */
export type Target = { kind: "address"; url: string } | { kind: "tab"; id: string } | { kind: "path"; path: string; folder: boolean } | { kind: "terminal" };

/** One line of the new tab page's list. */
export type Row = {
  key: string;
  mark: Mark;
  /** The name shown, a folder's with its trailing slash. */
  label: string;
  /** Where it lives or what it will do, quieter than the label. */
  detail: string;
  /** Indices of `label` the typed text matched. */
  at: number[];
  target: Target;
  /** The empty page's heading the row sits under; absent while typing. */
  group?: "Pinned" | "Recent";
};

/** The most pinned and recent tabs the empty page offers, and the most results of each kind a search shows. */
const PINNED_MAX = 6;
const RECENT_MAX = 5;
const TABS_MAX = 3;
const FILES_MAX = 8;

/** What each kind of tab is, for its mark; null for the kinds the page cannot open (a helper's session, a kind this app does not know). */
export function markOf(tab: NasWebTab): Mark | null {
  if (tab.kind === "web") {
    return "web";
  }
  if (tab.kind === "terminal") {
    return "terminal";
  }
  if (tab.kind !== "file") {
    return null;
  }
  try {
    return targetOf(tab).folder ? "folder" : "file";
  } catch {
    return null;
  }
}

function tabRow(tab: NasWebTab, mark: Mark, group?: Row["group"]): Row {
  const label = tabName(tab);
  const detail = mark === "web" ? (tab.pinned && tab.pinned_url ? tabHost({ ...tab, url: tab.pinned_url }) : tabHost(tab)) : mark === "terminal" ? (tab.terminal?.cwd ?? "").replace(BOX_HOME, "~") : targetOf(tab).path.slice(BOX_HOME.length + 1);
  return { key: `tab:${tab.id}`, mark, label, detail, at: [], target: { kind: "tab", id: tab.id }, ...(group === undefined ? {} : { group }) };
}

/** The tabs of `tab`'s workspace the page can switch to: not the blank tab itself, not another blank page, and only kinds it can open. */
function usableTabs(tree: NasWebTree, tab: NasWebTab): Array<{ tab: NasWebTab; mark: Mark }> {
  return visualTabs(tree, tab.workspace_id).flatMap((other) => {
    const mark = markOf(other);
    return other.id === tab.id || mark === null || (mark === "web" && (other.url === "" || other.url === "about:blank")) ? [] : [{ tab: other, mark }];
  });
}

const NEW_TERMINAL: Row = { key: "terminal:new", mark: "terminal", label: "New terminal", detail: "In the box home", at: [], target: { kind: "terminal" } };

/** The page before anything is typed: the workspace's pinned tabs, the tabs used last (newest first), and a new terminal. */
export function restingRows(tree: NasWebTree, tab: NasWebTab): Row[] {
  const usable = usableTabs(tree, tab);
  const pinned = usable.filter((entry) => entry.tab.pinned).slice(0, PINNED_MAX);
  const recent = usable
    .filter((entry) => !entry.tab.pinned)
    .sort((a, b) => b.tab.last_used_at.localeCompare(a.tab.last_used_at))
    .slice(0, RECENT_MAX);
  return [...pinned.map((entry) => tabRow(entry.tab, entry.mark, "Pinned")), ...recent.map((entry) => tabRow(entry.tab, entry.mark, "Recent")), NEW_TERMINAL];
}

/** How typed text reaches the box's files: `~/x` and `/x` name a place there, so they search it by path and are never a web address. */
export function boxQuery(typed: string): string | null {
  const text = typed.trim();
  if (text.startsWith("~/")) {
    return text.slice(2);
  }
  if (text.startsWith(`${BOX_HOME}/`)) {
    return text.slice(BOX_HOME.length + 1);
  }
  return text.startsWith("/") ? text.slice(1) : null;
}

/** The characters of `label` that `query` matched, as indices of `label`. */
function marked(query: string, relative: string, label: string): number[] {
  const found = closeMatch(query, relative);
  const offset = relative.length - label.length;
  return found === null ? [] : found.at.filter((index) => index >= offset).map((index) => index - offset);
}

/**
 * The list for typed text, best first: tabs of the workspace and files and folders of the box that the text matches as a subsequence of their name or path (a tab's title or host, a file's path
 * from the home), then a new terminal when the text fits "new terminal", then what the field would do as an address bar (go to the address, or search the web). A web address, or text that matches nothing
 * here, puts the address row first, since that is what was meant; text that names a box place has no address row.
 */
export function searchRows(query: string, tree: NasWebTree, tab: NasWebTab, entries: ReadonlyArray<{ path: string; is_dir: boolean }>, engine: SearchEngine): Row[] {
  const typed = query.trim();
  const inBox = boxQuery(typed);
  const needle = inBox ?? typed;
  const scored: Array<{ row: Row; score: number }> = [];
  if (inBox === null) {
    const tabs: typeof scored = [];
    for (const { tab: other, mark } of usableTabs(tree, tab)) {
      const row = tabRow(other, mark);
      const named = closeMatch(needle, row.label);
      const found = named ?? closeMatch(needle, tabHost(other));
      if (found !== null) {
        tabs.push({ row: { ...row, at: named === null ? [] : named.at }, score: found.score + 3 });
      }
    }
    scored.push(...tabs.sort((a, b) => b.score - a.score).slice(0, TABS_MAX));
  }
  const shown = new Set(usableTabs(tree, tab).flatMap(({ tab: other, mark }) => (mark === "file" || mark === "folder" ? [targetOf(other).path] : [])));
  const files: typeof scored = [];
  for (const entry of entries.filter((candidate) => !shown.has(candidate.path))) {
    const relative = entry.path.slice(BOX_HOME.length + 1);
    const found = closeMatch(needle, relative);
    if (found !== null) {
      const label = `${baseName(entry.path)}${entry.is_dir ? "/" : ""}`;
      const parent = parentPath(entry.path);
      files.push({
        row: { key: `path:${entry.path}`, mark: entry.is_dir ? "folder" : "file", label, detail: parent === BOX_HOME ? "" : parent.slice(BOX_HOME.length + 1), at: marked(needle, relative, relative.slice(relative.length - baseName(entry.path).length)), target: { kind: "path", path: entry.path, folder: entry.is_dir } },
        score: found.score,
      });
    }
  }
  scored.push(...files.sort((a, b) => b.score - a.score).slice(0, FILES_MAX));
  const results = scored.sort((a, b) => b.score - a.score).map((entry) => entry.row);
  const destination = inBox === null ? classifyAddress(typed, engine) : null;
  const go: Row[] =
    destination === null
      ? []
      : [{ key: "address", mark: "web", label: typed, detail: destination.kind === "url" ? destination.url.replace(/^https?:\/\//, "") : `Search ${SEARCH_ENGINES[engine].name}`, at: [], target: { kind: "address", url: destination.url } }];
  const toTerminal = closeMatch(typed, NEW_TERMINAL.label);
  const terminal = toTerminal === null ? [] : [{ ...NEW_TERMINAL, at: toTerminal.at }];
  const addressFirst = destination !== null && (destination.kind === "url" || (results.length === 0 && terminal.length === 0));
  return addressFirst ? [...go, ...results, ...terminal] : [...results, ...terminal, ...go];
}
