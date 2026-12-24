import { acceptCompletion, autocompletion, startCompletion, type Completion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { EditorState, Prec, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import type { NasFileEntry } from "../../../../types/nas";
import { LATEX_COMMANDS, LATEX_ENVIRONMENTS } from "./commands";
import { folderOf, pathBefore, pathOptions } from "./paths";
import { completionTheme } from "./theme";
import { wordOptions } from "./words";

/** What the editor gives its completions about the file and the tab. */
export type CompletionOptions = {
  /** The absolute path of the file; its folder is where `./` starts. */
  path: string;
  /** The file's extension, which decides whether LaTeX commands and Markdown links are offered. */
  ext: string;
  /** The other files of the tab that have been opened, whose words are offered too. */
  others: () => Iterable<EditorState>;
  /** The entries of a folder of the box, listed once and kept briefly; rejects when the folder cannot be read. */
  list: (folder: string) => Promise<readonly NasFileEntry[]>;
};

const MARKDOWN = new Set(["md", "markdown"]);
const LATEX = new Set(["tex", "latex"]);
const SCOPED = new Set(["ts", "tsx", "js", "jsx", "mjs", "cjs", "py", "go"]);

/**
 * Completion for one editor, to put among its extensions. The language packs bring their own (keywords, globals, snippets, tags, properties, and for TypeScript, JavaScript, Python and Go the names in scope); this adds the words of the file and of the tab's other open files,
 * the paths of the box inside strings, imports and Markdown links, and LaTeX commands. Ctrl-Space opens it, Tab or Enter accepts, Esc closes. Nothing here waits on the network before the popup can open: a folder
 * is listed in the background and its names join the popup when they arrive.
 */
export function completion(options: CompletionOptions): Extension {
  const markdown = MARKDOWN.has(options.ext);
  const latex = LATEX.has(options.ext) || markdown;

  const paths = async (context: CompletionContext): Promise<CompletionResult | null> => {
    const line = context.state.doc.lineAt(context.pos);
    const typing = pathBefore(line.text.slice(0, context.pos - line.from), markdown);
    if (typing === null) {
      return null;
    }
    const folder = folderOf(options.path, typing.folder);
    if (folder === null) {
      return null;
    }
    const entries = await options.list(folder);
    return {
      from: line.from + typing.from,
      options: pathOptions(entries, typing.partial).map((option) => (option.label.endsWith("/") ? { ...option, apply: (view: EditorView, _: Completion, from: number, to: number) => {
        view.dispatch({ changes: { from, to, insert: option.label }, selection: { anchor: from + option.label.length }, userEvent: "input.complete" });
        startCompletion(view);
      } } : option)),
      validFor: /^[^/\s"'`)]*$/,
    };
  };

  const commands = (context: CompletionContext): CompletionResult | null => {
    const typed = context.matchBefore(/\\[A-Za-z{]*$/);
    if (typed === null || (!context.explicit && typed.text.length < 2)) {
      return null;
    }
    return { from: typed.from, options: [...LATEX_ENVIRONMENTS, ...LATEX_COMMANDS], validFor: /^\\[A-Za-z{]*$/ };
  };

  const words = (context: CompletionContext): CompletionResult | null => {
    const typed = context.matchBefore(/[\p{L}\p{N}_$][\p{L}\p{N}_$-]*/u);
    if (typed === null || (!context.explicit && typed.text.length < 2)) {
      return null;
    }
    const others = [...options.others()].map((state) => state.doc);
    return { from: typed.from, options: wordOptions(typed.text, context.state.doc, context.pos, others, SCOPED.has(options.ext)), validFor: /^[\p{L}\p{N}_$-]*$/u };
  };

  const sources = [paths, ...(latex ? [commands] : []), words];
  return [
    autocompletion({ activateOnTypingDelay: 120, maxRenderedOptions: 60, icons: false, selectOnOpen: true }),
    EditorState.languageData.of(() => sources.map((source) => ({ autocomplete: source }))),
    Prec.highest(keymap.of([{ key: "Tab", run: acceptCompletion }])),
    completionTheme,
  ];
}
