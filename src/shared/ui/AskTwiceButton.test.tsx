// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MotionGlobalConfig } from "motion/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AskTwiceButton } from "./AskTwiceButton";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
MotionGlobalConfig.skipAnimations = true;

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("AskTwiceButton", () => {
  it("asks on the first press, runs on the second, and Escape lets go", () => {
    const run = vi.fn();
    act(() => root.render(<AskTwiceButton icon="trash" label="Delete item" ask="Press again" onConfirm={run} />));
    const button = () => host.querySelector("button")!;
    act(() => button().click());
    expect(run).not.toHaveBeenCalled();
    expect(button().getAttribute("aria-label")).toBe("Press again: Delete item");
    act(() => void button().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    expect(button().hasAttribute("data-armed")).toBe(false);
    act(() => button().click());
    act(() => button().click());
    expect(run).toHaveBeenCalledOnce();
  });

  it("arrives armed when a menu command was the first press", () => {
    const run = vi.fn();
    act(() => root.render(<AskTwiceButton icon="power" label="Forget this device" text="Forget this device" ask="Press again to forget" asked={1} onConfirm={run} />));
    expect(host.querySelector("button")!.hasAttribute("data-armed")).toBe(true);
    act(() => host.querySelector("button")!.click());
    expect(run).toHaveBeenCalledOnce();
  });
});
