import { describe, expect, it } from "vitest";
import { distanceFromBottom, FOLLOW_PX, followBehavior, followsAfterScroll, revealBy } from "./follow";

describe("following the bottom", () => {
  it("measures the distance from the bottom", () => {
    expect(distanceFromBottom({ scrollHeight: 2000, scrollTop: 1400, clientHeight: 560 })).toBe(40);
    expect(distanceFromBottom({ scrollHeight: 300, scrollTop: 0, clientHeight: 560 })).toBe(0);
  });

  it("resumes at the bottom and holds while Newest scrolls", () => {
    expect(followsAfterScroll({ following: false, distance: FOLLOW_PX, seekingNewest: false, byReader: true })).toBe(true);
    expect(followsAfterScroll({ following: false, distance: 900, seekingNewest: true, byReader: false })).toBe(true);
  });

  it("stops only when the reader scrolls away, never on the pane's own scroll", () => {
    expect(followsAfterScroll({ following: true, distance: FOLLOW_PX + 1, seekingNewest: false, byReader: true })).toBe(false);
    expect(followsAfterScroll({ following: true, distance: 400, seekingNewest: false, byReader: false })).toBe(true);
    expect(followsAfterScroll({ following: false, distance: 400, seekingNewest: false, byReader: false })).toBe(false);
  });

  it("glides a short step and jumps a long one or under reduced motion", () => {
    expect(followBehavior(120, 700, false)).toBe("smooth");
    expect(followBehavior(1400, 700, false)).toBe("auto");
    expect(followBehavior(120, 700, true)).toBe("auto");
  });
});

describe("revealing an opened row", () => {
  const visible = { visibleTop: 80, visibleBottom: 700 };

  it("leaves a block that fits alone", () => {
    expect(revealBy({ blockTop: 200, blockBottom: 640, ...visible })).toBe(0);
  });

  it("scrolls just enough to bring its end above the fold", () => {
    expect(revealBy({ blockTop: 500, blockBottom: 820, ...visible })).toBe(120);
  });

  it("stops with its top under the header when it is taller than the pane", () => {
    expect(revealBy({ blockTop: 500, blockBottom: 2000, ...visible })).toBe(420);
  });
});
