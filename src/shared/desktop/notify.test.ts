import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const plugin = vi.hoisted(() => ({
  isPermissionGranted: vi.fn(),
  requestPermission: vi.fn(),
  sendNotification: vi.fn(),
}));
vi.mock("./runtime", () => ({ isTauriRuntime: () => true }));
vi.mock("@tauri-apps/plugin-notification", () => plugin);

import { notifyAgentMessage, setNotificationsQuiet } from "./notify";

let focused = false;
beforeEach(() => {
  focused = false;
  vi.stubGlobal("document", { hasFocus: () => focused });
  plugin.isPermissionGranted.mockResolvedValue(true);
});
afterEach(() => {
  vi.unstubAllGlobals();
  Object.values(plugin).forEach((f) => f.mockReset());
});

describe("the native notification", () => {
  it("notifies once with the agent name and text while unfocused", async () => {
    await notifyAgentMessage("a:1", "Maya", "hello there");
    expect(plugin.sendNotification).toHaveBeenCalledExactlyOnceWith({ title: "Maya", body: "hello there" });
  });

  it("raises nothing while notifications are quiet (a tab is full screen), and does again after", async () => {
    setNotificationsQuiet(true);
    await notifyAgentMessage("q:1", "Maya", "hello");
    expect(plugin.sendNotification).not.toHaveBeenCalled();
    setNotificationsQuiet(false);
    await notifyAgentMessage("q:2", "Maya", "hello again");
    expect(plugin.sendNotification).toHaveBeenCalledExactlyOnceWith({ title: "Maya", body: "hello again" });
  });

  it("does not notify while focused", async () => {
    focused = true;
    await notifyAgentMessage("a:2", "Maya", "hi");
    expect(plugin.sendNotification).not.toHaveBeenCalled();
  });

  it("does not repeat a notification id", async () => {
    await notifyAgentMessage("a:3", "Maya", "hi");
    await notifyAgentMessage("a:3", "Maya", "hi");
    expect(plugin.sendNotification).toHaveBeenCalledTimes(1);
  });

  it("throws when permission is refused", async () => {
    plugin.isPermissionGranted.mockResolvedValue(false);
    plugin.requestPermission.mockResolvedValue("denied");
    await expect(notifyAgentMessage("a:4", "Maya", "hi")).rejects.toThrow(/permission/);
  });
});
