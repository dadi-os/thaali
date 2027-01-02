import { undoLast } from "../../../contexts/undo";
import { noteKeyReleased, UNDO_CHORD } from "../../../shared/desktop/menu";

/** The combinations that are the browser's and not the page's, pressed while a page has focus. The same list is `PAGE_CHORDS` in `browser.rs`. */
export const PAGE_CHORDS = [
  "mod+l", "mod+t", "mod+w", "mod+r", "mod+f", "mod+[", "mod+]", "mod+d", "mod+p", "mod+shift+t", "mod+shift+w", "mod+alt+w", "mod+shift+c", "mod+shift+l", "mod+shift+f", "mod+shift+p", "mod+\\", "mod+=", "mod+-", "mod+0",
  "mod+1", "mod+2", "mod+3", "mod+4", "mod+5", "mod+6", "mod+7", "mod+8", "mod+9", "ctrl+tab", "ctrl+shift+tab",
  // A composed tab's panes: fill the view with one, and move the focus between them.
  "mod+alt+enter", "mod+alt+arrowleft", "mod+alt+arrowright", "mod+alt+arrowup", "mod+alt+arrowdown",
];

/** What a page or an overlay sends when the key of a chord it sent comes up: the press is over (`noteKeyReleased`). */
export const KEY_UP = "up";

/**
 * Runs a browser chord pressed while a page had focus as a press in the app's own window, so the shortcuts bound with `useShortcut` stay the only table.
 * The page side swallows only these combinations; the modifiers here are the ones `matchesShortcut` reads.
 */
export function replayPageKey(combo: string): void {
  // A page hands Cmd+Z back once it has had it; replayed as a key it would run Edit ▸ Undo, which asks the page again.
  if (combo === UNDO_CHORD) {
    void undoLast();
    return;
  }
  if (combo === KEY_UP) {
    noteKeyReleased();
    return;
  }
  const mac = navigator.platform.startsWith("Mac");
  const parts = combo.split("+");
  const mod = parts.includes("mod");
  const ctrl = parts.includes("ctrl");
  const key = parts[parts.length - 1] === "tab" ? "Tab" : parts[parts.length - 1]!;
  window.dispatchEvent(new KeyboardEvent("keydown", { key, metaKey: mac && mod, ctrlKey: mac ? ctrl : mod || ctrl, shiftKey: parts.includes("shift"), altKey: parts.includes("alt"), cancelable: true }));
}
