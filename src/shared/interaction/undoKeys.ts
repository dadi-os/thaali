import { useEffect } from "react";
import { actedSinceTyping, markTyped, undoLast } from "../../contexts/undo";
import { getOpenTab } from "../../contexts/webTab";
import { focusedPage, litPage } from "../../features/web/local/store";
import { browserEngine } from "../desktop/browser";
import { getPageLayers } from "../desktop/layers";
import { useMenuAction } from "../desktop/menu";
import { logLine } from "../lib/log";

/** Where Cmd+Z belongs to the thing typed in, not to the app: a text field, or an editable region. */
const TYPING = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/** CodeMirror keeps its own history, which the engine's text undo does not reach. Loaded on demand, as the editor is. */
async function undoInEditor(content: HTMLElement): Promise<void> {
  const [{ EditorView }, { undo }] = await Promise.all([import("@codemirror/view"), import("@codemirror/commands")]);
  const view = EditorView.findFromDOM(content);
  if (view !== null) {
    undo(view);
  }
}

/** The page the keyboard is in while the app's own document is without it: of the pages on screen the one whose view last took it, else the tab on show. */
function pageWithKeyboard(): string | null {
  const held = focusedPage();
  return held !== null && getPageLayers().some((layer) => layer.tab === held) ? held : getOpenTab();
}

/**
 * Edit ▸ Undo (Cmd+Z). On a Mac the menu owns the chord, so no document hears the key and this decides where it goes:
 * - a web page view holds the keyboard: the page is asked, and hands the key back when it has no use for it;
 * - a text field or editor of the app: its text undo (nothing in a terminal), unless something was done in the app since the last typing (a result dragged out of the bar while its field has focus, a link
 *   dropped into a draft), which is then what is taken back; a field with nothing typed to take back also leaves the chord to the app;
 * - anywhere else in the app: the newest reversible action (see contexts/undo.ts).
 */
function runUndo(): void {
  if (!document.hasFocus()) {
    const tab = pageWithKeyboard();
    if (tab !== null && litPage(tab) !== undefined) {
      void browserEngine()
        .control(tab, { op: "undo" })
        .catch((error: unknown) => logLine("error", `undo in page ${tab}: ${String(error)}`, "page_undo_failed"));
      return;
    }
  }
  const focused = document.activeElement;
  if (focused?.matches(".xterm-helper-textarea")) {
    return;
  }
  const editor = focused?.closest<HTMLElement>(".cm-content");
  if (focused?.closest(`${TYPING}, .cm-content`) && actedSinceTyping()) {
    void undoLast();
  } else if (editor) {
    void undoInEditor(editor);
  } else if (focused?.closest(TYPING) && document.queryCommandEnabled("undo")) {
    document.execCommand("undo");
  } else {
    void undoLast();
  }
}

/** Registers what the `edit.undo` menu item and its chord do. */
export function useUndoAction(): void {
  useEffect(() => {
    // Typing is an `input` in a field; the editor takes Enter, Backspace and a paste itself, so a key or a paste in a place that is typed in counts too.
    const typing = (event: Event) => {
      if (event instanceof KeyboardEvent && (event.metaKey || event.ctrlKey || event.key.length > 1 && event.key !== "Enter" && event.key !== "Backspace" && event.key !== "Delete")) {
        return;
      }
      if (event.type === "input" || (event.target as Element | null)?.closest?.(`${TYPING}, .cm-content`) != null) {
        markTyped();
      }
    };
    const kinds = ["input", "keydown", "paste", "cut"] as const;
    kinds.forEach((kind) => document.addEventListener(kind, typing, true));
    return () => kinds.forEach((kind) => document.removeEventListener(kind, typing, true));
  }, []);
  useMenuAction("edit.undo", runUndo);
}
