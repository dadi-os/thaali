import { useEffect, useImperativeHandle, useRef, type Ref } from "react";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, foldGutter, foldKeymap, indentOnInput } from "@codemirror/language";
import { unifiedMergeView } from "@codemirror/merge";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { EditorState, Text, type Extension } from "@codemirror/state";
import { drawSelection, EditorView, highlightActiveLine, keymap, lineNumbers } from "@codemirror/view";
import type { NasWebViewState } from "../../../../types/nas";
import { languageFor } from "./languages";
import { editorTheme, syntaxTheme } from "./theme";

/** What the tab asks of the editor. */
export type EditorHandle = {
  /** The buffer as it stands. */
  text: () => string;
  /** Replaces the whole buffer, keeping the scroll position. */
  replace: (text: string) => void;
  focus: () => void;
};

/** Props of {@link Editor}. */
export type EditorProps = {
  /** The text the buffer opens with. Later changes to the file arrive through the handle's `replace`. */
  text: string;
  /** The version the box holds: the buffer is dirty exactly while it differs from this. */
  base: string;
  /** The file's extension, which picks the grammar. */
  ext: string;
  readOnly: boolean;
  /** The old side of a diff; the buffer is then drawn as the edits over it. */
  compare: string | null;
  /** Where the view was left: restored when the editor opens. */
  viewState: NasWebViewState | undefined;
  onDirty: (dirty: boolean) => void;
  onSave: () => void;
  /** The scroll or cursor moved; the caller debounces what it persists. */
  onView: (state: Pick<NasWebViewState, "scroll" | "cursor">) => void;
  handle: Ref<EditorHandle>;
};

const PROSE = new Set(["", "md", "markdown", "txt", "text", "rst", "csv", "tsv"]);

/** CodeMirror 6 over one file's text, loaded on demand with only the grammar the file needs. Edits, find (Cmd-F), fold and undo are the editor's own; Cmd-S asks the caller to save. */
export default function Editor({ text, base, ext, readOnly, compare, viewState, onDirty, onSave, onView, handle }: EditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const baseDoc = useRef(Text.of(base.split("\n")));
  const latest = useRef({ onDirty, onSave, onView });
  latest.current = { onDirty, onSave, onView };
  const kept = useRef<string | null>(null);
  const restore = useRef(viewState);

  useImperativeHandle(handle, () => ({
    text: () => view.current?.state.doc.toString() ?? kept.current ?? text,
    replace: (next) => {
      if (view.current === null) {
        kept.current = next;
      } else {
        view.current.dispatch({ changes: { from: 0, to: view.current.state.doc.length, insert: next } });
      }
    },
    focus: () => view.current?.focus(),
  }));

  useEffect(() => {
    baseDoc.current = Text.of(base.split("\n"));
    if (view.current !== null) {
      latest.current.onDirty(!view.current.state.doc.eq(baseDoc.current));
    }
  }, [base]);

  useEffect(() => {
    let disposed = false;
    let editor: EditorView | null = null;
    void languageFor(ext).then((language) => {
      if (disposed || host.current === null) {
        return;
      }
      const extensions: Extension[] = [
        editorTheme,
        syntaxTheme,
        lineNumbers(),
        foldGutter({ markerDOM: (open) => Object.assign(document.createElement("span"), { textContent: open ? "▾" : "▸", className: "cm-fold-mark" }) }),
        drawSelection(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        bracketMatching(),
        indentOnInput(),
        history(),
        search({ top: true }),
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
        keymap.of([{ key: "Mod-s", preventDefault: true, run: () => (latest.current.onSave(), true) }, indentWithTab, ...defaultKeymap, ...historyKeymap, ...searchKeymap, ...foldKeymap]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            latest.current.onDirty(!update.state.doc.eq(baseDoc.current));
          }
          if (update.selectionSet) {
            const head = update.state.selection.main.head;
            const line = update.state.doc.lineAt(head);
            latest.current.onView({ cursor: { line: line.number, col: head - line.from + 1 } });
          }
        }),
        ...(PROSE.has(ext) ? [EditorView.lineWrapping] : []),
        ...(language === null ? [] : [language]),
        ...(compare === null ? [] : [unifiedMergeView({ original: compare, mergeControls: false, highlightChanges: true, gutter: true, syntaxHighlightDeletions: true })]),
      ];
      editor = new EditorView({ state: EditorState.create({ doc: kept.current ?? text, extensions }), parent: host.current });
      view.current = editor;
      const saved = restore.current;
      if (saved?.cursor !== undefined) {
        const line = editor.state.doc.line(Math.min(saved.cursor.line, editor.state.doc.lines));
        editor.dispatch({ selection: { anchor: Math.min(line.from + saved.cursor.col - 1, line.to) } });
      }
      if (saved?.scroll !== undefined) {
        editor.scrollDOM.scrollTop = saved.scroll.y;
      }
      restore.current = undefined;
      editor.scrollDOM.addEventListener("scroll", () => latest.current.onView({ scroll: { x: editor!.scrollDOM.scrollLeft, y: editor!.scrollDOM.scrollTop } }), { passive: true });
    });
    return () => {
      disposed = true;
      if (editor !== null) {
        kept.current = editor.state.doc.toString();
        restore.current = { scroll: { x: editor.scrollDOM.scrollLeft, y: editor.scrollDOM.scrollTop }, cursor: undefined };
        editor.destroy();
        view.current = null;
      }
    };
    // The view is rebuilt when how it is drawn changes; its text is carried across.
  }, [ext, readOnly, compare]);

  return <div ref={host} className="h-full min-h-0" data-selectable data-testid="file-editor" />;
}
