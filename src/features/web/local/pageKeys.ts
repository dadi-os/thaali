/**
 * Runs a browser chord pressed while a page had focus as a press in the app's own window, so the shortcuts bound with `useShortcut` stay the only table.
 * The page side swallows only `mod` plus a plain key; the modifier here is the one `matchesShortcut` reads.
 */
export function replayPageKey(key: string): void {
  const mac = navigator.platform.startsWith("Mac");
  window.dispatchEvent(new KeyboardEvent("keydown", { key, metaKey: mac, ctrlKey: !mac, cancelable: true }));
}
