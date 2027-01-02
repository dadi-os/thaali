import { Language, LanguageSupport } from "@codemirror/language";
import { highlightCode } from "@lezer/highlight";
import { languageFor } from "./languages";
import { highlight } from "./theme";

/** A stretch of one line and the editor's syntax classes for it (empty for plain text). */
export type CodeRun = { text: string; classes: string };

/** Code as plain runs, a line at a time: what is drawn until its grammar has loaded, and for a kind of file that has none. */
export function plainLines(code: string): CodeRun[][] {
  return code.split("\n").map((text) => [{ text, classes: "" }]);
}

/**
 * Code colored as the editor colors it, a line at a time, for code drawn outside an editor: a change's lines, a hover's signature. The classes are the editor theme's own, so it follows light and dark
 * with it. `ext` picks the grammar as a file's extension does.
 */
export async function highlightLines(code: string, ext: string): Promise<CodeRun[][]> {
  const loaded = await languageFor(ext);
  const language = loaded instanceof LanguageSupport ? loaded.language : loaded instanceof Language ? loaded : null;
  if (language === null) {
    return plainLines(code);
  }
  const lines: CodeRun[][] = [[]];
  highlightCode(
    code,
    language.parser.parse(code),
    highlight,
    (text, classes) => lines[lines.length - 1]!.push({ text, classes }),
    () => lines.push([]),
  );
  return lines;
}
