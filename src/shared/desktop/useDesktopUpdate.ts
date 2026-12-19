import { useEffect, useState } from "react";
import { pushToast } from "../../contexts/toasts";
import { checkForUpdates, listenUpdate, updateStatus, updateWords, type UpdatePhase } from "./shell";
import { isTauriRuntime } from "./runtime";
import { logLine } from "../lib/log";

/**
 * Where the desktop update stands, for the page to show (the banner's Update button, a toast with the result). The check, download and install
 * run in Rust and start only from a click, the native menu, or the recovery panel; this hook only listens, so a reloaded page picks up
 * an update that is already running.
 */
export function useDesktopUpdate(): { phase: UpdatePhase; check: () => void } {
  const [phase, setPhase] = useState<UpdatePhase>({ phase: "idle" });
  useEffect(() => {
    if (!isTauriRuntime()) {
      return undefined;
    }
    let stop: (() => void) | undefined;
    let gone = false;
    const show = (next: UpdatePhase) => {
      setPhase(next);
      const words = updateWords(next);
      if (words !== null) {
        pushToast({ key: "desktop_update", ...words });
      }
    };
    void listenUpdate(show).then((unlisten) => (gone ? unlisten() : (stop = unlisten)));
    void updateStatus().then(setPhase, (error: unknown) => logLine("error", `update status unreadable: ${String(error)}`, "update_status_failed"));
    return () => {
      gone = true;
      stop?.();
    };
  }, []);
  return {
    phase,
    check: () => void checkForUpdates().catch((error: unknown) => pushToast({ key: "desktop_update", tone: "error", title: "Could not check for updates", body: String(error) })),
  };
}
