import { agentGroup, tabGroup, type Group, type LinkCandidate, type LinkMark, type LinkSources } from "../../../shared/components/LinkMenu/candidates";
import type { Carried } from "../../../shared/interaction/drag";
import { carriedFile } from "../file/fileDrag";
import { BOX_HOME, baseName, parentPath, tilde } from "../../../shared/lib/content/fileLink";
import { matchName } from "../../../shared/lib/ux/fuzzy";
import type { NasFindEntry, NasFindRequest, NasWebTab } from "../../../types/nas";
import { classifyAddress, SEARCH_ENGINES, type SearchEngine } from "../address";
import { childPlaces, matchPlaces, type PlaceHit } from "../data/folders";
import { targetOf } from "../file/target";
import { BAR_KINDS, barKind, boxPath, isPath, kindsBegun, planFor, unquote, type BarKind, type BarMode, type Here } from "./grammar";

/** What Enter does on a row. `mode` sets the bar's kind and keeps it open; `create` makes the file or folder, then opens it; a `shell` with no `cwd` starts in the home. */
export type BarAction =
  | { kind: "web"; url: string }
  | { kind: "file"; path: string; folder: boolean }
  | { kind: "shell"; cwd?: string }
  | { kind: "create"; path: string; folder: boolean }
  | { kind: "tab"; id: string }
  | { kind: "agent"; id: string }
  | { kind: "mode"; mode: BarKind }
  /** `:split`: opens a new pane beside the one the bar is on, and the bar stays open for what goes in it. */
  | { kind: "split" };

/** One line of the bar's list. Everything in it is plain data, so the same row is drawn here and in the view above a running page. */
export type BarRow = {
  key: string;
  /** The heading the row sits under. */
  group: string;
  mark: LinkMark;
  label: string;
  /** Indices of `label` the typed text matched. */
  at: number[];
  /** The label is a command, set in the mono face. */
  labelMono?: boolean;
  detail: string;
  /** The detail is a path: mono, and cut from its front when there is no room. */
  detailPath?: boolean;
  /** A quiet word at the row's end. */
  trail?: string;
  /** What Tab puts in the field: the row's own text, so the next key narrows from it. */
  complete?: string;
  /** What the row is when dragged: a file, a folder or a tab is a link on a composer or an agent, and a file or folder also opens as a tab in the sidebar and moves into a folder. */
  carry?: Carried;
  /** What Enter will do, in words: the foot of the list says it for the row the cursor is on. */
  enter: string;
  action: BarAction;
};

/** What the list is made from. Everything but `box` is held on this device and answers at once. */
export type BarSources = {
  here: Here;
  /** The command the shell the bar is on is running, for the words of a row that will not type into it. */
  running?: string;
  /** The tabs at hand: the workspace's, in the order the sidebar shows them, and what he has pinned in his others. */
  tabs: readonly NasWebTab[];
  /** The rest of the tabs in his other workspaces, which only typed words find. */
  away?: readonly NasWebTab[];
  /** The workspace on show, and every workspace's name by id: a tab of another one says which. */
  workspace?: string;
  spaces?: ReadonlyMap<string, string>;
  agents: LinkSources["agents"];
  engine: SearchEngine;
  /** This device's copy of the box's folders, absolute, newest first. */
  folders: readonly string[];
  /** The files the box has answered with before, newest first. */
  files: readonly string[];
  /** The box's own answer to the text, best first; empty until it lands. */
  box: readonly NasFindEntry[];
  /** `box` answers the text typed now. */
  boxSettled: boolean;
  /** What the search engine suggests for the text. */
  suggestions: readonly string[];
  /** An empty bar was asked to show what is at hand (ArrowDown). */
  peek?: boolean;
  /** How many places this device offers for the text; the list asks for more as its end is reached. {@link ROOM} when not given. */
  room?: number;
};

/** How many rows of each sort the mixed list shows. */
const MIXED = { tabs: 3, places: 5, agents: 3 };
/** How many places this device offers for one text at first, and how many more each time the list's end is reached. */
export const ROOM = 40;

/** What to ask the box's search for the bar's text, or null when no file or folder belongs in its list. */
export function askFor(mode: BarMode, raw: string): NasFindRequest | null {
  const text = raw.trim();
  // An empty file bar asks for the newest files; any other empty bar asks nothing.
  if ((text === "" && mode !== "file") || mode === "web" || (mode === null && /^[:@?]/.test(text))) {
    return null;
  }
  if (mode === null && !isPath(text) && classifyAddress(text)?.kind === "url" && /^[a-z][a-z0-9+.-]*:\S/i.test(text)) {
    return null;
  }
  if (text === "") {
    return { query: "", kind: "file" };
  }
  const query = unquote(text);
  return { query: query === "~" ? "" : query, ...(mode === "shell" ? { kind: "folder" as const } : {}) };
}

/** The files and folders `text` names: what this device holds first, then what only the box found, best first. */
function findPlaces(text: string, want: { folders: boolean; files: boolean }, sources: BarSources): PlaceHit[] {
  const typed = unquote(text);
  const local: PlaceHit[] = [];
  const fromBox: PlaceHit[] = [];
  const room = sources.room ?? ROOM;
  const full = boxPath(typed);
  if (isPath(typed) && full !== null) {
    const dir = typed.endsWith("/") ? full.replace(/\/+$/, "") : parentPath(full);
    const segment = typed.endsWith("/") || typed === "~" ? "" : baseName(full);
    const under = typed === "~" ? BOX_HOME : dir;
    // A path that names a folder whole is that folder first, then what it holds.
    if ((typed.endsWith("/") || typed === "~") && (under === BOX_HOME || sources.folders.includes(under))) {
      local.push({ path: under, folder: true, rank: 0, at: [] });
    }
    local.push(...childPlaces(sources.folders, true, under, segment, room), ...childPlaces(sources.files, false, under, segment, room));
    fromBox.push(...childPlaces(sources.box.filter((entry) => entry.is_dir).map((entry) => entry.path), true, under, segment, room), ...childPlaces(sources.box.filter((entry) => !entry.is_dir).map((entry) => entry.path), false, under, segment, room));
  } else {
    local.push(...matchPlaces(sources.folders, true, typed, room), ...matchPlaces(sources.files, false, typed, room));
    for (const entry of sources.box) {
      const match = matchName(typed, baseName(entry.path), tilde(parentPath(entry.path)));
      fromBox.push({ path: entry.path, folder: entry.is_dir, rank: match?.rank ?? 5, at: match?.at ?? [] });
    }
  }
  const seen = new Set<string>();
  return [...local, ...fromBox]
    .filter((hit) => (hit.folder ? want.folders : want.files) && !seen.has(hit.path) && (seen.add(hit.path), true))
    .sort((a, b) => a.rank - b.rank);
}

/** The words for opening `place` as a shell or as a file, given what the bar is on. */
function enterWords(as: "shell" | "file", place: string, sources: BarSources): string {
  const how = planFor(as, sources.here);
  if (as === "shell") {
    return how === "cd" ? `cd to ${place} in this shell`
      : how === "beside-busy" ? `New terminal in ${place}; ${sources.running === undefined || sources.running === "" ? "this one" : sources.running} keeps running here`
      : how === "beside" ? `New terminal in ${place}, beside this tab`
      : `Open a terminal in ${place}`;
  }
  return how === "beside" ? `Open ${place} beside this tab` : `Open ${place}`;
}

function placeRow(hit: PlaceHit, as: "shell" | "file", sources: BarSources): BarRow & { rank: number } {
  const place = tilde(hit.path);
  const shell = as === "shell";
  return {
    key: `${shell ? "sh" : "p"}:${hit.path}`,
    group: shell || hit.folder ? "Folders" : "Files",
    mark: shell ? { kind: "command", icon: "terminal" } : { kind: "path", path: hit.path, folder: hit.folder },
    label: `${baseName(hit.path)}${hit.folder && !shell ? "/" : ""}`,
    at: hit.at,
    detail: tilde(parentPath(hit.path)),
    detailPath: true,
    carry: carriedFile(hit.path, hit.folder),
    complete: `${place}${hit.folder ? "/" : ""}`,
    enter: enterWords(as, place, sources),
    action: shell ? { kind: "shell", cwd: hit.path } : { kind: "file", path: hit.path, folder: hit.folder },
    rank: hit.rank,
  };
}

/**
 * A place as a row of the bar that reads anything: a file or folder to open. In a terminal's own bar a folder is where that shell goes instead (`cd`, or a terminal beside one that is running
 * something), and its row says so; the row is otherwise the same one, and `:file` before the folder is what opens it in the terminal's place.
 */
function anyPlaceRow(hit: PlaceHit, sources: BarSources): BarRow & { rank: number } {
  const row = placeRow(hit, "file", sources);
  return hit.folder && sources.here.kind === "shell" ? { ...row, enter: enterWords("shell", tilde(hit.path), sources), action: { kind: "shell", cwd: hit.path } } : row;
}

/** The open tabs `text` names as rows that switch to them; `only` keeps one kind. Typed words reach the tabs of his other workspaces too, and such a row ends in its workspace's name. */
function tabRows(text: string, sources: BarSources, only?: BarKind): Group<BarRow> {
  const kindOfTab = (tab: NasWebTab): BarKind | null => (tab.kind === "web" ? "web" : tab.kind === "terminal" ? "shell" : tab.kind === "file" ? "file" : null);
  const reach = text === "" ? sources.tabs : [...sources.tabs, ...(sources.away ?? [])];
  const group = tabGroup(text, reach.filter((tab) => tab.id !== sources.here.id && (only === undefined || kindOfTab(tab) === only)), "Open tabs");
  const row = (candidate: LinkCandidate): BarRow => {
    const tab = candidate.mark.kind === "tab" ? candidate.mark.tab : undefined;
    const elsewhere = tab === undefined || tab.workspace_id === sources.workspace ? undefined : sources.spaces?.get(tab.workspace_id);
    return {
      key: candidate.key,
      group: "Open tabs",
      mark: candidate.mark,
      label: candidate.label,
      at: candidate.at,
      detail: candidate.detail,
      detailPath: candidate.detailIsPath,
      trail: elsewhere ?? "Switch",
      carry: { kind: "link", id: candidate.markdown, label: candidate.label, link: { label: candidate.label, markdown: candidate.markdown } },
      enter: `Switch to ${candidate.label}${elsewhere === undefined ? "" : ` in ${elsewhere}`}`,
      action: { kind: "tab", id: tab?.id ?? "" },
    };
  };
  return { ...group, items: group.items.map(row) };
}

/** What the web does with `text`: go to it when it reads as an address, else search for it. `search` makes it a search whatever it reads as. */
function webRow(text: string, sources: BarSources, search = false): (BarRow & { goes: boolean }) | null {
  const { name, url: base } = SEARCH_ENGINES[sources.engine];
  const destination = search ? { kind: "search" as const, url: `${base}${encodeURIComponent(text)}` } : classifyAddress(text, sources.engine);
  if (destination === null || text === "") {
    return null;
  }
  const goes = destination.kind === "url";
  const tail = planFor("web", sources.here) === "beside" ? ", beside this tab" : "";
  return {
    key: `web:${text}`,
    group: "Web",
    mark: { kind: "command", icon: goes ? "globe" : "search" },
    label: text,
    at: [],
    detail: goes ? "Go to this address" : `Search ${name}`,
    enter: `${goes ? `Go to ${destination.url.replace(/^https?:\/\//, "")}` : `Search ${name} for “${text}”`}${tail}`,
    action: { kind: "web", url: destination.url },
    goes,
  };
}

function agentRows(text: string, sources: BarSources): Group<BarRow> {
  const group = agentGroup(text, sources.agents);
  return { ...group, items: group.items.map((candidate): BarRow => ({ key: candidate.key, group: "Agents", mark: candidate.mark, label: candidate.label, at: candidate.at, detail: candidate.detail, complete: `@${candidate.label} `, enter: `Open ${candidate.label}’s thread`, action: { kind: "agent", id: candidate.open.kind === "agent" ? candidate.open.id : "" } })) };
}

const kindRows = (verb: string): BarRow[] =>
  (verb === "" ? BAR_KINDS.map((info) => info.kind) : kindsBegun(verb)).map((kind): BarRow => {
    const info = barKind(kind);
    return { key: `kind:${kind}`, group: "Kinds", mark: { kind: "command", icon: info.icon }, label: `:${info.verb}`, labelMono: true, at: info.verb.startsWith(verb.toLowerCase()) ? Array.from({ length: verb.length + 1 }, (_, index) => index) : [], detail: info.says, complete: `:${info.verb} `, enter: `${info.name}: ${info.says}`, action: { kind: "mode", mode: kind } };
  });

/**
 * What could be made at the path `text` names (in a file bar, a name alone that nothing matches names one in the home): a folder for a path that ends in a slash, a file for a name with an extension, both when it could be either.
 * Nothing where it exists already, or while the box has not answered: only the box knows what is there.
 */
function createRows(text: string, sources: BarSources, found: readonly PlaceHit[], bare = false): BarRow[] {
  const typed = unquote(text);
  const full = boxPath(typed) ?? `${BOX_HOME}/${typed}`;
  const path = full.replace(/\/+$/, "");
  const name = baseName(path);
  // Plain words name something to find; only a path, a name with an extension or a trailing slash names something to make, and in a file bar (`bare`) a name nothing was found for.
  if (!isPath(typed) && !typed.endsWith("/") && !name.includes(".") && !(bare && found.length === 0 && !typed.includes("/"))) {
    return [];
  }
  if (typed === "" || path === BOX_HOME || name === "" || !sources.boxSettled || found.some((hit) => hit.path === path) || sources.folders.includes(path)) {
    return [];
  }
  const kinds = typed.endsWith("/") ? (["folder"] as const) : name.includes(".") ? (["file"] as const) : (["folder", "file"] as const);
  return kinds.map((kind): BarRow => ({ key: `mk:${kind}:${path}`, group: "Create", mark: { kind: "command", icon: kind === "folder" ? "folder" : "plus" }, label: kind === "folder" ? `${name}/` : name, at: [], detail: tilde(parentPath(path)), detailPath: true, enter: `Create ${tilde(path)}${kind === "folder" ? "/" : ""} and open it`, action: { kind: "create", path, folder: kind === "folder" } }));
}

const regroup = (rows: BarRow[], group: string): BarRow[] => rows.map((row) => ({ ...row, group }));
const plain = ({ rank: _rank, ...row }: BarRow & { rank: number }): BarRow => row;

/**
 * The bar's list for what is typed, whose first row is what Enter does. Set to a kind it lists only that kind: a shell bar only folders, fuzzy-ranked, each a terminal to start there; a web bar the
 * address or search, open pages and suggestions; a file bar files and folders and what could be made. Set to nothing it reads the text: `:` lists the kinds, `@` the agents, `?` searches, a path lists what
 * is there, and plain words mix open tabs, folders, files and agents, best group first, with the web search last (an address goes first). The rows are the same in every bar; only a folder's in a
 * terminal's own bar acts differently (see `anyPlaceRow`).
 */
export function barRows(mode: BarMode, raw: string, sources: BarSources): BarRow[] {
  const text = raw.trim();
  if (mode === "web") {
    if (text === "") {
      return tabRows("", sources, "web").items;
    }
    const web = webRow(text, sources);
    const typed = text.toLowerCase();
    const suggested = sources.suggestions
      .filter((entry) => entry.toLowerCase() !== typed)
      .slice(0, 6)
      .map((entry): BarRow => ({ key: `sug:${entry}`, group: "Suggestions", mark: { kind: "command", icon: "search" }, label: entry, at: entry.toLowerCase().startsWith(typed) ? Array.from({ length: text.length }, (_, index) => index) : [], detail: "", complete: entry, enter: `Search ${SEARCH_ENGINES[sources.engine].name} for “${entry}”`, action: { kind: "web", url: `${SEARCH_ENGINES[sources.engine].url}${encodeURIComponent(entry)}` } }));
    return [...(web === null ? [] : [web as BarRow]), ...tabRows(text, sources, "web").items.slice(0, MIXED.tabs), ...suggested].map(({ goes: _goes, ...row }: BarRow & { goes?: boolean }) => row);
  }
  if (mode === "shell") {
    if (text === "") {
      const home: BarRow = { ...plain(placeRow({ path: BOX_HOME, folder: true, rank: 0, at: [] }, "shell", sources)), label: "Home", detail: "~", group: "Start in" };
      const seen = new Set([BOX_HOME]);
      const recent = [...sources.tabs.filter((tab) => tab.kind === "terminal" && tab.id !== sources.here.id).flatMap((tab) => (tab.terminal?.cwd === undefined ? [] : [tab.terminal.cwd])), ...sources.folders.slice(0, 6)].filter((path) => !seen.has(path) && (seen.add(path), true)).slice(0, 6);
      return [home, ...regroup(recent.map((path) => plain(placeRow({ path, folder: true, rank: 0, at: [] }, "shell", sources))), "Recent")];
    }
    return findPlaces(text, { folders: true, files: false }, sources).map((hit) => plain(placeRow(hit, "shell", sources)));
  }
  if (mode === "file") {
    if (text === "") {
      const open = tabRows("", sources, "file").items;
      const shown = new Set(sources.tabs.flatMap((tab) => (tab.kind === "file" && tab.path !== undefined ? [targetOf(tab).path] : [])));
      const recent = sources.files.filter((path) => !shown.has(path)).slice(0, 6);
      const listed = new Set([...shown, ...recent]);
      const newest = sources.box.filter((entry) => !entry.is_dir && !listed.has(entry.path));
      return [
        ...open,
        ...regroup(recent.map((path) => plain(placeRow({ path, folder: false, rank: 0, at: [] }, "file", sources))), "Recent"),
        ...regroup(newest.map((entry) => plain(placeRow({ path: entry.path, folder: entry.is_dir, rank: 0, at: [] }, "file", sources))), "Newest"),
      ];
    }
    const found = findPlaces(text, { folders: true, files: true }, sources);
    const rows = found.map((hit) => placeRow(hit, "file", sources));
    const filesFirst = rows[0]?.group === "Files";
    const ordered = [...rows.filter((row) => (row.group === "Files") === filesFirst), ...rows.filter((row) => (row.group === "Files") !== filesFirst)].map(plain);
    return [...ordered, ...createRows(text, sources, found, true)];
  }
  if (text === "") {
    return sources.peek === true ? [...tabRows("", sources).items, ...regroup(sources.folders.slice(0, 4).map((path) => plain(anyPlaceRow({ path, folder: true, rank: 0, at: [] }, sources))), "Recent")] : [];
  }
  if (text[0] === ":") {
    return kindRows(text.slice(1).split(/\s/)[0]!);
  }
  if (text[0] === "@") {
    const [, who = ""] = /^@(\S*)/.exec(text)!;
    const found = agentRows(who, sources).items;
    // Words after the name are not sent from here: the thread opens, and the message is written there.
    return /^@\S+\s/.test(text) ? found.slice(0, 1).map(({ complete: _complete, ...row }) => row) : found;
  }
  if (text[0] === "?") {
    const search = webRow(text.slice(1).trim(), sources, true);
    return search === null ? [] : [search].map(({ goes: _goes, ...row }) => row);
  }
  if (isPath(text)) {
    const found = findPlaces(text, { folders: true, files: true }, sources);
    return [...found.map((hit) => plain(anyPlaceRow(hit, sources))), ...createRows(text, sources, found)];
  }
  const web = webRow(text, sources);
  const open = tabRows(text, sources);
  const shown = open.items.slice(0, MIXED.tabs);
  // A file or folder open in a tab that is listed is that tab's row, once.
  const inTabs = new Set(shown.flatMap((row) => (row.mark.kind === "tab" && row.mark.tab.kind === "file" && row.mark.tab.path !== undefined ? [targetOf(row.mark.tab).path] : [])));
  const places = findPlaces(text, { folders: true, files: true }, sources).filter((hit) => !inTabs.has(hit.path)).slice(0, MIXED.places).map((hit) => anyPlaceRow(hit, sources));
  const agents = agentRows(text, sources);
  const ranked = (rows: Array<BarRow & { rank: number }>) => ({ rank: rows[0]?.rank ?? 9, items: rows.map(plain) });
  const groups = [
    { rank: open.rank, items: shown },
    ranked(places.filter((row) => row.group === "Folders")),
    ranked(places.filter((row) => row.group === "Files")),
    { rank: agents.rank, items: agents.rank <= 3 ? agents.items.slice(0, MIXED.agents) : [] },
  ]
    .filter((group) => group.items.length > 0)
    .sort((a, b) => a.rank - b.rank)
    .flatMap((group) => group.items);
  if (web === null) {
    return groups;
  }
  const { goes, ...row } = web;
  return goes ? [row, ...groups] : [...groups, row];
}

/**
 * The list once the box's answer has landed for the same text: the rows down to the cursor stay exactly where they are, and the rest settle in under them, best first. `fresh` are the rows
 * that were not there before, which arrive with a small motion.
 */
export function mergeRows<Row extends { key: string }>(shown: readonly Row[], active: number, next: readonly Row[]): { rows: Row[]; fresh: Set<string> } {
  const keep = shown.slice(0, shown.length === 0 ? 0 : active + 1);
  const kept = new Set(keep.map((row) => row.key));
  const had = new Set(shown.map((row) => row.key));
  const rest = next.filter((row) => !kept.has(row.key));
  return { rows: [...keep, ...rest], fresh: new Set(rest.filter((row) => !had.has(row.key)).map((row) => row.key)) };
}

/** What the list says when it has nothing: the kind of thing no match was found for. */
export function noneWords(mode: BarMode, raw: string, box: "asking" | "unreachable" | "answered" | "unused"): string {
  const text = raw.trim();
  const what = mode === "shell" ? "folder" : mode === "file" ? "file or folder" : mode === "web" ? "page" : text[0] === "@" ? "agent" : text[0] === ":" ? "kind" : "thing";
  const more = box === "asking" ? " on this Mac yet" : box === "unreachable" ? " on this Mac. dadi has more, when it is back" : "";
  return `No ${what} matches “${text.replace(/^[:@]/, "")}”${more}.`;
}
