import { useEffect, useState } from "react";
import { pushToast } from "../../contexts/toasts";
import { clearWarning, setWarning } from "../../contexts/health";
import { checkForUpdates, listenUpdate, updateStatus, updateLight, type UpdatePhase } from "./shell";
import { isTauriRuntime } from "./runtime";
import { logLine } from "../lib/log";

/**
 * Where the desktop update stands, for the page to show (the banner's Update button). The check, download and install run in Rust and start only from a click,
 * the native menu, or the recovery panel; this hook only listens (so a reloaded page picks up an update that is already running) and shows nothing of its own:
 * {@link useUpdateLight} keeps the one warning light, however many places read the phase.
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
    check: () => void checkForUpdates(trigger).catch(couldNotCheck),
  };
}

let lightUsers = 0;
let stopLights: (() => void) | undefined;

/**
 * Keeps the update's warning light true: lit while an update downloads, installs or has failed. Mount it at the app level; a
 * second mounted copy shares the one listener.
 */
export function useUpdateLight(): void {
  useEffect(() => {
    if (!isTauriRuntime()) {
      return undefined;
    }
    lightUsers += 1;
    if (lightUsers === 1) {
      let gone = false;
      const retry = () => void checkForUpdates("light").catch(couldNotCheck);
      void listenUpdate((next) => {
        const light = updateLight(next, retry);
        if (light === null) {
          clearWarning("desktop_update");
        } else {
          setWarning(light);
        }
      }).then((unlisten) => (gone ? unlisten() : (stopLights = unlisten)));
      stopLights = () => {
        gone = true;
      };
    }
    return () => {
      lightUsers -= 1;
      if (lightUsers === 0) {
        stopLights?.();
        stopLights = undefined;
      }
    };
  }, []);
}

/** A check Ankur asked for that could not start. */
function couldNotCheck(error: unknown): void {
  pushToast({ key: "desktop_update", tone: "error", title: "Could not check for updates", body: String(error) });
}
