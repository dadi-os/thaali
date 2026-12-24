import { beforeEach, describe, expect, it, vi } from "vitest";
import { getNote, resetNote } from "./note";
import { getToasts, resetToasts } from "./toasts";
import { recordUndo, resetUndo, undoLast } from "./undo";

describe("the undo stack", () => {
  beforeEach(() => {
    resetUndo();
    resetToasts();
    resetNote();
  });

  it("takes back the newest first and says which", async () => {
    const order: string[] = [];
    recordUndo({ label: "pin the tab", undo: () => order.push("pin") });
    recordUndo({ label: "close the tab", undo: () => order.push("close") });
    await undoLast();
    expect(getNote()?.text).toBe("Undid: close the tab");
    await undoLast();
    expect(order).toEqual(["close", "pin"]);
    await undoLast();
    expect(order).toHaveLength(2);
  });

  it("forgets an action whose write failed", async () => {
    const undo = vi.fn();
    recordUndo({ label: "x", undo })();
    await undoLast();
    expect(undo).not.toHaveBeenCalled();
  });

  it("toasts an undo that fails", async () => {
    recordUndo({ label: "delete the tab", undo: () => Promise.reject(new Error("refused")) });
    await undoLast();
    expect(getToasts()).toMatchObject([{ tone: "error", title: "Couldn’t undo: delete the tab", body: "refused" }]);
    expect(getNote()).toBeNull();
  });
});
