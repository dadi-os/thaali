import { addressRank, agentGroup, fileGroup, homePath, layOut, tabGroup, type Group, type LinkCandidate, type LinkMark, type LinkSources } from "../../../shared/components/LinkMenu/candidates";
import { BOX_HOME, baseName, parentPath } from "../../../shared/lib/content/fileLink";
import { matchName } from "../../../shared/lib/ux/fuzzy";
import { classifyAddress, SEARCH_ENGINES, type SearchEngine } from "../address";
import { targetOf } from "../file/target";
import { infoOf, kindOf, KINDS, type KindInfo } from "../kinds";
import { visualTabs } from "../tree";
import type { NasFindRequest, NasWebTab, NasWebTree } from "../../../types/nas";

/** What Enter does on a row. `complete` puts text in the field (a command that still needs its words); `create` makes the file or folder, then opens it; a `terminal` with no `cwd` starts in the home. */
export type Action =
  | { kind: "address"; url: string }
  | { kind: "tab"; id: string }
  | { kind: "path"; path: string; folder: boolean }
  | { kind: "agent"; id: string }
  | { kind: "terminal"; cwd?: string }
  | { kind: "create"; path: string; folder: boolean }
  | { kind: "complete"; text: string };

/** One line of the new tab page's list. */
export type Row = Pick<LinkCandidate, "key" | "mark" | "label" | "detail" | "detailIsPath" | "at"> & {
  /** What Enter will do, in words: shown under the list for the row the keyboard is on. */
  enter: string;
  action: Action;
};

/**
 * Whether a row is drawn from what the box found: a file or folder, a shell in a folder it found, or something to make, which is offered only where the box has nothing.
 * While the box has not answered for the text typed, such a first row may not be the answer to it. Every other row comes from what this device holds and is the answer already.
 */
export function drawnFromBox(row: Row): boolean {
  const { action } = row;
  return action.kind === "path" || action.kind === "create" || (action.kind === "terminal" && action.cwd !== undefined);
}

/** A row in its place in the list, under the heading of its group. */
export type ListedRow = Row & { group: string };

/** What the page searches: the workspace's tabs, the agents, and what the box found for {@link askFor}; `looking` while the box may still find more. */
export type NewTabSources = { tree: NasWebTree; tab: NasWebTab; agents: LinkSources["agents"]; entries: LinkSources["entries"]; looking: boolean; engine: SearchEngine };

/** What the typed text asks for. `also` are the other kinds a command typed so far could mean. */
export type Reading =
  | { mode: "rest" }
  | { mode: "all" | "agents" | "search"; text: string }
  | { mode: "kinds"; kinds: readonly KindInfo[] }
  | { mode: "kind"; info: KindInfo; text: string; also: readonly KindInfo[] };

/** How many rows the page shares among the groups before the rest follow: what an ordinary window shows at once. */
const PAGE_ROOM = 12;
/** Groups that never lead while something matches: what could be made, then the web search. */
const AFTER_MATCHES = 90;

/** The kinds a command's first letters name: the kind called exactly that, else those whose command begins so, else those with such an alias. */
function kindsNamed(verb: string): readonly KindInfo[] {
  const exact = KINDS.filter((info) => info.verb === verb || info.aliases.includes(verb));
  const begun = KINDS.filter((info) => info.verb.startsWith(verb));
  return exact.length > 0 ? exact : begun.length > 0 ? begun : KINDS.filter((info) => info.aliases.some((alias) => alias.startsWith(verb)));
}

/**
 * Reads the field's text. Plain text searches everything together; `:` lists the kinds and `:kind words` (`:web`, `:file`, `:folder`, `:term`, any start of one, or an old name such as `:e` and `:mkdir`) searches that kind alone;
 * `@` finds an agent and `?` searches the web.
 */
export function readQuery(query: string): Reading {
  const typed = query.trimStart();
  if (typed.trim() === "") {
    return { mode: "rest" };
  }
  const command = /^:(\S*)(\s*)(.*)$/.exec(typed);
  if (command !== null) {
    const [, verb = "", , text = ""] = command;
    const [info, ...also] = kindsNamed(verb.toLowerCase());
    return verb === "" || info === undefined ? { mode: "kinds", kinds: verb === "" ? KINDS : [] } : { mode: "kind", info, text: text.trim(), also: typed.includes(" ") ? [] : also };
  }
  const mark = typed[0];
  return mark === "@" || mark === "?" ? { mode: mark === "@" ? "agents" : "search", text: typed.slice(1).trim() } : { mode: "all", text: typed.trim() };
}

/** What to ask the box's search for `reading`, or null when no file or folder belongs in its list. */
export function askFor(reading: Reading): NasFindRequest | null {
  if (reading.mode === "all") {
    return addressRank(reading.text) < 0 ? null : { query: reading.text === "~" ? "" : reading.text };
  }
  if (reading.mode !== "kind" || reading.info.kind === "web" || (reading.info.kind === "terminal" && reading.text === "")) {
    return null;
  }
  return { query: reading.text === "~" ? "" : reading.text, kind: reading.info.kind === "file" ? "file" : "folder" };
}

/** The place a typed path names in the box: `~/x` and `/x` are under the home, an absolute path under it is itself; null when the text is not a path. */
export function boxPath(typed: string): string | null {
  const text = typed.trim();
  if (text === "~") {
    return BOX_HOME;
  }
  if (text.startsWith("~/")) {
    return `${BOX_HOME}/${text.slice(2)}`;
  }
  if (text.startsWith(`${BOX_HOME}/`)) {
    return text;
  }
  return text.startsWith("/") ? `${BOX_HOME}${text}` : null;
}

/** The row for making one of a kind with nothing named: a shell or a blank page at once, a file or folder once it has a path. */
function makeRow({ kind, icon, make, verb }: KindInfo, at: number[] = []): Row {
  const row = { key: `make:${kind}`, mark: { kind: "command", icon } as LinkMark, label: make, detail: `:${verb}`, at };
  switch (kind) {
    case "web":
      return { ...row, enter: "Open a blank page", action: { kind: "address", url: "about:blank" } };
    case "terminal":
      return { ...row, enter: "Open a terminal in your home", action: { kind: "terminal" } };
    default:
      return { ...row, enter: `Type a path for the ${kind}`, action: { kind: "complete", text: `:${verb} ~/` } };
  }
}

const kindRow = ({ kind, icon, name, plural, verb, takes }: KindInfo): Row => ({ key: `kind:${kind}`, mark: { kind: "command", icon }, label: `:${verb}`, detail: `${plural}, by ${takes}`, at: [], enter: `Find or make a ${name.toLowerCase()}`, action: { kind: "complete", text: `:${verb} ` } });

/** A group of the `@` menu's candidates as rows of the page, `enter` in words. */
function rowsOf(group: Group<LinkCandidate>): Group<Row> {
  return {
    ...group,
    items: group.items.flatMap(({ open, markdown: _link, ...row }): Row[] => {
      switch (open.kind) {
        case "agent":
          return [{ ...row, enter: `Open ${row.label}’s thread`, action: open }];
        case "tab":
          return [{ ...row, enter: `Switch to ${row.label}`, action: open }];
        case "path":
          return [{ ...row, enter: `Open ${homePath(open.path)}`, action: open }];
        default:
          return [];
      }
    }),
  };
}

/** What the address bar would do with `text`: go to the address, which leads (see `addressRank`), or search the web, which comes last. */
function webGroup(text: string, engine: SearchEngine, search = false): Group<Row> {
  const { name, url: base } = SEARCH_ENGINES[engine];
  const destination = search && text !== "" ? { kind: "search" as const, url: `${base}${encodeURIComponent(text)}` } : classifyAddress(text, engine);
  if (destination === null) {
    return { name: "Web", items: [], rank: 0 };
  }
  const address = destination.url.replace(/^https?:\/\//, "");
  const goes = destination.kind === "url";
  return { name: "Web", rank: goes ? addressRank(text) : AFTER_MATCHES + 1, items: [{ key: "address", mark: { kind: "web" }, label: text, detail: goes ? address : `Search ${name}`, at: [], enter: goes ? `Go to ${address}` : `Search ${name} for “${text}”`, action: { kind: "address", url: destination.url } }] };
}

/** What could be made at the path `text` names (words alone name one in the home): a folder for a path that ends in a slash, a file for a name with an extension, both when it could be either. Nothing where the box already has it, or while it has not answered. */
function createGroup(text: string, { entries, looking }: NewTabSources, only?: "file" | "folder"): Group<Row> {
  const typed = boxPath(text) ?? `${BOX_HOME}/${text}`;
  const path = typed.replace(/\/+$/, "");
  const name = baseName(path);
  const none = text === "" || path === BOX_HOME || (looking && entries.length === 0) || entries.some((entry) => entry.path === path);
  const kinds = only !== undefined ? [only] : typed.endsWith("/") ? (["folder"] as const) : name.includes(".") ? (["file"] as const) : (["folder", "file"] as const);
  const items = kinds
    .filter((kind) => !none && !(kind === "file" && typed.endsWith("/")))
    .map((kind): Row => ({ key: `create:${kind}`, mark: { kind: "command", icon: infoOf(kind).icon }, label: kind === "folder" ? `${name}/` : name, detail: homePath(parentPath(path)), detailIsPath: true, at: [], enter: `Create ${homePath(path)}${kind === "folder" ? "/" : ""} and open it`, action: { kind: "create", path, folder: kind === "folder" } }));
  return { name: "Create", items, rank: AFTER_MATCHES };
}

/** The paths the tabs of `group` show, so an open file is listed once, as its tab. */
function openPaths(group: Group<LinkCandidate>): Set<string> {
  return new Set(group.items.flatMap(({ mark }) => (mark.kind === "tab" && mark.tab.kind === "file" ? [targetOf(mark.tab).path] : [])));
}

const listed = (name: string, items: Row[], rank: number): Group<Row> => ({ name, items, rank });

function kindGroups({ info, text, also }: Extract<Reading, { mode: "kind" }>, tabs: readonly NasWebTab[], sources: NewTabSources): Group<Row>[] {
  const { kind, plural } = info;
  const alone = text === "";
  const open = tabGroup(text, tabs.filter((tab) => kindOf(tab) === kind), "Open");
  const others = listed("Also", also.map(kindRow), AFTER_MATCHES + 2);
  const make = listed("New", alone ? [makeRow(info)] : [], kind === "terminal" ? -1 : AFTER_MATCHES);
  if (kind === "web") {
    return [rowsOf(open), webGroup(text, sources.engine), make, others];
  }
  if (kind === "terminal") {
    const folders = rowsOf(fileGroup(text, sources.entries, new Set(), "Folders"));
    const shells = folders.items.map((row): Row => (row.action.kind === "path" ? { ...row, key: `shell:${row.action.path}`, mark: { kind: "command", icon: info.icon }, enter: `Open a terminal in ${homePath(row.action.path)}`, action: { kind: "terminal", cwd: row.action.path } } : row));
    return [{ ...folders, items: alone ? [] : shells }, rowsOf(open), make, others];
  }
  const files = fileGroup(text, sources.entries, openPaths(open), alone ? "Recent" : plural);
  return alone ? [rowsOf(open), rowsOf(files), make, others] : [rowsOf(files), rowsOf(open), createGroup(text, sources, kind)];
}

/**
 * The page's list for `reading`, whose first row is what Enter does. Matches come in groups, the group with the best one first, each showing its best rows before any shows the rest (see `layOut`): his files and folders, the
 * workspace's tabs and the agents, all of them reachable. What could be made follows what was found, and the web search is last, except that a web address leads. A list with nothing else in it starts with those.
 */
export function newTabRows(reading: Reading, sources: NewTabSources): ListedRow[] {
  const { tree, tab, agents, entries, engine } = sources;
  const tabs = visualTabs(tree, tab.workspace_id);
  switch (reading.mode) {
    case "rest":
      return layOut([rowsOf(tabGroup("", tabs.filter((other) => other.pinned), "Pinned")), rowsOf(tabGroup("", tabs.filter((other) => !other.pinned), "Recent")), listed("New", KINDS.map((info) => makeRow(info)), 0)], PAGE_ROOM);
    case "kinds":
      return layOut([listed("Kinds", reading.kinds.map(kindRow), 0)], PAGE_ROOM);
    case "agents":
      return layOut([rowsOf(agentGroup(reading.text, agents))], PAGE_ROOM);
    case "search":
      return layOut([webGroup(reading.text, engine, true)], PAGE_ROOM);
    case "kind":
      return layOut(kindGroups(reading, tabs, sources), PAGE_ROOM);
    case "all": {
      const { text } = reading;
      const path = boxPath(text) !== null;
      const open = tabGroup(text, path ? tabs.filter((other) => kindOf(other) !== "web") : tabs);
      const files = rowsOf(fileGroup(text, entries, openPaths(open)));
      if (path) {
        return layOut([files, rowsOf(open), createGroup(text, sources)], PAGE_ROOM);
      }
      const named = text.length < 2 ? [] : KINDS.filter((info) => info.verb.startsWith(text.toLowerCase()) || info.aliases.includes(text.toLowerCase()) || info.make.toLowerCase().startsWith(text.toLowerCase()));
      return layOut([files, rowsOf(open), rowsOf(agentGroup(text, agents)), listed("New", named.map((info) => makeRow(info, matchName(text, info.make)?.at)), AFTER_MATCHES), webGroup(text, engine)], PAGE_ROOM);
    }
  }
}

