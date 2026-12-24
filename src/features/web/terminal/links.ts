import { BOX_HOME, FILE_SCHEME, parseFileHref } from "../../../shared/lib/content/fileLink";
import { parseTabHref } from "../../../shared/lib/content/tabLink";

/** What a link in terminal output opens: a page in the current workspace, a path of the box as a file tab, or a tab by id. */
export type TerminalLink = { kind: "web"; url: string } | { kind: "file"; path: string } | { kind: "tab"; id: string };

/** One link found in a line: the half-open range of characters it covers and what it opens. */
export type LinkMatch = { start: number; end: number; link: TerminalLink };

/** A scheme link, or an absolute path under the box home with an optional `:line` or `:line:col` suffix, as compilers and stack traces print them. */
const CANDIDATE = /(?:https?:\/\/|file:\/\/\/|tab:\/\/)[^\s<>"'`]+|(?<![\w/.~:@%+=-])\/(?:[\w@%+=.,~-]+\/)*[\w@%+=.,~-]+(?::\d+){0,2}/g;
/** What closes a sentence or a bracket around a link, not the link. */
const TRAILING = /[.,;:!?)\]}>'"]+$/;

/** The link a candidate stands for, or null when it names nothing this app opens. */
function linkOf(text: string): TerminalLink | null {
  if (text.startsWith("http://") || text.startsWith("https://")) {
    try {
      return new URL(text).host === "" ? null : { kind: "web", url: text };
    } catch {
      return null;
    }
  }
  if (text.startsWith(FILE_SCHEME)) {
    const parsed = parseFileHref(text);
    return parsed === null ? null : { kind: "file", path: parsed.path };
  }
  const tab = parseTabHref(text);
  if (tab !== null) {
    return { kind: "tab", id: tab };
  }
  const path = text.replace(/(?::\d+){1,2}$/, "");
  return path === BOX_HOME || path.startsWith(`${BOX_HOME}/`) ? { kind: "file", path } : null;
}

/** The links in one line of terminal text, in order. Trailing punctuation is not part of a link, a `:line:col` suffix is dropped from a path, and a path outside the box home is not a link. */
export function findLinks(line: string): LinkMatch[] {
  const found: LinkMatch[] = [];
  for (const match of line.matchAll(CANDIDATE)) {
    let text = match[0];
    const unmatched = (open: string, close: string) => text.split(close).length > text.split(open).length;
    while (TRAILING.test(text)) {
      const last = text[text.length - 1]!;
      if ((last === ")" && !unmatched("(", ")")) || (last === "]" && !unmatched("[", "]")) || (last === "}" && !unmatched("{", "}"))) {
        break;
      }
      text = text.slice(0, -1);
    }
    const link = linkOf(text);
    if (link !== null) {
      found.push({ start: match.index, end: match.index + text.length, link });
    }
  }
  return found;
}
