import { describe, expect, it } from "vitest";
import { openingScroll } from "./timeScroll";

const grid = { ppm: 1, topPad: 12, viewport: 600, content: 1452 };

describe("openingScroll", () => {
  it("opens today with the now line a third of the way down", () => {
    expect(openingScroll({ ...grid, nowMinute: 14 * 60, anchorMinute: 8 * 60 })).toBe(14 * 60 + 12 - 200);
  });

  it("opens another day at its anchor hour, not at now", () => {
    expect(openingScroll({ ...grid, nowMinute: null, anchorMinute: 8 * 60 })).toBe(8 * 60 + 12 - 10);
  });

  it("holds the scroll inside the grid late at night and just after midnight", () => {
    expect(openingScroll({ ...grid, nowMinute: 23 * 60 + 45, anchorMinute: 8 * 60 })).toBe(1452 - 600);
    expect(openingScroll({ ...grid, nowMinute: 20, anchorMinute: 8 * 60 })).toBe(0);
  });
});
