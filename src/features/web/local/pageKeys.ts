/** The combinations that are the browser's and not the page's, pressed while a page has focus. The same list is `PAGE_CHORDS` in `browser.rs`. */
export const PAGE_CHORDS = [
  "mod+l", "mod+t", "mod+w", "mod+r", "mod+f", "mod+[", "mod+]", "mod+d", "mod+p", "mod+shift+t", "mod+shift+c", "mod+shift+l", "mod+shift+f", "mod+\\", "mod+=", "mod+-", "mod+0",
  "mod+1", "mod+2", "mod+3", "mod+4", "mod+5", "mod+6", "mod+7", "mod+8", "mod+9", "ctrl+tab", "ctrl+shift+tab",
];

/**
 * Runs a browser chord pressed while a page had focus as a press in the app's own window, so the shortcuts bound with `useShortcut` stay the only table.
 * The page side swallows only these combinations; the modifiers here are the ones `matchesShortcut` reads.
 */
export function replayPageKey(combo: string): void {
  const mac = navigator.platform.startsWith("Mac");
  const parts = combo.split("+");
  const mod = parts.includes("mod");
  const ctrl = parts.includes("ctrl");
  const key = parts[parts.length - 1] === "tab" ? "Tab" : parts[parts.length - 1]!;
  window.dispatchEvent(new KeyboardEvent("keydown", { key, metaKey: mac && mod, ctrlKey: mac ? ctrl : mod || ctrl, shiftKey: parts.includes("shift"), cancelable: true }));
}
