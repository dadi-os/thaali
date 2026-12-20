import { describe, expect, it } from "vitest";
import { toastInsets, toastStack } from "./toastPlacement";

const win = { width: 1280, height: 800 };

describe("toast placement", () => {
  it("sits bottom-right of the content area, inset from its edges", () => {
    expect(toastInsets({ x: 300, y: 40, width: 700, height: 760 }, null, win)).toEqual({ right: 280 + 16, bottom: 16 });
  });

  it("sits just above the dock when the dock is drawn in the content area, and ignores a dock elsewhere", () => {
    const content = { x: 300, y: 40, width: 700, height: 760 };
    expect(toastInsets(content, { x: 320, y: 700, width: 300, height: 80 }, win)).toEqual({ right: 296, bottom: 100 + 16 });
    expect(toastInsets(content, { x: 8, y: 700, width: 280, height: 80 }, win)).toEqual({ right: 296, bottom: 16 });
  });

  it("describes the stack's rectangle from its insets", () => {
    expect(toastStack({ right: 296, bottom: 16 }, win, 3, 340, 64)).toEqual({ x: 644, y: 592, width: 340, height: 192 });
  });
});
