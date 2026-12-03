import { useCallback, useEffect, useRef, useState } from "react";
import { isTauriRuntime } from "./runtime";
import { logLine } from "../lib/log";
import { pushToast } from "../../contexts/toasts";
import { runUpdateCheck, type FoundUpdate } from "./updateCheck";

/** The first background check, after launch settles, and how often it repeats. */
const FIRST_CHECK_MS = 15_000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

/** Desktop platforms that support Tauri's updater plugin. */
const DESKTOP_OS = new Set(["linux", "windows", "macos"]);

export type DesktopUpdateState = {
  /** True when a newer signed release is available. */
  available: boolean;
  /** Remote SemVer from latest.json when available. */
  version: string | null;
  /** True while check or downloadAndInstall is in flight. */
  installing: boolean;
  /** Last error from check or install, if any. */
  error: string | null;
  /**
   * Menu-driven check: probe for an update and install+relaunch when one
   * exists, saying so when there is none or the check fails. No-op in the browser and on unsupported hosts.
   */
  check: () => Promise<void>;
  /** Download, install, and relaunch. No-op when nothing is available. */
  install: () => Promise<void>;
};

type PendingUpdate = {
  version: string;
  downloadAndInstall: () => Promise<void>;
};

async function isDesktopUpdaterHost(): Promise<boolean> {
  if (!isTauriRuntime()) {
    return false;
  }
  const { type } = await import("@tauri-apps/plugin-os");
  return DESKTOP_OS.has(type());
}

/**
 * Desktop updater for the tray / app menu "Check for Updates…" action.
 * Also checks on its own after launch and every six hours; a check that finds an update installs it and offers a Restart.
 */
export function useDesktopUpdate(): DesktopUpdateState {
  const [pending, setPending] = useState<PendingUpdate | null>(null);
  const [installing, setInstalling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  const run = useCallback(async (manual: boolean) => {
    if (busy.current || !(await isDesktopUpdaterHost())) {
      return;
    }
    busy.current = true;
    setInstalling(manual);
    setError(null);
    try {
      const { check } = await import("@tauri-apps/plugin-updater");
      const { relaunch } = await import("@tauri-apps/plugin-process");
      const { version } = await runUpdateCheck(manual, {
        check: async (): Promise<FoundUpdate | null> => {
          const update = await check();
          if (update === null) {
            return null;
          }
          setPending({ version: update.version, downloadAndInstall: () => update.downloadAndInstall() });
          return { version: update.version, downloadAndInstall: () => update.downloadAndInstall() };
        },
        relaunch,
        toast: pushToast,
        log: logLine,
      });
      if (version === null) {
        setPending(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      busy.current = false;
      setInstalling(false);
    }
  }, []);

  const install = useCallback(async () => {
    if (!pending || busy.current) {
      return;
    }
    busy.current = true;
    setInstalling(true);
    setError(null);
    try {
      await pending.downloadAndInstall();
      const { relaunch } = await import("@tauri-apps/plugin-process");
      await relaunch();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      logLine("error", message, "desktop_update_failed");
      pushToast({ key: "desktop_update_failed", tone: "error", title: "Could not install the update", body: message });
    } finally {
      busy.current = false;
      setInstalling(false);
    }
  }, [pending]);

  const check = useCallback(() => run(true), [run]);

  // Checks on its own: a little after launch, then every few hours, so a release reaches this Mac without anyone asking.
  useEffect(() => {
    const first = window.setTimeout(() => void run(false).catch(() => undefined), FIRST_CHECK_MS);
    const every = window.setInterval(() => void run(false).catch(() => undefined), CHECK_EVERY_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(every);
    };
  }, [run]);

  return {
    available: pending != null,
    version: pending?.version ?? null,
    installing,
    error,
    check,
    install,
  };
}
