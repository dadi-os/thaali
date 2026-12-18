import { matchesShortcut } from "../../../shared/interaction/shortcuts";

/** The keys that, with the modifier, are the browser's and not the page's. The same list is `PAGE_CHORDS` in `browser.rs`. */
export const PAGE_CHORD_KEYS = ["l", "t", "w", "r", "f", "[", "]"];

/** The browser chord a key press is, if it is one. */
export function chordOf(event: KeyboardEvent): string | null {
  return PAGE_CHORD_KEYS.find((key) => matchesShortcut(event, `mod+${key}`)) ?? null;
}

/**
 * Runs a browser chord pressed while a page had focus as a press in the app's own window, so the shortcuts bound with `useShortcut` stay the only table.
 * The page side swallows only `mod` plus a plain key; the modifier here is the one `matchesShortcut` reads.
 */
export function replayPageKey(key: string): void {
  const mac = navigator.platform.startsWith("Mac");
  window.dispatchEvent(new KeyboardEvent("keydown", { key, metaKey: mac, ctrlKey: !mac, cancelable: true }));
}
