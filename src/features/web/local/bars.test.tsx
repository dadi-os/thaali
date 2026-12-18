// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { FindBar, PermissionBar, permissionWords } from "./bars";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function mount(node: React.ReactElement): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  act(() => createRoot(host).render(node));
  return host;
}

describe("page bars", () => {
  it("asks in words and answers once", () => {
    const answer = vi.fn();
    const host = mount(<PermissionBar ask={{ workspace: "w", origin: "https://meet.example", permission: "camera" }} onAnswer={answer} />);
    expect(host.textContent).toContain("wants to use your camera");
    const allow = [...host.querySelectorAll("button")].find((b) => b.textContent === "Allow")!;
    act(() => allow.click());
    expect(answer).toHaveBeenCalledWith(true);
  });

  it("names a permission it has no wording for as it came", () => {
    expect(permissionWords("midi")).toBe("use midi");
  });

  it("finds forward and backward and closes on Escape", () => {
    const find = vi.fn();
    const close = vi.fn();
    const host = mount(<FindBar onFind={find} onClose={close} />);
    const input = host.querySelector("input")!;
    const key = (init: KeyboardEventInit) => act(() => void input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init })));
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "dadi");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    key({ key: "Enter" });
    key({ key: "Enter", shiftKey: true });
    key({ key: "Escape" });
    expect(find.mock.calls).toEqual([["dadi", false], ["dadi", true]]);
    expect(close).toHaveBeenCalled();
  });
});
