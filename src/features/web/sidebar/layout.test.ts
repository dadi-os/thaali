import { describe, expect, it } from "vitest";
import { PAGE_MIN_PX, SIDEBAR_DEFAULT_PX, SIDEBAR_MAX_PX, SIDEBAR_MIN_PX, hasRoom, sidebarBounds } from "./layout";

describe("the sidebar's room beside the page", () => {
  it("keeps the page at least its minimum by narrowing the sidebar", () => {
    expect(sidebarBounds(1140)).toMatchObject({ min: SIDEBAR_MIN_PX, max: SIDEBAR_MAX_PX, fallback: SIDEBAR_DEFAULT_PX });
    expect(sidebarBounds(980).max).toBe(980 - PAGE_MIN_PX);
    expect(sidebarBounds(900).max).toBe(SIDEBAR_MIN_PX);
  });

  it("at 1280 with the conversation rail at its default 300 px the sidebar fits and the page keeps 720 px", () => {
    const room = 1280 - 300;
    expect(hasRoom(room)).toBe(true);
    expect(room - sidebarBounds(room).max).toBeGreaterThanOrEqual(PAGE_MIN_PX);
  });

  it("collapses to the rail when the window or a wide conversation rail leaves under the minimum", () => {
    expect(hasRoom(PAGE_MIN_PX + SIDEBAR_MIN_PX)).toBe(true);
    expect(hasRoom(PAGE_MIN_PX + SIDEBAR_MIN_PX - 1)).toBe(false);
    expect(hasRoom(1000 - 300)).toBe(false);
    expect(hasRoom(1280 - 420)).toBe(false);
  });
});
