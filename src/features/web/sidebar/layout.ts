import type { SplitBounds } from "../../../shared/ui/Splitter";

/** The narrowest the sidebar can be dragged, in px; narrower than {@link COLLAPSE_BELOW_PX} on release it collapses to the rail. */
export const SIDEBAR_MIN_PX = 220;
export const SIDEBAR_MAX_PX = 360;
export const SIDEBAR_DEFAULT_PX = 264;
/** Released narrower than this, the sidebar collapses to its rail. */
export const COLLAPSE_BELOW_PX = 180;
/** The width of the collapsed rail. */
export const RAIL_PX = 56;
/** Where the sidebar's chosen width is kept between launches. */
export const SIDEBAR_WIDTH_KEY = "thaali.webSidebarWidth";
/** Where the height of the workspace list under the tabs is kept. */
export const WORKSPACES_HEIGHT_KEY = "thaali.webWorkspacesHeight";

/**
 * The least the main area keeps beside the sidebar, in px: enough for a page to be read and its chrome to stay on one line. At 1280 with the conversation
 * rail at its default 300 that leaves the sidebar up to 260; a wider rail, or a narrower window, collapses the sidebar to its rail before the page is squeezed.
 */
export const PAGE_MIN_PX = 720;

/** The sidebar's bounds in the room the window leaves it once the conversation rail has taken its share: the main area keeps its minimum. */
export function sidebarBounds(room: number): SplitBounds {
  return { min: SIDEBAR_MIN_PX, max: Math.max(SIDEBAR_MIN_PX, Math.min(SIDEBAR_MAX_PX, room - PAGE_MIN_PX)), fallback: SIDEBAR_DEFAULT_PX };
}

/** Whether `room` px, the window less the conversation rail, leaves space for the sidebar at its narrowest and the main area at its minimum. */
export function hasRoom(room: number): boolean {
  return room - PAGE_MIN_PX >= SIDEBAR_MIN_PX;
}

/** The height of the workspace list in a sidebar body of `height` px: half of it until chosen, and the tabs above always keep room for a few rows. */
export function workspacesBounds(height: number): SplitBounds {
  return { min: 120, max: Math.max(120, height - 168), fallback: Math.round(height * 0.5) };
}
