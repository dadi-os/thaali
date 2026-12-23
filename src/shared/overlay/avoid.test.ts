import { describe, expect, it } from "vitest";
import { clearOf } from "./avoid";
import { placePanel } from "./Popover/placement";
import { menuPlacement } from "./AnchoredMenu";

const page = { x: 300, y: 0, width: 700, height: 800 };
const box = (left: number, top: number) => ({ left, top, width: 100, height: 60 });

describe("clearOf", () => {
  it("keeps the first choice when nothing is avoided", () => {
    expect(clearOf([box(10, 10), box(500, 500)], [])).toEqual(box(10, 10));
  });
  it("takes the first candidate that stays off the page view, with room around it", () => {
    expect(clearOf([box(350, 10), box(100, 10)], [page])).toEqual(box(100, 10));
    // 295 is inside the 8 px padding of the page view's edge.
    expect(clearOf([box(195, 10), box(100, 10)], [page])).toEqual(box(100, 10));
  });
  it("takes the one that hides least when none is clear", () => {
    expect(clearOf([box(290, 10), box(400, 10)], [page])).toEqual(box(290, 10));
  });
});

describe("placement with the page view", () => {
  const base = { originX: 200, originY: 100, clearance: 10, lift: 0, width: 150, height: 100, reserve: false, maxHeight: 400, viewportW: 1200, viewportH: 800 };
  it("moves a panel to the free side of its anchor", () => {
    expect(placePanel(base).side).toBe("left");
    expect(placePanel({ ...base, avoid: [page] }).side).toBe("right");
  });
  it("flips a menu off the page view only when a page view is shown", () => {
    const anchor = { top: 300, bottom: 320, left: 400 };
    expect(menuPlacement(anchor, 100, 200, { width: 1200, height: 800 }).flip).toBe(false);
    expect(menuPlacement(anchor, 100, 200, { width: 1200, height: 800 }, [{ x: 0, y: 330, width: 1200, height: 400 }]).flip).toBe(true);
  });
});
