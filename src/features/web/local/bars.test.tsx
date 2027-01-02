// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { countWords, FindBar, permissionWords } from "./bars";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function mount(node: React.ReactElement): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  act(() => createRoot(host).render(node));
  return host;
}

describe("page bars", () => {
  it("names a permission it has no wording for as it came", () => {
    expect(permissionWords("other")).toBe("use other");
    expect(permissionWords("clipboardread")).toBe("read your clipboard");
    expect(countWords(null, 0)).toBe("");
    expect(countWords(0, 0)).toBe("No matches");
  });

  it("finds forward and backward and closes on Escape", async () => {
    const find = vi.fn();
    const close = vi.fn();
    const host = mount(<FindBar onFind={find} onCount={async () => 3} onClose={close} />);
    const input = host.querySelector("input")!;
    const key = async (init: KeyboardEventInit) => {
      await act(async () => void input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init })));
    };
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "dadi");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await key({ key: "Enter" });
    await key({ key: "Enter", shiftKey: true });
    await key({ key: "Escape" });
    expect(find.mock.calls).toEqual([["dadi", false], ["dadi", true]]);
    expect(host.textContent).toContain("3 of 3");
    expect(close).toHaveBeenCalled();
  });
});
