import { describe, expect, it } from "vitest";
import { interruptState } from "./interrupt";

describe("interrupt state", () => {
  it("leaves a tab nobody is working in interactive, hovered or not: no gate, no modal", () => {
    expect(interruptState({ working: false, hovering: false, stopping: false })).toBe("interactive");
    expect(interruptState({ working: false, hovering: true, stopping: false })).toBe("interactive");
  });

  it("only watches a working helper until the pointer is over the page, which arms the interrupt sign", () => {
    expect(interruptState({ working: true, hovering: false, stopping: false })).toBe("watching");
    expect(interruptState({ working: true, hovering: true, stopping: false })).toBe("armed");
  });

  it("holds the stopping state, hovered or not, until the helper is gone", () => {
    expect(interruptState({ working: true, hovering: false, stopping: true })).toBe("stopping");
    expect(interruptState({ working: true, hovering: true, stopping: true })).toBe("stopping");
    expect(interruptState({ working: false, hovering: true, stopping: true })).toBe("interactive");
  });
});
