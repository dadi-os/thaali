import { describe, expect, it } from "vitest";
import { placeInColumn, type Frame } from "./columnPlacement";

const hits = (a: Frame, b: Frame) => a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;

describe("placeInColumn", () => {
  it("never reaches the page view, at any sidebar width, window size, row position or card size", () => {
    for (const win of [{ width: 960, height: 600 }, { width: 1280, height: 800 }, { width: 1920, height: 1080 }]) {
      for (const side of [220, 260, 300, 360]) {
        const column: Frame = { left: win.width - side, top: 40, width: side, height: win.height - 40 };
        const page: Frame = { left: 0, top: 40, width: column.left, height: column.height };
        for (const card of [{ width: 236, height: 120 }, { width: 236, height: 190 }, { width: 120, height: 60 }]) {
          for (let top = 40; top < win.height - 36; top += 23) {
            const row: Frame = { left: column.left + 8, top, width: side - 16, height: 36 };
            for (const preferBelow of [false, true]) {
              const at = placeInColumn(column, row, card, win, { preferBelow, top: 48 });
              expect(hits(at, page)).toBe(false);
              expect(at.left).toBeGreaterThanOrEqual(column.left);
              expect(at.left + at.width).toBeLessThanOrEqual(win.width);
              expect(at.width).toBeLessThanOrEqual(side - 16);
              expect(at.top).toBeGreaterThanOrEqual(48);
              expect(at.top + at.height).toBeLessThanOrEqual(win.height);
            }
          }
        }
      }
    }
  });

  it("sits above the row by default and flips below near the top", () => {
    const column: Frame = { left: 900, top: 40, width: 300, height: 760 };
    const card = { width: 236, height: 100 };
    const win = { width: 1200, height: 800 };
    expect(placeInColumn(column, { left: 908, top: 400, width: 284, height: 36 }, card, win).below).toBe(false);
    expect(placeInColumn(column, { left: 908, top: 60, width: 284, height: 36 }, card, win, { top: 48 }).below).toBe(true);
  });
});
