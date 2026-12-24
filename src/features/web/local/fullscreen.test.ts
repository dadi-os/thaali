import { afterEach, describe, expect, it, vi } from "vitest";
import { barAllowed, barInset, barShown, EDGE_PX, FULLSCREEN_OFF, getFullscreen, pageRectFor, reduceFullscreen, resetFullscreen, sendFullscreen, setWindowCommander, takesWindow, toastPasses, visiblePart, type Fullscreen, type FullscreenEvent } from "./fullscreen";

/** Runs events in order; returns the last state and every window command asked for. */
function run(events: FullscreenEvent[], from: Fullscreen = FULLSCREEN_OFF): { state: Fullscreen; commands: string[] } {
  const commands: string[] = [];
  let state = from;
  for (const event of events) {
    const next = reduceFullscreen(state, event);
    state = next.state;
    if (next.command !== null) {
      commands.push(next.command);
    }
  }
  return { state, commands };
}

describe("tab full screen: the rules", () => {
  it("entering takes the window full screen and leaving gives it back", () => {
    const entered = run([{ type: "toggle" }]);
    expect(entered.state.user).toBe(true);
    expect(entered.commands).toEqual(["enter"]);
    const out = run([{ type: "window", full: true }, { type: "toggle" }], entered.state);
    expect(out.state.user).toBe(false);
    expect(out.commands).toEqual(["leave"]);
  });

  it("a window that was already full screen is not asked again and stays full screen on the way out", () => {
    const { state, commands } = run([{ type: "window", full: true }, { type: "toggle" }, { type: "toggle" }]);
    expect(commands).toEqual([]);
    expect(state).toMatchObject({ user: false, window: true });
  });

  it("the windowed report that arrives before the transition does not end it", () => {
    const { state, commands } = run([{ type: "toggle" }, { type: "window", full: false }]);
    expect(state.user).toBe(true);
    expect(commands).toEqual(["enter"]);
  });

  it("the window leaving full screen by another route (the green button, Ctrl+Cmd+F, F11) ends it without asking the window again", () => {
    const { state, commands } = run([{ type: "toggle" }, { type: "window", full: true }, { type: "window", full: false }]);
    expect(state.user).toBe(false);
    expect(commands).toEqual(["enter"]);
  });

  it("leaving before the window got there still asks it to come back (interrupted mid-transition)", () => {
    expect(run([{ type: "toggle" }, { type: "toggle" }]).commands).toEqual(["enter", "leave"]);
  });

  it("no local page left to show ends it; with nothing on, that asks nothing", () => {
    expect(run([{ type: "toggle" }, { type: "exit" }])).toMatchObject({ state: { user: false }, commands: ["enter", "leave"] });
    expect(run([{ type: "exit" }]).commands).toEqual([]);
  });

  it("a refused window undoes the mode", () => {
    expect(run([{ type: "toggle" }, { type: "refused" }]).state.user).toBe(false);
  });

  it("a video's own full screen gives that tab the window, with no bar, and nests inside tab full screen", () => {
    const video = run([{ type: "page", tab: "t1", on: true }]).state;
    expect(takesWindow(video, "t1")).toBe(true);
    expect(takesWindow(video, "t2")).toBe(false);
    expect(barAllowed(video, "t1")).toBe(false);
    // Inside tab full screen: the bar is off over the video and back when it ends; the window is never asked, since the runtime owns that.
    const nested = run([{ type: "toggle" }, { type: "window", full: true }, { type: "page", tab: "t1", on: true }]);
    expect(barAllowed(nested.state, "t1")).toBe(false);
    expect(barAllowed(nested.state, "t2")).toBe(true);
    const after = run([{ type: "page", tab: "t1", on: false }], nested.state);
    expect(after.commands).toEqual([]);
    expect(after.state).toMatchObject({ user: true, page: null });
    expect(barAllowed(after.state, "t1")).toBe(true);
  });

  it("another tab leaving full screen does not clear the one that is in it", () => {
    expect(run([{ type: "page", tab: "t1", on: true }, { type: "page", tab: "t2", on: false }]).state.page).toBe("t1");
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
    expect(pageRectFor(slot, true, true, false)).toEqual({ x: 0, y: EDGE_PX, width: 1440, height: 899 });
    expect(pageRectFor(slot, true, true, true)).toEqual(slot);
    // In a window, and under a video's own full screen (the bar is not drawn, so the slot is the window), the page is where its slot is.
    expect(pageRectFor({ x: 300, y: 84, width: 800, height: 700 }, false, false, false)).toEqual({ x: 300, y: 84, width: 800, height: 700 });
    expect(pageRectFor({ x: 0, y: 0, width: 1440, height: 900 }, true, false, false)).toEqual({ x: 0, y: 0, width: 1440, height: 900 });
  });

  it("places toasts against the part of the page inside the window", () => {
    expect(visiblePart({ x: 0, y: 44, width: 1440, height: 899 }, 900)).toEqual({ x: 0, y: 44, width: 1440, height: 856 });
    expect(visiblePart({ x: 0, y: 1, width: 1440, height: 899 }, 900)).toEqual({ x: 0, y: 1, width: 1440, height: 899 });
  });

  it("sits under the system menu bar only on a Mac whose full-screen window is as tall as the screen", () => {
    expect(barInset("macos", { height: 900, availTop: 25 }, 900)).toBe(25);
    // A notched Mac: the window ends under the band the menu bar lives in.
    expect(barInset("macos", { height: 1117, availTop: 38 }, 1079)).toBe(0);
    expect(barInset("windows", { height: 1080, availTop: 0 }, 1080)).toBe(0);
    expect(barInset(null, { height: 900, availTop: 25 }, 900)).toBe(0);
  });
});

describe("what may be drawn over a full-screen page", () => {
  it("lets through a permission request and the failure of what he just did to the page, and nothing else", () => {
    expect(toastPasses("web-permission-t1")).toBe(true);
    expect(toastPasses("web-navigate")).toBe(true);
    expect(toastPasses("web-display")).toBe(true);
    for (const key of ["web-login-t1", "web-login-saved", "web-tab-gone", "ghar-device-1", "planner-soon", "agent:finance", "diagnostics", "web-default"]) {
      expect(toastPasses(key)).toBe(false);
    }
  });
});

describe("the store", () => {
  afterEach(() => resetFullscreen());

  it("changes before the window is asked, so the layout is the new one when the system looks", () => {
    const seen: boolean[] = [];
    setWindowCommander(() => seen.push(getFullscreen().user));
    sendFullscreen({ type: "toggle" });
    sendFullscreen({ type: "toggle" });
    expect(seen).toEqual([true, false]);
  });

  it("asks nothing of a commander that was taken away", () => {
    const run = vi.fn();
    setWindowCommander(run)();
    sendFullscreen({ type: "toggle" });
    expect(run).not.toHaveBeenCalled();
  });
});
