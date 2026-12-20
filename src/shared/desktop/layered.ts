import { logLine } from "../lib/log";
import { layeringInstall } from "./browser";
import { detectDesktopOs } from "./os";
import { isTauriRuntime } from "./runtime";

const KEY = "thaali.layered";

let active = false;
const listeners = new Set<() => void>();

/** Whether Help > Layered page (experimental) is on. It takes effect at the next launch, when the main webview is wrapped. */
export function layeredWanted(): boolean {
  return typeof localStorage !== "undefined" && localStorage.getItem(KEY) === "1";
}

/** Turns the layered page on or off for the next launch. Returns the new choice. */
export function toggleLayered(): boolean {
  const next = !layeredWanted();
  localStorage.setItem(KEY, next ? "1" : "0");
  return next;
}

/** Whether the layered page is running now: React draws menus, modals and toasts over the live page, and no overlay view or page stand-in is used. */
export function layeredActive(): boolean {
  return active;
}

/** Listens for the layered page starting; returns the unsubscribe function. */
export function subscribeLayered(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Starts the layered page when it is switched on and the platform has it (macOS). A failure leaves the overlay views in use and is logged. */
export async function startLayered(): Promise<void> {
  if (active || !layeredWanted() || !isTauriRuntime() || detectDesktopOs() !== "macos") {
    return;
  }
  try {
    await layeringInstall();
    active = true;
    logLine("info", "layered page on", "tab_timing");
    listeners.forEach((listener) => listener());
  } catch (error) {
    logLine("warn", `layered page not started: ${error instanceof Error ? error.message : String(error)}`);
  }
}
