// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { followsAfterScroll, revealBy, ThreadScroll } from "./scroll";

/** Runs the thread's observer callback, as the browser does after a layout. */
let laidOut = () => {};
vi.stubGlobal(
  "ResizeObserver",
  class {
    constructor(callback: () => void) {
      laidOut = callback;
    }
    observe() {}
    disconnect() {}
  },
);

/** A pane with a height and a clamped position; what real layout does is measured by `scroll.trace.mjs`. */
function fakePane(height: number, view: number) {
  const pane = document.createElement("div");
  let top = 0;
  const size = { height, view };
  const clamp = (value: number) => Math.max(0, Math.min(value, size.height - size.view));
  Object.defineProperties(pane, {
    scrollHeight: { get: () => size.height },
    clientHeight: { get: () => size.view },
    scrollTop: { get: () => (top = clamp(top)), set: (value: number) => (top = clamp(value)) },
  });
  pane.scrollTo = vi.fn();
  const scrollBy = (by: number) => {
    pane.scrollTop += by;
    pane.dispatchEvent(new Event("scroll"));
  };
  const resize = (next: number) => {
    size.height = next;
    laidOut();
  };
  const gap = () => size.height - size.view - pane.scrollTop;
  return { pane, size, scrollBy, resize, gap };
}

describe("ThreadScroll", () => {
  let scroll: ThreadScroll;
  let at: ReturnType<typeof fakePane>;
  let detach: () => void;
  beforeEach(() => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    scroll = new ThreadScroll();
    at = fakePane(5000, 800);
    detach = scroll.attach(at.pane, document.createElement("div"));
  });
  afterEach(() => detach());

  it("opens at the bottom and is there again after anything grows", () => {
    expect(at.gap()).toBe(0);
    at.resize(9000);
    expect(at.gap()).toBe(0);
    expect(scroll.isAway()).toBe(false);
  });

  it("lets go at the reader's first pixel up and stays where they are", () => {
    at.scrollBy(-1);
    at.resize(5400);
    expect(at.gap()).toBe(401);
  });

  it("keeps following when the reader scrolls down at the bottom while more arrives", () => {
    at.scrollBy(3);
    at.resize(5700);
    expect(at.gap()).toBe(0);
  });

  it("resumes when the reader arrives at the bottom, not near it", () => {
    at.scrollBy(-300);
    at.scrollBy(270);
    at.resize(5100);
    expect(at.gap()).toBe(130);
    at.scrollBy(130);
    at.resize(5600);
    expect(at.gap()).toBe(0);
  });

  it("says it is away past one screen, and stops when the content shrinks without a scroll", () => {
    at.scrollBy(-700);
    expect(scroll.isAway()).toBe(false);
    at.resize(5200);
    expect(scroll.isAway()).toBe(true);
    at.resize(4600);
    expect(scroll.isAway()).toBe(false);
  });

  it("goes to the newest in motion, then stays with what arrived meanwhile", () => {
    at.scrollBy(-2000);
    scroll.toNewest();
    expect(scroll.isAway()).toBe(false);
    expect(at.pane.scrollTo).toHaveBeenCalledWith({ top: 4200, behavior: "smooth" });
    at.scrollBy(1000);
    at.resize(5300);
    expect(at.gap()).toBe(1300);
    at.scrollBy(1000);
    at.pane.dispatchEvent(new Event("scrollend"));
    expect(at.gap()).toBe(0);
  });

  it("gives up on the newest when the reader stops its scroll", () => {
    at.scrollBy(-2000);
    scroll.toNewest();
    at.scrollBy(500);
    at.pane.dispatchEvent(new Event("scrollend"));
    at.resize(5300);
    expect(at.gap()).toBe(1800);
    expect(scroll.isAway()).toBe(true);
  });

  it("stops going to the newest when the reader wheels up", () => {
    at.scrollBy(-2000);
    scroll.toNewest();
    at.scrollBy(500);
    at.pane.dispatchEvent(new WheelEvent("wheel", { deltaY: -4 }));
    expect(at.pane.scrollTo).toHaveBeenLastCalledWith({ top: 2700, behavior: "instant" });
    at.resize(5300);
    expect(at.gap()).toBe(1800);
  });

  it("goes to the newest at once under reduced motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    at.scrollBy(-2000);
    scroll.toNewest();
    expect(at.pane.scrollTo).not.toHaveBeenCalled();
    expect(at.gap()).toBe(0);
  });

  it("keeps the reader's place at the very top when an older page comes in above", () => {
    at.scrollBy(-4200);
    at.size.height = 6500;
    scroll.prepended();
    expect(at.pane.scrollTop).toBe(1500);
  });
});

describe("followsAfterScroll", () => {
  it("does not take the browser's own step up, when the content shrank, for the reader's", () => {
    expect(followsAfterScroll(true, { top: 900, max: 900 }, { top: 700, max: 720 })).toBe(true);
    expect(followsAfterScroll(false, { top: 600, max: 900 }, { top: 500, max: 720 })).toBe(false);
  });

  it("counts arriving at the bottom as it last stood, though a line came meanwhile", () => {
    expect(followsAfterScroll(false, { top: 700, max: 900 }, { top: 900, max: 924 })).toBe(true);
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
