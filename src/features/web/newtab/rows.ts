import { linkCandidates, type LinkCandidate, type LinkMark, type LinkSources } from "../../../shared/components/LinkMenu/candidates";
import { BOX_HOME, baseName } from "../../../shared/lib/content/fileLink";
import { closeMatch } from "../../../shared/lib/ux/fuzzy";
import { classifyAddress, SEARCH_ENGINES, type SearchEngine } from "../address";
import { targetOf } from "../file/target";
import { tabHost, tabName, visualTabs } from "../tree";
import type { NasWebTab, NasWebTree } from "../../../types/nas";

/** What a tab is, for the page's choice of what it can open. */
export type Mark = "web" | "file" | "folder" | "terminal";

/** What Enter does on a row. `complete` puts text in the field (a command that still needs its argument); `create` makes the file or folder, then opens it. */
export type Action =
  | { kind: "address"; url: string }
  | { kind: "tab"; id: string }
  | { kind: "path"; path: string; folder: boolean }
  | { kind: "agent"; id: string }
  | { kind: "terminal" }
  | { kind: "create"; path: string; folder: boolean }
  | { kind: "complete"; text: string };

/** One line of the new tab page's list. */
export type Row = {
  key: string;
  mark: LinkMark;
  /** The name shown, a folder's with its trailing slash. */
  label: string;
  /** Where it lives or what it will do, quieter than the label. */
  detail: string;
  /** Indices of `label` the typed text matched. */
  at: number[];
  /** What Enter will do, in words: shown under the list for the row the keyboard is on. */
  enter: string;
  action: Action;
  /** The empty page's heading the row sits under; absent while typing. */
  group?: "Pinned" | "Recent" | "Make";
};

/** What the page searches: the workspace's tabs, the agents and the box's files, the same sources as the `@` link menu. */
export type NewTabSources = { tree: NasWebTree; tab: NasWebTab; agents: LinkSources["agents"]; entries: LinkSources["entries"]; engine: SearchEngine };

const PINNED_MAX = 6;
const RECENT_MAX = 5;
const SHOWN = 12;

/** What each kind of tab is, for its place in the lists; null for the kinds the page cannot open (a helper's session, a kind this app does not know). */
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

const home = (path: string) => (path === BOX_HOME ? "~" : path.startsWith(`${BOX_HOME}/`) ? `~/${path.slice(BOX_HOME.length + 1)}` : path);

/** The tabs of `tab`'s workspace the page can switch to: not the blank tab itself, not another blank page, and only kinds it can open. */
function usableTabs(tree: NasWebTree, tab: NasWebTab): NasWebTab[] {
  return visualTabs(tree, tab.workspace_id).filter((other) => other.id !== tab.id && markOf(other) !== null && !(other.kind === "web" && (other.url === "" || other.url === "about:blank")));
}

function tabDetail(tab: NasWebTab): string {
  const mark = markOf(tab);
  return mark === "web" ? tabHost(tab.pinned && tab.pinned_url ? { ...tab, url: tab.pinned_url } : tab) : mark === "terminal" ? home(tab.terminal?.cwd ?? "") : home(targetOf(tab).path);
}

function tabRow(tab: NasWebTab, group?: Row["group"]): Row {
  const label = tabName(tab);
  return { key: `tab:${tab.id}`, mark: { kind: "tab", tab }, label, detail: tabDetail(tab), at: [], enter: `Switch to ${label}`, action: { kind: "tab", id: tab.id }, ...(group === undefined ? {} : { group }) };
}

/** The commands, each also found by typing its name without a colon. `usage` is the argument a command waits for, if it has one. */
const COMMANDS = [
  { verb: "term", aliases: ["t", "terminal", "shell"], label: "New terminal", detail: "A shell in the box home", icon: "terminal", usage: null },
  { verb: "e", aliases: ["edit", "new", "file", "touch"], label: "New file", detail: "Create it and open it", icon: "doc", usage: "~/folder/name.md" },
  { verb: "mkdir", aliases: ["md", "folder"], label: "New folder", detail: "Create it and open it", icon: "folder", usage: "~/folder/name" },
] as const;
type Command = (typeof COMMANDS)[number];

function commandRow(command: Command, at: number[] = [], group?: Row["group"]): Row {
  const verb = `:${command.verb}`;
  return {
    key: `command:${command.verb}`,
    mark: { kind: "command", icon: command.icon },
    label: command.label,
    detail: command.usage === null ? command.detail : `${verb} ${command.usage}`,
    at,
    enter: command.usage === null ? "Open a new terminal in this tab" : `Type a path after ${verb}`,
    action: command.usage === null ? { kind: "terminal" } : { kind: "complete", text: `${verb} ` },
    ...(group === undefined ? {} : { group }),
  };
}

/** The page before anything is typed: the workspace's pinned tabs, the tabs used last (newest first), and the things it can make. */
export function restingRows(tree: NasWebTree, tab: NasWebTab): Row[] {
  const usable = usableTabs(tree, tab);
  const pinned = usable.filter((other) => other.pinned).slice(0, PINNED_MAX);
  const recent = usable
    .filter((other) => !other.pinned)
    .sort((a, b) => b.last_used_at.localeCompare(a.last_used_at))
    .slice(0, RECENT_MAX);
  return [...pinned.map((other) => tabRow(other, "Pinned")), ...recent.map((other) => tabRow(other, "Recent")), ...COMMANDS.map((command) => commandRow(command, [], "Make"))];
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

function createRows(typed: string, entries: LinkSources["entries"]): Row[] {
  const wanted = boxPath(typed)?.replace(/\/+$/, "") ?? "";
  if (wanted === "" || wanted === BOX_HOME || entries.some((entry) => entry.path === wanted)) {
    return [];
  }
  const name = baseName(wanted);
  const folder = (): Row => ({ key: `create:folder:${wanted}`, mark: { kind: "command", icon: "folder" }, label: `${name}/`, detail: `New folder in ${home(wanted.slice(0, wanted.length - name.length - 1))}`, at: [], enter: `Create ${home(wanted)}/ and open it`, action: { kind: "create", path: wanted, folder: true } });
  const file = (): Row => ({ key: `create:file:${wanted}`, mark: { kind: "command", icon: "doc" }, label: name, detail: `New file in ${home(wanted.slice(0, wanted.length - name.length - 1))}`, at: [], enter: `Create ${home(wanted)} and open it`, action: { kind: "create", path: wanted, folder: false } });
  return typed.trim().endsWith("/") ? [folder()] : name.includes(".") ? [file()] : [folder(), file()];
}

function candidateRow(candidate: LinkCandidate): Row | null {
  const { open } = candidate;
  switch (open.kind) {
    case "agent":
      return { key: candidate.key, mark: candidate.mark, label: candidate.label, detail: candidate.detail, at: candidate.at, enter: `Open ${candidate.label}’s thread`, action: { kind: "agent", id: open.id } };
    case "tab":
      return { key: candidate.key, mark: candidate.mark, label: candidate.label, detail: candidate.detail, at: candidate.at, enter: `Switch to ${candidate.label}`, action: { kind: "tab", id: open.id } };
    case "path":
      return { key: candidate.key, mark: candidate.mark, label: candidate.label, detail: candidate.detail, at: candidate.at, enter: `Open ${candidate.label}`, action: { kind: "path", path: open.path, folder: open.folder } };
    default:
      return null;
  }
}

function addressRow(typed: string, engine: SearchEngine, forceSearch: boolean): Row | null {
  const destination = forceSearch ? { kind: "search" as const, url: `${SEARCH_ENGINES[engine].url}${encodeURIComponent(typed)}` } : classifyAddress(typed, engine);
  if (destination === null) {
    return null;
  }
  const url = destination.kind === "url";
  return { key: "address", mark: { kind: "web" }, label: typed, detail: url ? destination.url.replace(/^https?:\/\//, "") : `Search ${SEARCH_ENGINES[engine].name}`, at: [], enter: url ? `Go to ${destination.url.replace(/^https?:\/\//, "")}` : `Search ${SEARCH_ENGINES[engine].name} for “${typed}”`, action: { kind: "address", url: destination.url } };
}

/** The commands a colon line offers: the verb typed so far picks the commands it starts, and what follows the verb is the argument. */
function colonRows(line: string, entries: LinkSources["entries"]): Row[] {
  const [, verb = "", argument = ""] = /^:(\S*)\s*(.*)$/.exec(line) ?? [];
  const spaced = /^:\S+\s/.test(line);
  const matching = COMMANDS.filter((command) => verb === "" || ([command.verb, ...command.aliases] as string[]).some((name) => (spaced ? name === verb : name.startsWith(verb))));
  if (!spaced || argument === "") {
    return matching.map((command) => commandRow(command));
  }
  const command = matching[0];
  if (command === undefined || command.usage === null) {
    return [];
  }
  const path = boxPath(argument.startsWith("~") || argument.startsWith("/") ? argument : `~/${argument}`) ?? "";
  const folder = command.verb === "mkdir";
  const existing = entries.find((entry) => entry.path === path.replace(/\/+$/, ""));
  if (existing !== undefined) {
    return [{ key: `path:${existing.path}`, mark: { kind: "path", path: existing.path, folder: existing.is_dir }, label: baseName(existing.path), detail: "Already there", at: [], enter: `Open ${home(existing.path)}`, action: { kind: "path", path: existing.path, folder: existing.is_dir } }];
  }
  const name = baseName(path.replace(/\/+$/, ""));
  return [{ key: `create:${path}`, mark: { kind: "command", icon: command.icon }, label: folder ? `${name}/` : name, detail: `${command.label} in ${home(path.slice(0, path.length - name.length - 1))}`, at: [], enter: `Create ${home(path)}${folder ? "/" : ""} and open it`, action: { kind: "create", path: path.replace(/\/+$/, ""), folder } }];
}

/**
 * The list for typed text, best first, whose first row is what Enter does. The grammar is small:
 * plain text is searched across the workspace's tabs, the agents and the box's files (the `@` menu's sources), with commands found by name and the address bar's own answer (go to the address, or search the web) last, or first when the text is a web address or finds nothing;
 * `/` and `~/` name a place in the box, found by path and offered to create when nothing is there; `@name` finds an agent; `?words` searches the web; `:` is a command line (`:term`, `:e path`, `:mkdir path`).
 */
export function searchRows(query: string, { tree, tab, agents, entries, engine }: NewTabSources): Row[] {
  const typed = query.trim();
  if (typed.startsWith(":")) {
    return colonRows(typed, entries);
  }
  if (typed.startsWith("?")) {
    const words = typed.slice(1).trim();
    return words === "" ? [] : [addressRow(words, engine, true)!];
  }
  const rowsOf = (found: LinkCandidate[]) => found.flatMap((candidate) => candidateRow(candidate) ?? []);
  if (typed.startsWith("@")) {
    return rowsOf(linkCandidates(typed.slice(1), { agents, tabs: [], entries: [] }, SHOWN).filter((candidate) => candidate.open.kind === "agent"));
  }
  const inBox = boxPath(typed);
  if (inBox !== null) {
    const found = rowsOf(linkCandidates(inBox.slice(BOX_HOME.length + 1), { agents: [], tabs: [], entries }, SHOWN));
    const creates = createRows(typed, entries);
    const named = found.some((row) => row.action.kind === "path" && home(row.action.path).toLowerCase().startsWith(typed.toLowerCase().replace(/^\//, "~/")));
    return named || creates.length === 0 ? [...found, ...creates] : [...creates, ...found];
  }
  const shown = new Set(usableTabs(tree, tab).flatMap((other) => (markOf(other) === "file" || markOf(other) === "folder" ? [targetOf(other).path] : [])));
  const found = rowsOf(linkCandidates(typed, { agents, tabs: usableTabs(tree, tab), entries: entries.filter((entry) => !shown.has(entry.path)) }, SHOWN).filter((candidate) => candidate.open.kind !== "website"));
  const commands = COMMANDS.flatMap((command) => {
    const names: readonly string[] = [command.verb, ...command.aliases];
    const named = closeMatch(typed, command.label);
    if (named === null && !names.some((name) => closeMatch(typed, name) !== null)) {
      return [];
    }
    const lead = command.label.toLowerCase().startsWith(typed.toLowerCase()) || names.includes(typed.toLowerCase());
    return [{ row: commandRow(command, named?.at ?? []), lead }];
  });
  const go = addressRow(typed, engine, false);
  const addressFirst = go !== null && (classifyAddress(typed, engine)?.kind === "url" || (found.length === 0 && commands.length === 0));
  const lead = commands.filter((entry) => entry.lead).map((entry) => entry.row);
  const rest = commands.filter((entry) => !entry.lead).map((entry) => entry.row);
  return addressFirst ? [go, ...lead, ...found, ...rest] : [...lead, ...found, ...rest, ...(go === null ? [] : [go])];
}
