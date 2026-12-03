import type { ToastInput } from "../../contexts/toasts";

/** An update the updater found: its version, and a way to download, verify and install it. */
export type FoundUpdate = { version: string; downloadAndInstall: () => Promise<void> };

/** What a check needs from the platform. */
export type UpdateDeps = {
  /** Asks the release feed; null when this build is the newest. */
  check: () => Promise<FoundUpdate | null>;
  relaunch: () => Promise<void>;
  toast: (input: ToastInput) => void;
  log: (level: "info" | "error", msg: string, code: string) => void;
};

/**
 * One update check, only when Ankur asks for it from the menu or tray (nothing in the app checks, downloads or installs on its
 * own: a release is installed when he clicks). It always answers: up to date, or installing and restarting into the new version.
 * A failed check is a toast with the updater's own words, never a silent no-op.
 */
export async function runUpdateCheck(deps: UpdateDeps): Promise<{ version: string | null }> {
  try {
    const update = await deps.check();
    if (update === null) {
      deps.log("info", "no desktop update available", "desktop_update_none");
      deps.toast({ key: "desktop_update", tone: "ok", title: "Dadi is up to date" });
      return { version: null };
    }
    deps.log("info", `desktop update ${update.version} found; installing`, "desktop_update_install");
    deps.toast({ key: "desktop_update", tone: "info", title: `Updating to ${update.version}`, body: "Dadi restarts when it is installed." });
    await update.downloadAndInstall();
    await deps.relaunch();
    return { version: update.version };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    deps.log("error", message, "desktop_update_failed");
    deps.toast({ key: "desktop_update_failed", tone: "error", title: "Could not check for updates", body: message });
    throw err;
  }
}
