import { undoLast } from "../../contexts/undo";
import { getOpenTab } from "../../contexts/webTab";
import { litPage } from "../../features/web/local/store";
import { browserEngine } from "../desktop/browser";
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

/**
 * Edit ▸ Undo (Cmd+Z). On a Mac the menu owns the chord, so no document hears the key and this decides where it goes:
 * - a web page view holds the keyboard: the page is asked, and hands the key back when it has no use for it;
 * - a text field or editor of the app: its text undo (nothing in a terminal);
 * - anywhere else in the app: the newest reversible action (see contexts/undo.ts).
 */
function runUndo(): void {
  if (!document.hasFocus()) {
    const tab = getOpenTab();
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
  if (editor) {
    void undoInEditor(editor);
  } else if (focused?.closest(TYPING)) {
    document.execCommand("undo");
  } else {
    void undoLast();
  }
}

/** Registers what the `edit.undo` menu item and its chord do. */
export function useUndoAction(): void {
  useMenuAction("edit.undo", runUndo);
}
