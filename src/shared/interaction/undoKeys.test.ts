// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { isUndoKey } from "./undoKeys";

const key = (target: Element, init: KeyboardEventInit) => {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};

describe("the undo key", () => {
  it("is Cmd or Ctrl with Z outside a field", () => {
    const row = document.body.appendChild(document.createElement("button"));
    expect(isUndoKey(key(row, { key: "z", metaKey: true }))).toBe(true);
    expect(isUndoKey(key(row, { key: "z", ctrlKey: true }))).toBe(true);
    expect(isUndoKey(key(row, { key: "z", metaKey: true, shiftKey: true }))).toBe(false);
    expect(isUndoKey(key(row, { key: "z" }))).toBe(false);
  });

  it("belongs to a text field, and to whatever already took it", () => {
    const field = document.body.appendChild(document.createElement("textarea"));
    expect(isUndoKey(key(field, { key: "z", metaKey: true }))).toBe(false);
    const terminal = document.body.appendChild(document.createElement("pre"));
    terminal.addEventListener("keydown", (event) => event.preventDefault());
    expect(isUndoKey(key(terminal, { key: "z", metaKey: true }))).toBe(false);
  });
});
