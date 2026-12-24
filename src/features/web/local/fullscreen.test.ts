import { afterEach, describe, expect, it } from "vitest";
import { barAllowed, barShown, coversTitleBar, EDGE_PX, FULLSCREEN_OFF, getFullscreen, pageRectFor, reduceFullscreen, resetFullscreen, sendFullscreen, takesWindow, TITLEBAR_PX, toastPasses, visiblePart, type Fullscreen, type FullscreenEvent } from "./fullscreen";

/** Runs events in order; returns the last state. */
const run = (events: FullscreenEvent[], from: Fullscreen = FULLSCREEN_OFF): Fullscreen => events.reduce(reduceFullscreen, from);

describe("tab full screen: the rules", () => {
  it("toggles on and off, and ending it with nothing on changes nothing", () => {
    expect(run([{ type: "toggle" }]).user).toBe(true);
    expect(run([{ type: "toggle" }, { type: "toggle" }]).user).toBe(false);
    expect(run([{ type: "toggle" }, { type: "exit" }]).user).toBe(false);
    expect(reduceFullscreen(FULLSCREEN_OFF, { type: "exit" })).toBe(FULLSCREEN_OFF);
  });

  it("is independent of the system's window full screen: the state has no window in it, so tab on/off and window on/off combine freely", () => {
    // The window's own state never reaches the reducer: all four combinations are the tab's state alone.
    expect(Object.keys(FULLSCREEN_OFF).sort()).toEqual(["page", "user"]);
    const on = run([{ type: "toggle" }]);
    expect(takesWindow(on, "t1")).toBe(true);
    expect(barAllowed(on, "t1")).toBe(true);
    expect(takesWindow(FULLSCREEN_OFF, "t1")).toBe(false);
  });

  it("his own full screen leaves the title bar; only a page's element covers it", () => {
    const user = run([{ type: "toggle" }]);
    expect(takesWindow(user, "t1")).toBe(true);
    expect(coversTitleBar(user, "t1")).toBe(false);
    const video = run([{ type: "page", tab: "t1", on: true }]);
    expect(takesWindow(video, "t1")).toBe(true);
    expect(coversTitleBar(video, "t1")).toBe(true);
    expect(coversTitleBar(video, "t2")).toBe(false);
  });

  it("a video's own full screen gives that tab the window with no bar, alone or inside tab full screen, and the other tabs keep theirs", () => {
    const video = run([{ type: "page", tab: "t1", on: true }]);
    expect(takesWindow(video, "t1")).toBe(true);
    expect(takesWindow(video, "t2")).toBe(false);
    expect(barAllowed(video, "t1")).toBe(false);
    const nested = run([{ type: "toggle" }, { type: "page", tab: "t1", on: true }]);
    expect(barAllowed(nested, "t1")).toBe(false);
    expect(barAllowed(nested, "t2")).toBe(true);
    const after = run([{ type: "page", tab: "t1", on: false }], nested);
    expect(after).toEqual({ user: true, page: null });
    expect(barAllowed(after, "t1")).toBe(true);
    // Leaving tab full screen under a video leaves the video.
    expect(run([{ type: "toggle" }], nested)).toEqual({ user: false, page: "t1" });
  });

  it("another tab leaving full screen does not clear the one that is in it", () => {
    expect(run([{ type: "page", tab: "t1", on: true }, { type: "page", tab: "t2", on: false }]).page).toBe("t1");
  });
});

describe("the bar", () => {
  const none = { hint: false, hover: false, typing: false, busy: false, covered: false };
  it("is under the page at rest and up for each reason, never outside his own full screen", () => {
    expect(barShown(true, none)).toBe(false);
    for (const why of ["hint", "hover", "typing", "busy", "covered"] as const) {
      expect(barShown(true, { ...none, [why]: true })).toBe(true);
      expect(barShown(false, { ...none, [why]: true })).toBe(false);
    }
  });

  it("moves the page view and never resizes it", () => {
    const slot = { x: 0, y: 44, width: 1440, height: 899 };
    expect(pageRectFor(slot, true, true, false, 0)).toEqual({ x: 0, y: EDGE_PX, width: 1440, height: 899 });
    // Under the title bar the page is tucked to just under the region's own top.
    expect(pageRectFor(slot, true, true, false, TITLEBAR_PX)).toEqual({ x: 0, y: TITLEBAR_PX + EDGE_PX, width: 1440, height: 899 });
    expect(pageRectFor(slot, true, true, true, 0)).toEqual(slot);
    // In a window, and under a video's own full screen (the bar is not drawn, so the slot is the window), the page is where its slot is.
    expect(pageRectFor({ x: 300, y: 84, width: 800, height: 700 }, false, false, false, 0)).toEqual({ x: 300, y: 84, width: 800, height: 700 });
    expect(pageRectFor({ x: 0, y: 0, width: 1440, height: 900 }, true, false, false, 0)).toEqual({ x: 0, y: 0, width: 1440, height: 900 });
  });

  it("places toasts against the part of the page inside the window", () => {
    expect(visiblePart({ x: 0, y: 44, width: 1440, height: 899 }, 900)).toEqual({ x: 0, y: 44, width: 1440, height: 856 });
    expect(visiblePart({ x: 0, y: 1, width: 1440, height: 899 }, 900)).toEqual({ x: 0, y: 1, width: 1440, height: 899 });
  });
});

describe("what may be drawn over a full-screen page", () => {
  it("lets through the failure of what he just did to the page, and nothing else", () => {
    expect(toastPasses("web-permission")).toBe(true);
    expect(toastPasses("web-navigate")).toBe(true);
    expect(toastPasses("web-display")).toBe(true);
    for (const key of ["web-login-t1", "web-login-saved", "web-tab-gone", "ghar-device-1", "planner-soon", "agent:finance", "diagnostics", "web-default"]) {
      expect(toastPasses(key)).toBe(false);
    }
  });
});

describe("the store", () => {
  afterEach(() => resetFullscreen());

  it("holds the state, and a no-op event changes nothing", () => {
    sendFullscreen({ type: "toggle" });
    expect(getFullscreen().user).toBe(true);
    const before = getFullscreen();
    sendFullscreen({ type: "page", tab: "t1", on: false });
    expect(getFullscreen()).toBe(before);
  });
});
