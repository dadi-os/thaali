import { setLogSink } from "../lib/log";
import { isTauriRuntime } from "./runtime";

/** Makes the desktop app write what the UI logs (viewer connects, tab switches, flash causes) to `thaali.log`. A line that cannot be sent is dropped: logging never breaks the app. */
export function installUiLog(): void {
  if (!isTauriRuntime()) {
    return;
  }
  setLogSink((level, msg, code) => {
    void import("@tauri-apps/api/core").then(({ invoke }) => invoke("ui_log", { level, msg, code: code ?? null })).catch(() => undefined);
  });
}
