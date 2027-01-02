import { hoverTooltip } from "@codemirror/view";
import type { Extension } from "@codemirror/state";
import type { NasCodeHover } from "../../../../types/nas";

/** What a hover shows: the language server's Markdown, or a quiet line saying why there is none. */
export type HoverCard = { dom: HTMLElement; contents: string; trouble: boolean };

/** What the editor's owner answers a hover with: the box's answer, words for a failure worth saying, or null for nothing. */
export type HoverAnswer = NasCodeHover | { trouble: string } | null;

/** The file extensions the box has a language server for (Nas `service/code.go`). */
const HOVERED = new Set(["ts", "mts", "cts", "tsx", "js", "mjs", "cjs", "jsx", "py", "pyi", "go"]);

/** Whether a file of this extension can be asked about. */
export function hoverable(ext: string): boolean {
  return HOVERED.has(ext.toLowerCase());
}

/** How long the pointer rests on a word before the box is asked about it, in ms. */
const REST_MS = 350;

/**
 * Hover information as an editor has it: the pointer resting on a word asks `ask` about that place (line and character from 0, as the Language Server Protocol counts them) and the answer is shown in a
 * tooltip over the symbol the server named. The tooltip's element is handed to `show`, which draws the card into it (and hears null when it closes), so the card is part of the app's own tree.
 * Nothing is asked over blank space or punctuation.
 */
export function codeHover(ask: (line: number, character: number) => Promise<HoverAnswer>, show: (card: HoverCard | null) => void): Extension {
  return hoverTooltip(
    async (view, pos) => {
      const word = view.state.wordAt(pos);
      if (word === null) {
        return null;
      }
      const line = view.state.doc.lineAt(pos);
      const answer = await ask(line.number - 1, pos - line.from);
      if (answer === null) {
        return null;
      }
      const trouble = "trouble" in answer;
      const contents = trouble ? answer.trouble : answer.contents;
      if (contents === "") {
        return null;
      }
      // The answer is of the file as the box has it; a place that is no longer in the buffer falls back to the word under the pointer.
      const doc = view.state.doc;
      const at = (place: { line: number; character: number }) => (place.line < doc.lines ? Math.min(doc.line(place.line + 1).from + place.character, doc.line(place.line + 1).to) : null);
      const from = trouble || answer.range === undefined ? null : at(answer.range.start);
      const to = trouble || answer.range === undefined ? null : at(answer.range.end);
      const named = from !== null && to !== null && from <= pos && pos <= to;
      return {
        pos: named ? from : word.from,
        end: named ? to : word.to,
        above: true,
        create: () => {
          const dom = document.createElement("div");
          dom.className = "cm-code-hover";
          show({ dom, contents, trouble });
          return { dom, destroy: () => show(null) };
        },
      };
    },
    { hoverTime: REST_MS },
  );
}
