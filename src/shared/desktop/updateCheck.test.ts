import { describe, expect, it, vi } from "vitest";
import type { ToastInput } from "../../contexts/toasts";
import { runUpdateCheck, type FoundUpdate, type UpdateDeps } from "./updateCheck";

function deps(found: FoundUpdate | null | Error) {
  const toasts: ToastInput[] = [];
  const relaunch = vi.fn(async () => undefined);
  const api: UpdateDeps = {
    check: async () => {
      if (found instanceof Error) {
        throw found;
      }
      return found;
    },
    relaunch,
    toast: (input) => void toasts.push(input),
    log: () => undefined,
  };
  return { api, toasts, relaunch };
}

describe("runUpdateCheck", () => {
  it("says it is up to date when asked from the menu, and stays quiet in the background", async () => {
    const menu = deps(null);
    await runUpdateCheck(true, menu.api);
    expect(menu.toasts.map((t) => t.title)).toEqual(["Dadi is up to date"]);
    const background = deps(null);
    await runUpdateCheck(false, background.api);
    expect(background.toasts).toEqual([]);
  });

  it("shows the updater's own error instead of doing nothing", async () => {
    const failing = deps(new Error("signature verification failed"));
    await expect(runUpdateCheck(true, failing.api)).rejects.toThrow("signature");
    expect(failing.toasts).toHaveLength(1);
    expect(failing.toasts[0]).toMatchObject({ tone: "error", body: "signature verification failed" });
  });

  it("a menu check installs and restarts", async () => {
    const install = vi.fn(async () => undefined);
    const run = deps({ version: "0.0.297", downloadAndInstall: install });
    await runUpdateCheck(true, run.api);
    expect(install).toHaveBeenCalled();
    expect(run.relaunch).toHaveBeenCalled();
  });

  it("a background check installs, offers Restart and never restarts by itself", async () => {
    const install = vi.fn(async () => undefined);
    const run = deps({ version: "0.0.297", downloadAndInstall: install });
    await runUpdateCheck(false, run.api);
    expect(install).toHaveBeenCalled();
    expect(run.relaunch).not.toHaveBeenCalled();
    const ready = run.toasts[run.toasts.length - 1]!;
    expect(ready.persistent).toBe(true);
    ready.action!.run();
    expect(run.relaunch).toHaveBeenCalled();
  });
});
