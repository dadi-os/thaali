import { useEffect } from "react";
import { undoLast } from "../../contexts/undo";

/** Where Cmd+Z belongs to the thing typed in, not to the app: a text field, or an editable region. */
const TYPING = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/** Whether a key event is the app's undo: Cmd or Ctrl with Z alone, not already taken (a terminal takes its keys) and not typed into a field. */
export function isUndoKey(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.repeat || event.shiftKey || event.altKey || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z") {
    return false;
  }
  return !(event.target instanceof Element && event.target.closest(TYPING) !== null);
}

/** Cmd+Z anywhere in the app takes back the newest reversible action (see contexts/undo.ts). */
export function useUndoKeys(): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isUndoKey(event)) {
        event.preventDefault();
        void undoLast();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
