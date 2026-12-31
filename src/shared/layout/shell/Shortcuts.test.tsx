// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MotionGlobalConfig } from "motion/react";
import { describe, expect, it, vi } from "vitest";
import { Shortcuts } from "./Shortcuts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
MotionGlobalConfig.skipAnimations = true;

describe("Shortcuts", () => {
  it("lists the menu's shortcuts in a sheet that Escape puts away", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const onClose = vi.fn();
    const root = createRoot(host);
    act(() => root.render(<Shortcuts onClose={onClose} />));
    const sheet = host.querySelector(".sheet")!;
    expect(sheet.getAttribute("role")).toBe("dialog");
    expect(sheet.textContent).toContain("Blank Tab");
    act(() => void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    expect(onClose).toHaveBeenCalled();
    act(() => root.unmount());
    host.remove();
  });
});
