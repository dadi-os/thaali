// @vitest-environment happy-dom
import { createElement } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { installContextMenu, useContextActions, type ContextRequest } from "./contextMenu";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Row() {
  const context = useContextActions(() => [{ id: "rename", label: "Rename", icon: "pencil", run: () => undefined }]);
  return createElement("div", context, createElement("button", { type: "button" }, "Folder"));
}

describe("the context menu from the keyboard", () => {
  let stop: () => void = () => undefined;
  afterEach(() => stop());

  it("opens the focused element's menu on the context-menu key and Shift+F10, and not where none is offered", () => {
    const opened: ContextRequest[] = [];
    stop = installContextMenu((request) => opened.push(request));
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(createElement("div", null, createElement(Row), createElement("button", { type: "button", id: "plain" }, "Plain"))));
    const button = host.querySelector("button")!;
    button.focus();
    act(() => void button.dispatchEvent(new KeyboardEvent("keydown", { key: "ContextMenu", bubbles: true, cancelable: true })));
    act(() => void button.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, cancelable: true })));
    expect(opened).toHaveLength(2);
    expect(opened[0]!.actions.map((row) => (row === "separator" ? row : row.id))).toEqual(["rename"]);
    const plain = host.querySelector<HTMLElement>("#plain")!;
    plain.focus();
    act(() => void plain.dispatchEvent(new KeyboardEvent("keydown", { key: "ContextMenu", bubbles: true, cancelable: true })));
    expect(opened).toHaveLength(2);
    act(() => root.unmount());
    host.remove();
  });
});
