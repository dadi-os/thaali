/**
 * Full screen for one tab: the page fills the Thaali window (the sidebars and shell step away; the title bar stays), so a shared screen shows a plain page.
 * It is a mode of the app's layout only and never asks the operating system for anything: the system's full screen (green button, Ctrl+Cmd+F, F11) is
 * his own and independent, so the two combine freely and neither changes the other. A page's own full screen (a video) is the exception that takes
 * the whole window, title bar included; the runtime puts the window full screen for it, and the app only follows what the page reports.
 * This file is the rule set (a reducer and its store) with no window, engine or React in it; `useFullscreen.ts` runs what it needs.
 * The design is `browser-spec-2026-12-16/tab-fullscreen-design.md`.
 */

import type { PageRect } from "../../../shared/desktop/browser";

/** What is known about full screen. */
export type Fullscreen = {
  /** He asked for the tab full screen (the page menu, the View menu, the chord). */
  user: boolean;
  /** The tab whose page is showing an element full screen (a video), or null. */
  page: string | null;
};

/** What can happen to it. */
export type FullscreenEvent =
  /** The chord, the menu item or the bar's last button. */
  | { type: "toggle" }
  /** There is no local page to show any more, or he left some other way. */
  | { type: "exit" }
  /** A page entered or left the HTML full screen of one of its elements. */
  | { type: "page"; tab: string; on: boolean };

/** Nothing full screen. */
export const FULLSCREEN_OFF: Fullscreen = { user: false, page: null };

/** The state after `event`. */
export function reduceFullscreen(state: Fullscreen, event: FullscreenEvent): Fullscreen {
  switch (event.type) {
    case "toggle":
      return { ...state, user: !state.user };
    case "exit":
      return state.user ? { ...state, user: false } : state;
    case "page": {
      const page = event.on ? event.tab : state.page === event.tab ? null : state.page;
      return page === state.page ? state : { ...state, page };
    }
  }
}

/** Whether `tab`'s page has the whole window: he asked, or the page itself is showing an element full screen. */
export function takesWindow(state: Fullscreen, tab: string | null): boolean {
  return state.user || (tab !== null && state.page === tab);
}

/** Whether `tab`'s page covers the title bar too: only a page's own element full screen does; his own full screen leaves the title bar (traffic lights, window controls) in place. */
export function coversTitleBar(state: Fullscreen, tab: string | null): boolean {
  return tab !== null && state.page === tab;
}

/** Whether the toolbar can be brought up over `tab`: only in his own full screen, never over a video's. */
export function barAllowed(state: Fullscreen, tab: string | null): boolean {
  return state.user && !(tab !== null && state.page === tab);
}

/** Why the toolbar would be up. */
export type BarReasons = {
  /** The first moments after entering. */
  hint: boolean;
  /** The pointer rested on the top edge, or is on the bar. */
  hover: boolean;
  /** An address or a find query is being typed. */
  typing: boolean;
  /** A surface opened from the bar is up (the page menu, the Chaavi popover, site permissions, Find), or the tab has no page of its own. */
  busy: boolean;
  /** Something of the app covers the page, so a picture stands in for it. */
  covered: boolean;
};

/** Whether the toolbar is up. */
export function barShown(allowed: boolean, why: BarReasons): boolean {
  return allowed && (why.hint || why.hover || why.typing || why.busy || why.covered);
}

/** The title bar's height in px: the top of a tab's full screen. The pointer resting in the title bar also brings the bar, so the trigger is never a single pixel row. */
export const TITLEBAR_PX = 40;
/** The row at the top of the full-screen region the page never covers: the second place the pointer is felt. */
export const EDGE_PX = 1;
/** How long the bar stays up on entering, in ms. */
export const HINT_MS = 1_600;
/** How long the pointer rests on the top edge before the bar comes, in ms. */
export const DWELL_MS = 120;
/** How long after the pointer leaves the bar it goes, in ms. */
export const LINGER_MS = 500;

/**
 * Where the native page view goes, from where the slot is drawn (`slot`). In a window, and with the bar up, it is the slot. In tab full screen with the bar
 * tucked the same box is moved up to just under the edge row (`top` is where the full-screen region starts: under the title bar), over the bar: a move, never a resize, so the page does not reflow.
 */
export function pageRectFor(slot: PageRect, taken: boolean, allowed: boolean, shown: boolean, top: number): PageRect {
  return taken && allowed && !shown ? { ...slot, y: top + EDGE_PX } : slot;
}

/** The part of `rect` inside a window `height` tall: what toasts and layers are placed against (the page view may hang below the window while the bar is up). */
export function visiblePart(rect: PageRect, height: number): PageRect {
  return { ...rect, height: Math.max(1, Math.min(rect.height, height - rect.y)) };
}

/** The toast keys let through in full screen: the failure of something he just did to the page. The rest wait or are dropped. */
export function toastPasses(key: string): boolean {
  return ["web-navigate", "web-local", "web-fill", "web-display", "web-overlay", "web-fullscreen", "web-permission"].includes(key);
}

type Listener = () => void;

let current: Fullscreen = FULLSCREEN_OFF;
const listeners = new Set<Listener>();

/** Full screen as it stands. */
export function getFullscreen(): Fullscreen {
  return current;
}

/** Listens for changes; returns the unsubscribe. */
export function subscribeFullscreen(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Applies `event`. */
export function sendFullscreen(event: FullscreenEvent): void {
  const state = reduceFullscreen(current, event);
  if (state !== current) {
    current = state;
    for (const listener of listeners) {
      listener();
    }
  }
}

/** Back to nothing full screen (tests). */
export function resetFullscreen(): void {
  current = FULLSCREEN_OFF;
  for (const listener of listeners) {
    listener();
  }
}
