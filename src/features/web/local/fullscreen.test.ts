import { afterEach, describe, expect, it, vi } from "vitest";
import { coversWindow, FULLSCREEN_OFF, getFullscreen, getTabFullscreen, reduceFullscreen, resetFullscreen, sendFullscreen, subscribeFullscreen, toastPasses, type Fullscreen } from "./fullscreen";

const on: Fullscreen = { user: true, page: null };

describe("full screen: the rules", () => {
  it("toggles on and off, and ending it with nothing on changes nothing", () => {
    expect(reduceFullscreen(FULLSCREEN_OFF, { type: "toggle" })).toEqual(on);
    expect(reduceFullscreen(on, { type: "toggle" })).toEqual(FULLSCREEN_OFF);
    expect(reduceFullscreen(on, { type: "exit" })).toEqual(FULLSCREEN_OFF);
    expect(reduceFullscreen(FULLSCREEN_OFF, { type: "exit" })).toBe(FULLSCREEN_OFF);
  });

  it("names no tab and no window: it is the same for whatever is on show, and independent of the system's full screen", () => {
    expect(Object.keys(on).sort()).toEqual(["page", "user"]);
    expect(coversWindow(on, "t1")).toBe(false);
    expect(coversWindow(on, null)).toBe(false);
  });

  it("a video's own full screen is another thing: that tab alone has the whole window, in or out of full screen, and neither ends the other", () => {
    const video = reduceFullscreen(FULLSCREEN_OFF, { type: "page", tab: "t1", on: true });
    expect(video).toEqual({ user: false, page: "t1" });
    expect(coversWindow(video, "t1")).toBe(true);
    expect(coversWindow(video, "t2")).toBe(false);
    const both = reduceFullscreen(video, { type: "toggle" });
    expect(both).toEqual({ user: true, page: "t1" });
    expect(reduceFullscreen(both, { type: "exit" })).toEqual(video);
    expect(reduceFullscreen(both, { type: "page", tab: "t1", on: false })).toEqual(on);
  });

  it("another tab leaving its element's full screen does not clear the one that is in it", () => {
    const video: Fullscreen = { user: false, page: "t1" };
    expect(reduceFullscreen(video, { type: "page", tab: "t2", on: false })).toBe(video);
  });
});

describe("what may be drawn over a page that has the whole window", () => {
  it("lets through the failure of what he just did to the page, and nothing else", () => {
    expect(toastPasses("web-navigate")).toBe(true);
    expect(toastPasses("web-permission")).toBe(true);
    expect(toastPasses("ghar-lamp")).toBe(false);
    expect(toastPasses("web-login-t1")).toBe(false);
  });
});

describe("the store", () => {
  afterEach(resetFullscreen);

  it("holds the state, and a no-op event changes nothing", () => {
    const heard = vi.fn();
    const stop = subscribeFullscreen(heard);
    sendFullscreen({ type: "exit" });
    expect(heard).not.toHaveBeenCalled();
    sendFullscreen({ type: "toggle" });
    expect(getFullscreen()).toEqual(on);
    expect(getTabFullscreen()).toBe(true);
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    sendFullscreen({ type: "toggle" });
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
