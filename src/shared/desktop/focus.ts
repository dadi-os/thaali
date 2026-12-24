/**
 * Whether dadi's window has the focus: what decides between a toast and a native notification. It asks the window, not the
 * document, because a native page view in the window takes the document's focus while Ankur is very much looking.
 */

import { isTauriRuntime } from "./runtime";

let focused = true;
let since = 0;
let watching = false;
const listeners = new Set<() => void>();

function set(next: boolean): void {
  if (next === focused) {
    return;
  }
  focused = next;
  since = next ? Date.now() : since;
  listeners.forEach((listener) => listener());
}

function watch(): void {
  if (watching || typeof window === "undefined") {
    return;
  }
  watching = true;
  if (!isTauriRuntime()) {
    window.addEventListener("focus", () => set(true));
    window.addEventListener("blur", () => set(false));
    return;
  }
  void import("@tauri-apps/api/window").then(async ({ getCurrentWindow }) => {
    const win = getCurrentWindow();
    await win.onFocusChanged(({ payload }) => set(payload));
    set(await win.isFocused());
  });
}

/** Whether the window is focused now. */
export function windowFocused(): boolean {
  watch();
  return focused;
}

/** When the window last got the focus back (ms since epoch); 0 while it has never lost it. A toast's time on screen starts no earlier. */
export function focusedSince(): number {
  return since;
}

/** Listens for the focus coming and going; returns the unsubscribe function. */
export function subscribeFocus(listener: () => void): () => void {
  watch();
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
