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
 * One update check. A menu check (`manual`) always answers: up to date, or installing and restarting into the new version. A
 * background check says nothing when there is nothing to do; when it finds an update it installs it and offers a Restart, never
 * restarting by itself. A failed check is a toast with the updater's own words, never a silent no-op.
 */
export async function runUpdateCheck(manual: boolean, deps: UpdateDeps): Promise<{ version: string | null }> {
  try {
    const update = await deps.check();
    if (update === null) {
      deps.log("info", "no desktop update available", "desktop_update_none");
      if (manual) {
        deps.toast({ key: "desktop_update", tone: "ok", title: "Dadi is up to date" });
      }
      return { version: null };
    }
    deps.log("info", `desktop update ${update.version} found; installing`, "desktop_update_install");
    if (manual) {
      deps.toast({ key: "desktop_update", tone: "info", title: `Updating to ${update.version}`, body: "Dadi restarts when it is installed." });
    }
    await update.downloadAndInstall();
    if (manual) {
      await deps.relaunch();
    } else {
      deps.toast({
        key: "desktop_update",
        tone: "ok",
        title: `Dadi ${update.version} is installed`,
        body: "Restart to use it.",
        action: { label: "Restart", run: () => void deps.relaunch() },
        persistent: true,
      });
    }
    return { version: update.version };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    deps.log("error", message, "desktop_update_failed");
    deps.toast({ key: "desktop_update_failed", tone: "error", title: "Could not check for updates", body: message });
    throw err;
  }
}
