import { describe, expect, it } from "vitest";
import { PAGE_MIN_PX, SIDEBAR_DEFAULT_PX, SIDEBAR_MAX_PX, SIDEBAR_MIN_PX, sidebarBounds } from "./layout";

describe("the sidebar's room beside the page", () => {
  it("keeps the page at least its minimum by narrowing the sidebar", () => {
    expect(sidebarBounds(1140)).toMatchObject({ min: SIDEBAR_MIN_PX, max: SIDEBAR_MAX_PX, fallback: SIDEBAR_DEFAULT_PX });
    expect(sidebarBounds(980).max).toBe(980 - PAGE_MIN_PX);
    expect(sidebarBounds(900).max).toBe(SIDEBAR_MIN_PX);
  });

  it("at 1280 with the conversation rail at its default 300 px the sidebar fits and the page keeps 720 px", () => {
    const room = 1280 - 300;
    expect(room - sidebarBounds(room).max).toBeGreaterThanOrEqual(PAGE_MIN_PX);
  });

  it("never narrows the sidebar below its minimum, even where the page cannot keep its own", () => {
    expect(sidebarBounds(1000 - 300)).toMatchObject({ min: SIDEBAR_MIN_PX, max: SIDEBAR_MIN_PX });
  });
});

import { workspacesMaxHeight } from "./layout";

describe("workspaces section height", () => {
  it("is content-sized, capped at 45% of the sidebar body so the tab list keeps its room", () => {
    expect(workspacesMaxHeight(800)).toBe(360);
    expect(workspacesMaxHeight(100)).toBe(120);
    expect(workspacesMaxHeight(0)).toBeUndefined();
  });
});
