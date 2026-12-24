/**
 * The shell actions that also live in the native menu and the recovery panel (`src-tauri/src/shell.rs`): update, disconnect, reload,
 * logs. They run in Rust, so they work whatever state the page is in; this is only how the page asks for them and reads the update's progress.
 */

import { isTauriRuntime } from "./runtime";
import type { Warning } from "../../contexts/health";

/** Where an update check stands, as Rust reports it (`shell-update`). */
export type UpdatePhase =
  | { phase: "idle" }
  | { phase: "checking" }
  | { phase: "up_to_date"; version: string }
  | { phase: "downloading"; version: string; percent: number | null }
  | { phase: "installing"; version: string }
  | { phase: "failed"; reason: string };

async function invokeShell<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauriRuntime()) {
    throw new Error("Updates and the shell actions need the desktop app.");
  }
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(command, args);
}

/** Starts an update check; a newer signed release is downloaded, installed and restarted into. Progress arrives as {@link UpdatePhase}. */
export function checkForUpdates(trigger: string): Promise<void> {
  return invokeShell("shell_update_check", { trigger });
}

/** Where the update stands now. */
export function updateStatus(): Promise<UpdatePhase> {
  return invokeShell("shell_update_status");
}

/** Reloads the app's own page. */
export function reloadApp(): Promise<void> {
  return invokeShell("shell_reload");
}

/** Listens for update progress. Returns the stop function. */
export async function listenUpdate(listener: (phase: UpdatePhase) => void): Promise<() => void> {
  if (!isTauriRuntime()) {
    return () => undefined;
  }
  const { listen } = await import("@tauri-apps/api/event");
  return listen<UpdatePhase>("shell-update", (event) => listener(event.payload));
}

/** The warning light an update phase shows, or null for the phases with nothing to show: a check that found nothing says nothing. `retry` checks again. */
export function updateLight(phase: UpdatePhase, retry: () => void): Warning | null {
  const light = { key: "desktop_update", module: "system" as const };
  switch (phase.phase) {
    case "downloading":
      return { ...light, tone: "info", label: phase.percent === null ? "Updating" : `Updating ${Math.round(phase.percent)}%`, detail: `Downloading ${phase.version}. Dadi restarts when it is installed.` };
    case "installing":
      return { ...light, tone: "info", label: "Installing", detail: `Installing ${phase.version}. Dadi restarts in a moment.` };
    case "failed":
      return { ...light, tone: "error", label: "Update failed", detail: phase.reason, action: { label: "Try again", run: retry } };
    case "idle":
    case "checking":
    case "up_to_date":
      return null;
  }
}
