import { afterEach, describe, expect, it, vi } from "vitest";
import { dismissToastKey, getToasts, pushToast, resetToasts, setToastQuiet } from "./toasts";

afterEach(() => resetToasts());

const titles = () => getToasts().map((toast) => toast.title);

describe("toasts held back (a tab is full screen)", () => {
  it("shows only what the gate passes while it is on", () => {
    setToastQuiet((key) => key === "page");
    pushToast({ key: "page", tone: "info", title: "Camera?" });
    pushToast({ key: "house", tone: "info", title: "Lamp on" });
    expect(titles()).toEqual(["Camera?"]);
  });

  it("drops a notice that only informs and shows one that asks something when the gate lifts", () => {
    setToastQuiet(() => false);
    pushToast({ key: "house", tone: "info", title: "Lamp on" });
    pushToast({ key: "login", tone: "info", title: "Save login?", actions: [{ label: "Save", run: () => undefined }] });
    pushToast({ key: "stop", tone: "error", title: "A helper could not be halted", persistent: true });
    expect(titles()).toEqual([]);
    setToastQuiet(null, 5_000);
    expect(titles()).toEqual(["Save login?", "A helper could not be halted"]);
    // Their time on screen starts when they are shown, not when they were asked for.
    expect(getToasts().map((toast) => toast.at)).toEqual([5_000, 5_000]);
  });

  it("keeps the newest of a key, and forgets one that was withdrawn while held", () => {
    setToastQuiet(() => false);
    const undo = { label: "Undo", run: vi.fn() };
    pushToast({ key: "deleted", tone: "info", title: "Deleted A", action: undo });
    pushToast({ key: "deleted", tone: "info", title: "Deleted B", action: undo });
    pushToast({ key: "login", tone: "info", title: "Save login?", action: undo });
    dismissToastKey("login");
    setToastQuiet(null);
    expect(titles()).toEqual(["Deleted B"]);
  });

  it("leaves a toast that was already up where it is", () => {
    pushToast({ key: "house", tone: "info", title: "Lamp on" });
    setToastQuiet(() => false);
    expect(titles()).toEqual(["Lamp on"]);
  });
});
