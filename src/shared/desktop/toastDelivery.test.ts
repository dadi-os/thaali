import { beforeEach, describe, expect, it, vi } from "vitest";

let focused = true;
const sent: [string, string, string][] = [];
let refuse = false;
vi.mock("./focus", () => ({ windowFocused: () => focused }));
vi.mock("./notify", () => ({
  notifyAgentMessage: async (id: string, title: string, body: string) => {
    if (refuse) throw new Error("notification permission not granted");
    sent.push([id, title, body]);
  },
}));
vi.mock("../lib/log", () => ({ logLine: () => undefined }));

import { getWarnings, resetWarnings } from "../../contexts/health";
import { pushToast, resetToasts } from "../../contexts/toasts";
import { startToastDelivery } from "./toastDelivery";

describe("a toast is a notification", () => {
  beforeEach(() => {
    resetToasts();
    resetWarnings();
    sent.length = 0;
    focused = true;
    refuse = false;
  });

  it("stays in the app while the window is focused", () => {
    const stop = startToastDelivery();
    pushToast({ key: "a", tone: "error", title: "Not sent" });
    stop();
    expect(sent).toEqual([]);
  });

  it("is raised natively once while unfocused, repeats included", () => {
    const stop = startToastDelivery();
    focused = false;
    pushToast({ key: "a", tone: "error", title: "Not sent", body: "why" });
    pushToast({ key: "a", tone: "error", title: "Not sent", body: "why" });
    stop();
    expect(sent.map(([, title, body]) => [title, body])).toEqual([["Not sent", "why"]]);
  });

  it("lights a warning when the system refuses", async () => {
    const stop = startToastDelivery();
    focused = false;
    refuse = true;
    pushToast({ key: "a", tone: "error", title: "Not sent" });
    await Promise.resolve();
    await Promise.resolve();
    stop();
    expect(getWarnings().map((warning) => warning.label)).toEqual(["Notifications off"]);
  });
});
