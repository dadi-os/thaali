import { EditorView, hoverTooltip } from "@codemirror/view";
import { Prec, type Extension, type Text } from "@codemirror/state";
import type { NasCodeHover, NasCodeTarget } from "../../../../types/nas";

/** What a hover shows: the language server's Markdown and where the symbol is defined, or a quiet line saying why there is none. */
export type HoverCard = { dom: HTMLElement; contents: string; trouble: boolean; definition: NasCodeTarget | null };

/** What the editor's owner answers a hover with: the box's answer, words for a failure worth saying, or null for nothing. */
export type HoverAnswer = NasCodeHover | { trouble: string } | null;

/** How long the pointer rests on a word before its card may show, in ms. */
const REST_MS = 300;

/** How long the pointer rests on a word before the box is asked about it, in ms: sooner than the card shows, so the answer's trip to the box runs inside the rest and not after it. */
const ASK_MS = 90;

/**
 * The answers had for each version of a buffer, by the word asked about. A document is a new object after every edit, so an answer is reused exactly while the text it was about stands. Only answers
 * that said something are kept: a failure, or nothing from a server still reading its project, is asked again.
 */
const answers = new WeakMap<Text, Map<number, Promise<HoverAnswer>>>();

function answerFor(view: EditorView, pos: number, ask: (line: number, character: number) => Promise<HoverAnswer>): Promise<HoverAnswer> | null {
  const word = view.state.wordAt(pos);
  if (word === null) {
    return null;
  }
  const doc = view.state.doc;
  const had = answers.get(doc) ?? new Map<number, Promise<HoverAnswer>>();
  answers.set(doc, had);
  const kept = had.get(word.from);
  if (kept !== undefined) {
    return kept;
  }
  const line = doc.lineAt(pos);
  const asked = ask(line.number - 1, pos - line.from);
  had.set(word.from, asked);
  void asked.then(
    (answer) => (answer === null || "trouble" in answer || answer.contents === "" ? had.delete(word.from) : undefined),
    () => had.delete(word.from),
  );
  return asked;
}

/** The definition the hover over `pos` already brought, when this version of the buffer has one; undefined when it must be asked. */
export function knownDefinition(view: EditorView, pos: number): Promise<NasCodeTarget | undefined> {
  const word = view.state.wordAt(pos);
  const kept = word === null ? undefined : answers.get(view.state.doc)?.get(word.from);
  return kept === undefined ? Promise.resolve(undefined) : kept.then((answer) => (answer === null || "trouble" in answer ? undefined : answer.definition), () => undefined);
}

/**
 * Hover information as an editor has it: the pointer resting on a word asks `ask` about that place (line and character from 0, as the Language Server Protocol counts them) and the answer is shown in a
 * tooltip over the symbol the server named. The tooltip's element is handed to `show`, which draws the card into it (and hears null when it closes), so the card is part of the app's own tree.
 * Nothing is asked over blank space or punctuation. The box is asked as soon as the pointer has rested a moment ({@link ASK_MS}), before the card is due, and an answer is kept for the version of
 * the buffer it was about, so a symbol hovered again answers at once.
 */
export function codeHover(ask: (line: number, character: number) => Promise<HoverAnswer>, asks: () => boolean, show: (card: HoverCard | null) => void): Extension {
  let resting: ReturnType<typeof setTimeout> | null = null;
  const early = EditorView.domEventHandlers({
    mousemove: (event, view) => {
      if (resting !== null) {
        clearTimeout(resting);
      }
      if (asks() && event.buttons === 0) {
        const at = { x: event.clientX, y: event.clientY };
        resting = setTimeout(() => {
          const pos = view.posAtCoords(at);
          if (pos !== null) {
            void answerFor(view, pos, ask)?.catch(() => undefined);
          }
        }, ASK_MS);
      }
      return false;
    },
    mouseleave: () => (resting !== null && clearTimeout(resting), false),
  });
  const tooltip = hoverTooltip(
    async (view, pos) => {
      const word = view.state.wordAt(pos);
      if (word === null || !asks()) {
        return null;
      }
      const answer = await answerFor(view, pos, ask);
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
          show({ dom, contents, trouble, definition: trouble ? null : (answer.definition ?? null) });
          return { dom, destroy: () => show(null) };
        },
      };
    },
    { hoverTime: REST_MS },
  );
  return [early, tooltip];
}

/** Whether a pointer event carries the platform's own modifier: Cmd on a Mac, Ctrl elsewhere. */
export function withCommand(event: MouseEvent | KeyboardEvent): boolean {
  return /Mac|iPhone|iPad/.test(navigator.platform) ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
}

/**
 * Go to definition by a Cmd-click (Ctrl elsewhere) on a word: `go` hears the place (line and character from 0) and the definition when the hover already brought it. In a file with nothing to ask
 * (`asks` false) the click stays the editor's own and adds a cursor. While the modifier is held over the text the pointer says a press leads somewhere. With Alt held as well the click is always the editor's.
 */
export function definitionClick(go: (place: { line: number; character: number }, known?: NasCodeTarget) => void, asks: () => boolean): Extension {
  const leading = (view: EditorView, on: boolean) => view.dom.classList.toggle("cm-leading", on && asks());
  return Prec.highest(
    EditorView.domEventHandlers({
      mousedown: (event, view) => {
        if (event.button !== 0 || !withCommand(event) || event.altKey || event.shiftKey) {
          return false;
        }
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY }, false);
        if (!asks() || view.state.wordAt(pos) === null) {
          return false;
        }
        const line = view.state.doc.lineAt(pos);
        const place = { line: line.number - 1, character: pos - line.from };
        // The hover that came before the click has usually brought the definition already: then there is nothing to wait for.
        void knownDefinition(view, pos).then((known) => go(place, known));
        event.preventDefault();
        return true;
      },
      mousemove: (event, view) => (leading(view, withCommand(event) && !event.altKey), false),
      keydown: (event, view) => (leading(view, withCommand(event) && !event.altKey), false),
      keyup: (event, view) => (leading(view, withCommand(event) && !event.altKey), false),
      blur: (_event, view) => (leading(view, false), false),
    }),
  );
}
