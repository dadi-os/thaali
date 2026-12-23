import { useEffect, useState } from "react";
import { pushToast } from "../../contexts/toasts";
import { checkForUpdates, listenUpdate, updateStatus, updateWords, type UpdatePhase } from "./shell";
import { isTauriRuntime } from "./runtime";
import { logLine } from "../lib/log";

/**
 * Where the desktop update stands, for the page to show (the banner's Update button). The check, download and install run in Rust and start only from a click,
 * the native menu, or the recovery panel; this hook only listens (so a reloaded page picks up an update that is already running) and never shows a toast: the
 * result is told once, by {@link useUpdateToasts}, however many places read the phase.
 */
export function useDesktopUpdate(trigger = "banner"): { phase: UpdatePhase; check: () => void } {
  const [phase, setPhase] = useState<UpdatePhase>({ phase: "idle" });
  useEffect(() => {
    if (!isTauriRuntime()) {
      return undefined;
    }
    let stop: (() => void) | undefined;
    let gone = false;
    void listenUpdate(setPhase).then((unlisten) => (gone ? unlisten() : (stop = unlisten)));
    void updateStatus().then(setPhase, (error: unknown) => logLine("error", `update status unreadable: ${String(error)}`, "update_status_failed"));
    return () => {
      gone = true;
      stop?.();
    };
  }, []);
  return {
    phase,
    check: () => void checkForUpdates(trigger).catch((error: unknown) => pushToast({ key: "desktop_update", tone: "error", title: "Could not check for updates", body: String(error) })),
  };
}

let toastUsers = 0;
let stopToasts: (() => void) | undefined;

/**
 * Tells the result of an update check, once: a toast per phase that has words (checking is quiet; the menu's status line shows it). Mount it at the app level; a second
 * mounted copy shares the one listener, so the toast never doubles.
 */
export function useUpdateToasts(): void {
  useEffect(() => {
    if (!isTauriRuntime()) {
      return undefined;
    }
    toastUsers += 1;
    if (toastUsers === 1) {
      let gone = false;
      void listenUpdate((next) => {
        const words = updateWords(next);
        if (words !== null) {
          pushToast({ key: "desktop_update", ...words });
        }
      }).then((unlisten) => (gone ? unlisten() : (stopToasts = unlisten)));
      stopToasts = () => {
        gone = true;
      };
    }
    return () => {
      toastUsers -= 1;
      if (toastUsers === 0) {
        stopToasts?.();
        stopToasts = undefined;
      }
    };
  }, []);
}
