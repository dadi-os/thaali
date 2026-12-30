import { BOX_HOME } from "../../../shared/lib/content/fileLink";
import type { IconName } from "../../../shared/ui/Icon";
import type { NasWebTab } from "../../../types/nas";
import { targetOf } from "../file/target";

/** What the bar can make: a page, a file or folder, a shell. */
export type BarKind = "web" | "file" | "shell";

/** The kind the bar is set to; null is anything. */
export type BarMode = BarKind | null;

/** Everything the bar says and draws about one kind, and how it is named. */
export type BarKindInfo = {
  kind: BarKind;
  /** Its command: `:verb words`. */
  verb: string;
  icon: IconName;
  name: string;
  /** What may follow the command. */
  says: string;
  /** The field's placeholder while the bar is set to it. */
  placeholder: string;
  /** Other names the command answers to, so nothing typed before stops working. */
  aliases: readonly string[];
};

/** The kinds, in the order the selector and `:` list them. */
export const BAR_KINDS: readonly BarKindInfo[] = [
  { kind: "web", verb: "web", icon: "globe", name: "Web", says: "words to search, or an address", placeholder: "search, or an address", aliases: ["w", "page", "browser", "site"] },
  { kind: "file", verb: "file", icon: "doc", name: "File", says: "a file or folder, by words or path", placeholder: "a file or folder", aliases: ["f", "e", "edit", "touch", "folder", "dir", "mkdir", "md"] },
  { kind: "shell", verb: "shell", icon: "terminal", name: "Shell", says: "a folder to start a terminal in", placeholder: "a folder", aliases: ["sh", "s", "term", "terminal", "t"] },
];

/** The placeholder of a bar set to nothing. */
export const ANY_PLACEHOLDER = "Search, or enter an address";

/** What the bar says about `kind`. */
export function barKind(kind: BarKind): BarKindInfo {
  return BAR_KINDS.find((info) => info.kind === kind)!;
}

/** The kind a whole command names: its verb or one of its aliases. */
export function kindNamed(verb: string): BarKind | null {
  const typed = verb.toLowerCase();
  return BAR_KINDS.find((info) => info.verb === typed || info.aliases.includes(typed))?.kind ?? null;
}

/** The kinds a command typed so far could become: those whose verb begins so, and any whose alias it is. */
export function kindsBegun(verb: string): BarKind[] {
  const typed = verb.toLowerCase();
  return BAR_KINDS.filter((info) => info.verb.startsWith(typed) || info.aliases.includes(typed)).map((info) => info.kind);
}

/**
 * The command at the start of the field, once it is followed by a space: `:shell resume` sets the bar to shells and leaves `resume`. A command no kind answers to, or one still being typed, is null and stays text.
 */
export function takeVerb(text: string): { mode: BarKind; rest: string } | null {
  const command = /^:(\S+)\s(.*)$/s.exec(text);
  if (command === null) {
    return null;
  }
  const begun = kindsBegun(command[1]!);
  const mode = kindNamed(command[1]!) ?? (begun.length === 1 ? begun[0]! : null);
  return mode === null ? null : { mode, rest: command[2]! };
}

/** A box path as he writes it: the home is `~`. */
export function tilde(path: string): string {
  return path === BOX_HOME ? "~" : path.startsWith(`${BOX_HOME}/`) ? `~${path.slice(BOX_HOME.length)}` : path;
}

/** Whether the text is written as a path. */
export function isPath(text: string): boolean {
  return /^(~|\/)/.test(text.trim());
}

/** A pasted shell path as the bar reads it: outer quotes and backslash escapes come off, since the text is always one path. */
export function unquote(text: string): string {
  const quoted = /^(['"])(.*)\1$/s.exec(text.trim());
  return (quoted === null ? text.trim() : quoted[2]!).replace(/\\(.)/g, "$1");
}

/** The place a typed path names in the box: `~` is the home, `~/x` and `/x` are under it, an absolute path under it is itself; null when the text is not a path. */
export function boxPath(typed: string): string | null {
  const text = unquote(typed);
  if (text === "~") {
    return BOX_HOME;
  }
  if (text.startsWith("~/")) {
    return `${BOX_HOME}/${text.slice(2)}`;
  }
  if (text === BOX_HOME || text.startsWith(`${BOX_HOME}/`)) {
    return text;
  }
  return text.startsWith("/") ? `${BOX_HOME}${text}` : null;
}

/** What the bar is on: the tab's kind as the bar reads it, whether its shell runs something, and whether it is the user's to change. */
export type Here = { id: string; kind: BarKind | "new" | "other"; busy: boolean; mine: boolean };

/** The bar's kind of an open tab: `new` for a new tab, `other` for what the bar cannot change in place (a helper's session, a kind this version does not know). */
export function hereOf(tab: Pick<NasWebTab, "id" | "kind" | "path" | "terminal" | "state" | "where">, mine: boolean): Here {
  const kind = tab.where === "unsupported" || tab.state === "unsupported" ? "other" : tab.kind === "new" ? "new" : tab.kind === "web" ? "web" : tab.kind === "terminal" ? "shell" : tab.kind === "file" && tab.path !== undefined ? "file" : "other";
  return { id: tab.id, kind, busy: tab.terminal?.busy === true, mine };
}

/** What the field holds when a tab's bar is pressed: the page's address, the file's or folder's path (a folder's ends in a slash), the shell's folder. */
export function addressOf(tab: Pick<NasWebTab, "kind" | "url" | "path" | "terminal">): string {
  if (tab.kind === "web") {
    return tab.url === "about:blank" ? "" : tab.url;
  }
  if (tab.kind === "terminal") {
    return tab.terminal?.cwd === undefined ? "" : tilde(tab.terminal.cwd);
  }
  if (tab.kind === "file" && tab.path !== undefined) {
    const target = targetOf(tab);
    return `${tilde(target.path)}${target.folder && target.path !== BOX_HOME ? "/" : ""}`;
  }
  return "";
}

/**
 * What Enter does with a destination of `kind`, the one rule of replace versus beside: a new tab becomes it; the same kind is changed in place (a shell at its prompt is sent `cd`, one running
 * something is never typed into and a terminal opens beside it); any other kind opens beside and leaves the tab alone. A tab that is not his to change (an agent's) only ever gets a tab beside.
 */
export type Plan = "become" | "inplace" | "cd" | "beside" | "beside-busy";

export function planFor(kind: BarKind, here: Here): Plan {
  if (here.kind === "new" && here.mine) {
    return "become";
  }
  if (here.kind !== kind) {
    return "beside";
  }
  if (kind === "shell") {
    return !here.mine ? "beside" : here.busy ? "beside-busy" : "cd";
  }
  return "inplace";
}
