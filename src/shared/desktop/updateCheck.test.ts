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
  it("says it is up to date", async () => {
    const run = deps(null);
    await runUpdateCheck(run.api);
    expect(run.toasts.map((toast) => toast.title)).toEqual(["Dadi is up to date"]);
    expect(run.relaunch).not.toHaveBeenCalled();
  });

  it("shows the updater's own error instead of doing nothing", async () => {
    const failing = deps(new Error("signature verification failed"));
    await expect(runUpdateCheck(failing.api)).rejects.toThrow("signature");
    expect(failing.toasts).toHaveLength(1);
    expect(failing.toasts[0]).toMatchObject({ tone: "error", body: "signature verification failed" });
  });

  it("installs and restarts when an update is found, and says so", async () => {
    const install = vi.fn(async () => undefined);
    const run = deps({ version: "0.0.297", downloadAndInstall: install });
    await runUpdateCheck(run.api);
    expect(run.toasts[0]!.title).toBe("Updating to 0.0.297");
    expect(install).toHaveBeenCalled();
    expect(run.relaunch).toHaveBeenCalled();
  });
});

describe("the updater never runs on its own", () => {
  it("reports a failed install and does not restart", async () => {
    const run = deps({ version: "0.0.297", downloadAndInstall: async () => Promise.reject(new Error("download failed")) });
    await expect(runUpdateCheck(run.api)).rejects.toThrow("download failed");
    expect(run.relaunch).not.toHaveBeenCalled();
    expect(run.toasts[run.toasts.length - 1]).toMatchObject({ tone: "error", body: "download failed" });
  });

  it("only the click-driven hook touches the updater plugin", () => {
    const files = import.meta.glob("/src/**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    const users = Object.entries(files)
      .filter(([path, source]) => !path.endsWith(".test.ts") && /plugin-updater/.test(source))
      .map(([path]) => path);
    expect(users).toEqual(["/src/shared/desktop/useDesktopUpdate.ts"]);
  });
});
