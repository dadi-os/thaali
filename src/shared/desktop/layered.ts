import { logLine } from "../lib/log";
import { layeringInstall, layeringTransparent } from "./browser";
import { detectDesktopOs } from "./os";
import { isTauriRuntime } from "./runtime";

const KEY = "thaali.layered";

let active = false;
let transparent = false;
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

/** Whether the app's webview is truly see-through (stock CEF allowed it), so the page shows through it and no mask is used. False means the mask path. */
export function layeredTransparent(): boolean {
  return transparent;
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
    transparent = await tryTransparent();
    active = true;
    logLine("info", "layered page on", "tab_timing");
    listeners.forEach((listener) => listener());
  } catch (error) {
    logLine("warn", `layered page not started: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

/** Empties the screen for a moment (the native side puts a black scrim under it), asks for a see-through webview, and keeps the answer. Whether it took is in the log as `layered_transparent`. */
async function tryTransparent(): Promise<boolean> {
  const root = document.documentElement;
  root.setAttribute("data-layered-probe", "");
  try {
    await nextFrame();
    const report = await layeringTransparent();
    if (report.ok) {
      root.setAttribute("data-layered", "transparent");
    }
    return report.ok;
  } catch (error) {
    logLine("warn", `layered_transparent ok=false (${error instanceof Error ? error.message : String(error)}): the mask path stays in use`, "layered_transparent");
    return false;
  } finally {
    root.removeAttribute("data-layered-probe");
  }
}
