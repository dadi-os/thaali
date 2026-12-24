import { describe, expect, it } from "vitest";
import { REST, SWIPE_IDLE_MS, settle, shown, stepWheel, threshold } from "./swipe";

describe("a wheel gesture over the tab list", () => {
  it("is a swipe when the first movement is mostly horizontal, and the content follows the fingers", () => {
    let g = stepWheel(REST, { dx: -20, dy: 3, at: 0 }, 0);
    expect(g.axis).toBe("x");
    g = stepWheel(g, { dx: -15, dy: 9, at: 16 }, 0);
    expect(g.pulled).toBe(35);
  });

  it("is a scroll when the first movement is vertical, and stays one even if it drifts sideways", () => {
    let g = stepWheel(REST, { dx: 2, dy: 30, at: 0 }, 0);
    expect(g.axis).toBe("y");
    g = stepWheel(g, { dx: 40, dy: 1, at: 16 }, 0);
    expect(g.axis).toBe("y");
    expect(g.pulled).toBe(0);
  });

  it("keeps a swipe a swipe through its vertical wobble", () => {
    let g = stepWheel(REST, { dx: 30, dy: 1, at: 0 }, 0);
    g = stepWheel(g, { dx: 5, dy: 40, at: 16 }, 0);
    expect(g.axis).toBe("x");
  });

  it("starts a new gesture once the wheel has been quiet, from where the content rests", () => {
    const first = stepWheel(REST, { dx: 30, dy: 0, at: 0 }, 0);
    const second = stepWheel(first, { dx: -10, dy: 0, at: SWIPE_IDLE_MS + 1 }, 12);
    expect(second.pulled).toBe(22);
  });

  it("does not decide on an event with no movement", () => {
    expect(stepWheel(REST, { dx: 0, dy: 0, at: 0 }, 0).axis).toBe("none");
  });
});

describe("what a pull shows and where a release goes", () => {
  it("follows freely where a workspace lies, and is resisted and bounded where none does", () => {
    expect(shown(-60, 264, true, true)).toBe(-60);
    expect(shown(-1000, 264, true, true)).toBe(-264);
    const edge = shown(-300, 264, true, false);
    expect(edge).toBeLessThan(0);
    expect(Math.abs(edge)).toBeLessThan(264 * 0.22);
    expect(shown(-300, 264, true, false)).toBeLessThan(shown(-100, 264, true, false) - 0.0001);
  });

  it("goes on past the threshold, back past it the other way, and stays short of it or at an end", () => {
    const t = threshold(264);
    expect(settle(-t - 1, 264, true, true)).toBe("next");
    expect(settle(t + 1, 264, true, true)).toBe("prev");
    expect(settle(-t + 5, 264, true, true)).toBe("stay");
    expect(settle(-300, 264, true, false)).toBe("stay");
    expect(settle(300, 264, false, true)).toBe("stay");
  });
});
