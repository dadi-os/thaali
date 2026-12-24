import type { Completion } from "@codemirror/autocomplete";
import { BOX_HOME } from "../../../../shared/lib/content/fileLink";
import type { NasFileEntry } from "../../../../types/nas";

/** A path being typed: the folder it names so far and the part after its last slash. */
export type PathTyping = {
  /** Where the part being typed starts in the line. */
  from: number;
  /** The folder as typed, up to and including its last slash. */
  folder: string;
  /** What follows the last slash. */
  partial: string;
};

/**
 * The path being typed at the end of `before` (the line up to the cursor), or null when the cursor is not in one. In code a path is a string or import that starts `./`, `../`, `/` or `~/`;
 * in Markdown it is the target of a link, `](…`, with any start.
 */
export function pathBefore(before: string, markdown: boolean): PathTyping | null {
  const opened = markdown ? /\]\(([^)\s]*)$/.exec(before) : /(["'`])((?:\.{1,2}\/|\/|~\/)[^"'`\s]*)$/.exec(before);
  if (opened === null) {
    return null;
  }
  const typed = opened[markdown ? 1 : 2]!;
  const slash = typed.lastIndexOf("/");
  return { from: before.length - (typed.length - slash - 1), folder: typed.slice(0, slash + 1), partial: typed.slice(slash + 1) };
}

/** The absolute folder that `typed` names from the file at `file`: `./` and `../` from its folder, `/` from the box home, `~/` from the box home too; null when it climbs out of the box.  */
export function folderOf(file: string, typed: string): string | null {
  const rooted = typed.startsWith("/") || typed.startsWith("~/");
  const parts = rooted ? BOX_HOME.split("/") : file.split("/").slice(0, -1);
  for (const part of typed.replace(/^~?\//, "").split("/")) {
    if (part === "..") {
      parts.pop();
    } else if (part !== "" && part !== ".") {
      parts.push(part);
    }
  }
  const folder = parts.join("/");
  return folder === BOX_HOME || folder.startsWith(`${BOX_HOME}/`) ? folder : null;
}

/** The entries of a folder as completions: folders first with a trailing slash, hidden entries only once a dot is typed. */
export function pathOptions(entries: readonly NasFileEntry[], partial: string): Completion[] {
  const dotted = partial.startsWith(".");
  return entries
    .filter((entry) => dotted || !entry.name.startsWith("."))
    .map((entry) => {
      const folder = entry.kind === "folder";
      return { label: folder ? `${entry.name}/` : entry.name, detail: folder ? "folder" : "", type: folder ? "namespace" : "text", boost: folder ? 1 : 0 };
    });
}
