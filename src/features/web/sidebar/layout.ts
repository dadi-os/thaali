import type { SplitBounds } from "../../../shared/ui/Splitter";

/** The narrowest the sidebar can be dragged, in px; narrower than {@link COLLAPSE_BELOW_PX} on release it collapses to the rail. */
export const SIDEBAR_MIN_PX = 220;
export const SIDEBAR_MAX_PX = 360;
export const SIDEBAR_DEFAULT_PX = 264;
/** Where the sidebar's chosen width is kept between launches. */
export const SIDEBAR_WIDTH_KEY = "thaali.webSidebarWidth";
/**
 * The least the main area keeps beside the sidebar, in px: enough for a page to be read and its chrome to stay on one line. At 1280 with the conversation
 * rail at its default 300 that leaves the sidebar up to 260; a wider rail, or a narrower window, narrows the sidebar to its minimum.
 */
export const PAGE_MIN_PX = 720;

/** The sidebar's bounds in the room the window leaves it once the conversation rail has taken its share: the main area keeps its minimum. */
export function sidebarBounds(room: number): SplitBounds {
  return { min: SIDEBAR_MIN_PX, max: Math.max(SIDEBAR_MIN_PX, Math.min(SIDEBAR_MAX_PX, room - PAGE_MIN_PX)), fallback: SIDEBAR_DEFAULT_PX };
}

/** The most the workspaces section may take of a sidebar body of `height` px: it is as tall as its rows up to about 45% of it, and scrolls inside this, its header and New workspace row staying put, rather than eat the tab list. */
export function workspacesMaxHeight(height: number): number | undefined {
  return height <= 0 ? undefined : Math.max(120, Math.round(height * 0.45));
}
