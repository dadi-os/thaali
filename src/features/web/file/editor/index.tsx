import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyField, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, foldGutter, foldKeymap, getIndentUnit, indentOnInput } from "@codemirror/language";
import { unifiedMergeView } from "@codemirror/merge";
import { gotoLine, highlightSelectionMatches, openSearchPanel, search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, Text, Transaction, type Extension } from "@codemirror/state";
import { crosshairCursor, Decoration, drawSelection, dropCursor, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, rectangularSelection, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { useMenuAction } from "../../../../shared/desktop/menu";
import type { NasCodePosition, NasCodeTarget, NasGitHunk, NasWebViewState } from "../../../../types/nas";
import type { Reveal } from "../ide/session";
import { completion } from "../completion";
import { listFolder } from "../completion/listing";
import { createPortal } from "react-dom";
import { gitGutter, setHunks } from "./gitGutter";
import { codeHover, definitionClick, type HoverAnswer, type HoverCard } from "./hover";
import { HoverCardView } from "./HoverCard";
import { languageFor, languageLabel } from "./languages";
import { selectionLink } from "./selectionLink";
import { editorTheme, syntaxTheme } from "./theme";

/** What the IDE asks of the editor. */
export type EditorHandle = {
  /** The buffer as it stands. */
  text: () => string;
  /** Replaces the whole buffer, keeping the scroll position. */
  replace: (text: string) => void;
  /** Replaces `count` lines from line `from` (1-based; one past the last line appends) with `insert`, as one edit that undo takes back. */
  replaceLines: (from: number, count: number, insert: readonly string[]) => void;
  focus: () => void;
  /** Opens the go-to-line prompt. */
  goToLine: () => void;
  /** Switches soft wrap. */
  toggleWrap: () => void;
  /** Whether lines wrap now. */
  wrapped: () => boolean;
};

/** Props of {@link Editor}. */
export type EditorProps = {
  /** The file shown. A different path swaps the buffer: the one left is kept in `held`, with its undo history and cursor, and the one arriving is taken from there or made from `text`. */
  path: string;
  /** The text the file opens with when `held` has nothing for it. Later changes to the file arrive through the handle's `replace`. */
  text: string;
  /** The file's extension, which picks the grammar. */
  ext: string;
  /** The editor states of the files shown before; the session's. */
  held: Map<string, EditorState>;
  /** Whether a state held for this path carries unsaved edits and so outranks `text`; a clean one is used only while it is the text. */
  unsaved: boolean;
  /** The version the box holds: the buffer is dirty exactly while it differs from this. */
  base: string;
  readOnly: boolean;
  /** The old side of a diff; the buffer is then drawn as the edits over it. */
  compare: string | null;
  /** Where the tab's own file was left, restored when it opens with nothing held. */
  viewState: NasWebViewState | undefined;
  /** A request to put the cursor in a line, from a search result. */
  reveal: Reveal | null;
  onDirty: (dirty: boolean) => void;
  /** The text changed by an edit, whether or not it still differs from the box: autosave waits for these to go quiet. */
  onEdit: () => void;
  /** The editor lost the keyboard. */
  onBlur: () => void;
  /** The scroll or cursor moved; the caller debounces what it persists. */
  onView: (state: Pick<NasWebViewState, "scroll" | "cursor">) => void;
  /** The stretches of the file that differ from git's last commit, drawn as bars in the gutter. */
  hunks: readonly NasGitHunk[];
  /** A bar was pressed: its hunk, where it is on screen, the hunk's lines as they are now and the lines the selection covers. */
  onPeek: (hunk: NasGitHunk, at: { top: number; left: number; bottom: number } | null, now: string[], selection: { from: number; to: number } | null) => void;
  /** Asked what the box's language server says of a place the pointer rests on (line and character from 0); null for a file nothing can be asked about. */
  onHover: ((line: number, character: number) => Promise<HoverAnswer>) | null;
  /** Asked to go where a symbol is defined: by a Cmd-click (Ctrl elsewhere) on it, with the place alone, or from the hover card, with the place the box already named. Null for a file nothing can be asked about. */
  onDefine: ((place: NasCodePosition, known?: NasCodeTarget) => void) | null;
  /** The file's language on the box and its server there, said at the end of the status line; null when the box has no server for the file. */
  server: { name: string; state: "idle" | "starting" | "ready" | "failed"; reason?: string } | null;
  handle: Ref<EditorHandle>;
};

/** What the status line's language says on hover of its server on the box. */
const SERVER_WORDS: Record<NonNullable<EditorProps["server"]>["state"], (name: string, reason?: string) => string> = {
  idle: (name) => `${name} language server starts when asked`,
  starting: (name) => `${name} language server is starting`,
  ready: (name) => `${name} language server is ready`,
  failed: (name, reason) => `${name} language server failed${reason === undefined ? "" : `: ${reason}`}`,
};

const PROSE = new Set(["", "md", "markdown", "txt", "text", "rst", "csv", "tsv", "log"]);

/** The leading columns of a line, tabs counted at the tab size. */
function indentColumns(text: string, tab: number): number {
  let columns = 0;
  for (const char of text) {
    if (char === " ") {
      columns += 1;
    } else if (char === "\t") {
      columns += tab - (columns % tab);
    } else {
      break;
    }
  }
  return columns;
}

/** A hairline at every indent step of every visible line, drawn as a line background so it costs one decoration per line and nothing for the lines that are off screen. */
const indentGuides = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = this.build(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = this.build(update.view);
      }
    }
    build(view: EditorView): DecorationSet {
      const unit = getIndentUnit(view.state);
      const marks = [];
      for (const { from, to } of view.visibleRanges) {
        for (let at = from; at <= to; ) {
          const line = view.state.doc.lineAt(at);
          const columns = indentColumns(line.text, view.state.tabSize);
          if (columns >= unit) {
            marks.push(Decoration.line({ attributes: { class: "cm-guided", style: `--guide:${unit}ch;--guides:${Math.floor(columns / unit) * unit}ch` } }).range(line.from));
          }
          at = line.to + 1;
        }
      }
      return Decoration.set(marks);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

/** Where a reveal puts the selection: from its start line and column through the end of its `endLine`, or just a cursor at the start when it names no range. */
export function revealRange(doc: Text, reveal: Pick<Reveal, "line" | "col" | "endLine">): { anchor: number; head: number } {
  const clamp = (line: number) => doc.line(Math.min(Math.max(line, 1), doc.lines));
  const first = clamp(reveal.line);
  const anchor = Math.min(first.from + reveal.col - 1, first.to);
  return { anchor, head: reveal.endLine === undefined || reveal.endLine <= reveal.line ? anchor : clamp(reveal.endLine).to };
}

/** What the status line says of the cursor. */
type Place = { line: number; col: number; selected: number; carets: number; lines: number };

function placeOf(state: EditorState): Place {
  const head = state.selection.main.head;
  const line = state.doc.lineAt(head);
  return { line: line.number, col: head - line.from + 1, selected: state.selection.ranges.reduce((total, range) => total + range.to - range.from, 0), carets: state.selection.ranges.length, lines: state.doc.lines };
}

/**
 * CodeMirror 6 as one code editor for the whole IDE tab, loaded on demand with only the grammar the file needs. Switching files swaps the editor's state, so each file keeps its unsaved text, undo history and cursor while the tab lives.
 * It has find and replace (Cmd-F), go to line (Ctrl-G, or press the line and column in the status line), multiple cursors (Alt-click, Cmd-D for the next match, Alt-Cmd-arrows), bracket matching and closing, folding and indent guides.
 * Saving is the app's Save (Cmd-S). The status line under it names the cursor, the language and whether lines wrap.
 */
/**
 * Which editor made each held state. A state's extensions call back into the editor that made it, so one left behind by an editor that has gone (its file's view gave way to another kind of view)
 * is adopted by the next editor instead of shown as it is: otherwise its gutter presses, dirty marks and language would go to nothing.
 */
const makers = new WeakMap<EditorState, object>();

export default function Editor({ path, text, ext, held, unsaved, base, readOnly, compare, viewState, reveal, onDirty, onEdit, onBlur, onView, hunks, onPeek, onHover, onDefine, server, handle }: EditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const baseDoc = useRef(Text.of(base.split("\n")));
  const latest = useRef({ onDirty, onEdit, onBlur, onView, onPeek, onHover, onDefine });
  latest.current = { onDirty, onEdit, onBlur, onView, onPeek, onHover, onDefine };
  // The hover tooltip's element is the editor's; what is in it is drawn from here, inside the app's tree.
  const [card, setCard] = useState<HoverCard | null>(null);
  const shown = useRef(path);
  const restore = useRef(viewState);
  const [place, setPlace] = useState<Place | null>(null);
  const [wrapped, setWrapped] = useState<boolean | null>(null);
  const wrap = wrapped ?? PROSE.has(ext);
  const parts = useRef({ language: new Compartment(), editable: new Compartment(), wrap: new Compartment(), diff: new Compartment() });

  useImperativeHandle(handle, () => ({
    text: () => view.current?.state.doc.toString() ?? text,
    replace: (next) => view.current?.dispatch({ changes: { from: 0, to: view.current.state.doc.length, insert: next } }),
    replaceLines: (from, count, insert) => {
      const editor = view.current;
      if (editor === null) {
        return;
      }
      const doc = editor.state.doc;
      const text = insert.join("\n");
      if (from > doc.lines) {
        // Past the last line: the new lines follow it.
        editor.dispatch({ changes: { from: doc.length, insert: `${doc.line(doc.lines).length === 0 ? "" : "\n"}${text}` }, userEvent: "input.revert" });
        return;
      }
      const start = doc.line(from).from;
      const last = count === 0 ? null : doc.line(Math.min(from + count - 1, doc.lines));
      // Whole lines go with their line break: the one after them, or the one before when they end the file.
      const end = last === null ? start : last.number < doc.lines ? last.to + 1 : last.to;
      const tail = last !== null && last.number === doc.lines;
      editor.dispatch({ changes: { from: tail && insert.length === 0 && start > 0 ? start - 1 : start, to: end, insert: insert.length === 0 ? "" : tail ? text : `${text}\n` }, userEvent: "input.revert" });
    },
    focus: () => view.current?.focus(),
    goToLine: () => view.current !== null && (view.current.focus(), void gotoLine(view.current)),
    toggleWrap: () => setWrapped(!wrap),
    wrapped: () => wrap,
  }));

  const fresh = (doc: string): EditorState => EditorState.create({ doc, extensions: extensionsOf() });

  const extensionsOf = (): Extension => [
    editorTheme,
    syntaxTheme,
    foldGutter({ markerDOM: (open) => Object.assign(document.createElement("span"), { textContent: open ? "▾" : "▸", className: "cm-fold-mark" }) }),
    gitGutter((hunk, at, now, selection) => latest.current.onPeek(hunk, at, now, selection)),
    codeHover((line, character) => latest.current.onHover?.(line, character) ?? Promise.resolve(null), () => latest.current.onHover != null, setCard),
    definitionClick((place, known) => latest.current.onDefine?.(place, known), () => latest.current.onDefine !== null),
    lineNumbers(),
    highlightActiveLineGutter(),
    drawSelection(),
    dropCursor(),
    EditorState.allowMultipleSelections.of(true),
    // Alt drags a rectangle; Alt with Cmd (Ctrl elsewhere) is left to the click that adds a cursor, which a plain Cmd-click on a symbol no longer is where it goes to the definition.
    rectangularSelection({ eventFilter: (event) => event.altKey && !event.metaKey && !event.ctrlKey && event.button === 0 }),
    crosshairCursor(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    bracketMatching(),
    closeBrackets(),
    indentOnInput(),
    indentGuides,
    history(),
    completion({ path, ext, others: () => [...held].filter(([other]) => other !== path).map(([, state]) => state), list: listFolder }),
    selectionLink(path),
    search({ top: true }),
    keymap.of([
      { key: "Ctrl-g", run: gotoLine },
      indentWithTab,
      ...closeBracketsKeymap,
      ...defaultKeymap.filter((binding) => binding.key !== "Mod-[" && binding.key !== "Mod-]"),
      ...historyKeymap,
      ...searchKeymap,
      ...foldKeymap,
    ]),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) {
        latest.current.onDirty(!update.state.doc.eq(baseDoc.current));
        if (update.transactions.some((transaction) => transaction.annotation(Transaction.userEvent) !== undefined)) {
          latest.current.onEdit();
        }
      }
      if (update.selectionSet || update.docChanged) {
        setPlace(placeOf(update.state));
      }
      if (update.selectionSet) {
        const head = update.state.selection.main.head;
        const line = update.state.doc.lineAt(head);
        latest.current.onView({ cursor: { line: line.number, col: head - line.from + 1 } });
      }
    }),
    EditorView.domEventHandlers({ blur: () => (latest.current.onBlur(), false) }),
    parts.current.language.of([]),
    parts.current.editable.of([]),
    parts.current.wrap.of([]),
    parts.current.diff.of([]),
  ];

  /** A held state made by an editor that has since gone, made this editor's: its text, selection and undo history under this editor's own extensions. */
  const adopted = (kept: EditorState): EditorState => EditorState.fromJSON(kept.toJSON({ history: historyField }), { extensions: extensionsOf() }, { history: historyField });

  const settle = (view: EditorView) => {
    const live = view;
    void languageFor(ext).then((language) => {
      if (view === live && shown.current === path) {
        live.dispatch({ effects: parts.current.language.reconfigure(language ?? []) });
      }
    });
  };

  useLayoutEffect(() => {
    const keep = held.get(path);
    const kept = keep !== undefined && (unsaved || keep.doc.toString() === text) ? keep : undefined;
    const state = kept === undefined ? fresh(text) : makers.get(kept) === latest ? kept : adopted(kept);
    const element = host.current!;
    const editor = new EditorView({ state, parent: element });
    view.current = editor;
    shown.current = path;
    setPlace(placeOf(editor.state));
    const saved = restore.current;
    restore.current = undefined;
    if (saved?.cursor !== undefined && keep === undefined) {
      const line = editor.state.doc.line(Math.min(saved.cursor.line, editor.state.doc.lines));
      editor.dispatch({ selection: { anchor: Math.min(line.from + saved.cursor.col - 1, line.to) } });
    }
    if (saved?.scroll !== undefined && keep === undefined) {
      editor.scrollDOM.scrollTop = saved.scroll.y;
    }
    const onScroll = () => latest.current.onView({ scroll: { x: editor.scrollDOM.scrollLeft, y: editor.scrollDOM.scrollTop } });
    editor.scrollDOM.addEventListener("scroll", onScroll, { passive: true });
    latest.current.onDirty(!editor.state.doc.eq(baseDoc.current));
    return () => {
      editor.scrollDOM.removeEventListener("scroll", onScroll);
      held.set(path, editor.state);
      makers.set(editor.state, latest);
      editor.destroy();
      view.current = null;
    };
    // The view is made again for each file; its text is carried in `held`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  useEffect(() => {
    const editor = view.current;
    if (editor !== null) {
      settle(editor);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ext]);

  useEffect(() => {
    view.current?.dispatch({ effects: setHunks.of(hunks) });
  }, [path, hunks]);

  useEffect(() => {
    view.current?.dispatch({
      effects: [
        parts.current.editable.reconfigure([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
        parts.current.wrap.reconfigure(wrap ? EditorView.lineWrapping : []),
        parts.current.diff.reconfigure(compare === null ? [] : [unifiedMergeView({ original: compare, mergeControls: false, highlightChanges: true, gutter: true, syntaxHighlightDeletions: true })]),
      ],
    });
  }, [path, readOnly, wrap, compare]);

  useEffect(() => {
    baseDoc.current = Text.of(base.split("\n"));
    if (view.current !== null) {
      latest.current.onDirty(!view.current.state.doc.eq(baseDoc.current));
    }
  }, [base, path]);

  useEffect(() => {
    const editor = view.current;
    if (reveal !== null && reveal.path === path && editor !== null) {
      const { anchor, head } = revealRange(editor.state.doc, reveal);
      editor.dispatch({ selection: { anchor, head }, effects: EditorView.scrollIntoView(anchor, { y: "center" }) });
      editor.focus();
    }
  }, [reveal, path]);

  useMenuAction("find.open", () => {
    const editor = view.current;
    if (editor !== null) {
      editor.focus();
      openSearchPanel(editor);
    }
  });

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={host} className="min-h-0 flex-1" data-selectable data-testid="file-editor" />
      {card === null
        ? null
        : createPortal(<HoverCardView contents={card.contents} ext={ext} trouble={card.trouble} path={path} definition={onDefine === null ? null : card.definition} onGo={(target) => onDefine?.(target.range.start, target)} />, card.dom)}
      <footer className="@container flex h-7 flex-none items-center gap-4 overflow-hidden whitespace-nowrap border-t border-rule px-4 text-[11.5px] text-ink-faint">
        <button type="button" onClick={() => view.current !== null && (view.current.focus(), gotoLine(view.current))} className="ui-trans flex-none font-numeric hover:text-ink-muted focus-visible:text-ink-muted" aria-label="Go to line">
          {place === null ? "" : `Ln ${place.line}, Col ${place.col}`}
        </button>
        {place === null || place.selected === 0 ? null : <span className="flex-none font-numeric @max-[26rem]:hidden">{place.selected} selected</span>}
        {place === null || place.carets < 2 ? null : <span className="flex-none font-numeric @max-[26rem]:hidden">{place.carets} cursors</span>}
        <span className="min-w-0 flex-1" />
        {place === null ? null : <span className="flex-none font-numeric @max-[20rem]:hidden">{place.lines.toLocaleString()} lines</span>}
        <button type="button" aria-pressed={wrap} onClick={() => setWrapped(!wrap)} className="ui-trans flex-none hover:text-ink-muted focus-visible:text-ink-muted aria-pressed:text-ink-muted @max-[14rem]:hidden">
          Wrap
        </button>
        {server === null ? (
          <span className="flex-none">{languageLabel(ext)}</span>
        ) : (
          <span className="flex flex-none items-center gap-1.5" data-language-server={server.state} title={SERVER_WORDS[server.state](server.name, server.reason)}>
            {server.state === "starting" || server.state === "failed" ? <span aria-hidden className={`size-1.5 rounded-full ${server.state === "failed" ? "bg-clay" : "bg-ink-faint motion-safe:animate-pulse"}`} /> : null}
            {server.name}
          </span>
        )}
      </footer>
    </div>
  );
}
