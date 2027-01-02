/**
 * Full screen, which is one thing for every tab: both sidebars slide away, each to its own side like a drawer, and the tab on show has the room between them. Nothing else changes: the tab's
 * header and address bar stay where they are, in full, and nothing is hidden to be brought back under the pointer. It is a mode of the app's layout (`user`), not of a tab: it holds through a
 * switch to any other tab, of any kind, and the blank page, until it is turned off or nothing is on show. It never asks the operating system for anything: the system's full screen (green button,
 * Ctrl+Cmd+F, F11) is his own and independent, so the two combine freely.
 * A page's own full screen (a video, an element that asked for it) is another thing (`page`): that page takes the whole window, title bar and header included, for as long as the page keeps it;
 * the runtime puts the window full screen for it, and the app only follows what the page reports.
 * This file is the rule set (a reducer and its store) with no window, engine or React in it; `useFullscreen.ts` runs what it needs.
 */

/** What is known about full screen. */
export type Fullscreen = {
  /** He asked for full screen (the View menu, the chord, a tab's menu): the sidebars are away. */
  user: boolean;
  /** The tab whose page is showing an element full screen (a video), or null. */
  page: string | null;
};

/** What can happen to it. */
export type FullscreenEvent =
  /** The chord, the menu item or the header's button. */
  | { type: "toggle" }
  /** Nothing is on show any more, or he left some other way. */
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

/** Whether `tab`'s page has the whole window, title bar and header included: only while the page itself is showing an element full screen. */
export function coversWindow(state: Fullscreen, tab: string | null): boolean {
  return tab !== null && state.page === tab;
}

/** The toast keys let through over a page that has the whole window: the failure of something he just did to the page. The rest wait or are dropped. */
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

/** Whether the sidebars are away. */
export function getTabFullscreen(): boolean {
  return current.user;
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
