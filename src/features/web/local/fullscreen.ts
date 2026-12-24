/**
 * Full screen for one tab: the page takes the whole window and the window goes full screen, so a shared screen shows a plain page and nothing of Dadi.
 * This file is the rule set (a reducer and its store) with no window, engine or React in it; `useFullscreen.ts` runs what it asks for.
 * The design is `browser-spec-2026-12-16/tab-fullscreen-design.md`.
 */

import type { PageRect } from "../../../shared/desktop/browser";

/** What is known about full screen. */
export type Fullscreen = {
  /** He asked for the tab full screen (the page menu, the View menu, the chord). */
  user: boolean;
  /** The tab whose page is showing an element full screen (a video), or null. */
  page: string | null;
  /** Whether the window is full screen, as last reported by the system. */
  window: boolean;
  /** The window was already full screen when he entered, so leaving keeps it that way. */
  keepWindow: boolean;
  /** The window has been seen full screen since he entered; only then does the window leaving full screen end the mode. */
  seen: boolean;
};

/** What can happen to it. */
export type FullscreenEvent =
  /** The chord, the menu item or the bar's last button. */
  | { type: "toggle" }
  /** There is no local page to show any more, or he left some other way. */
  | { type: "exit" }
  /** The system reports the window's state. */
  | { type: "window"; full: boolean }
  /** A page entered or left the HTML full screen of one of its elements. */
  | { type: "page"; tab: string; on: boolean }
  /** The window refused to go full screen. */
  | { type: "refused" };

/** What the window must be asked for after an event, or null for nothing. */
export type WindowCommand = "enter" | "leave" | null;

/** Nothing full screen, in a window. */
export const FULLSCREEN_OFF: Fullscreen = { user: false, page: null, window: false, keepWindow: false, seen: false };

const left = (state: Fullscreen): Fullscreen => ({ ...state, user: false, keepWindow: false, seen: false });

/** The state after `event`, and what to ask of the window. */
export function reduceFullscreen(state: Fullscreen, event: FullscreenEvent): { state: Fullscreen; command: WindowCommand } {
  switch (event.type) {
    case "toggle":
      if (state.user) {
        return { state: left(state), command: state.keepWindow ? null : "leave" };
      }
      // A window that is already full screen (his own Ctrl+Cmd+F, or a video's) is not asked again, and is left as it is on the way out.
      return { state: { ...state, user: true, keepWindow: state.window, seen: state.window }, command: state.window ? null : "enter" };
    case "exit":
      return state.user ? { state: left(state), command: state.keepWindow ? null : "leave" } : { state, command: null };
    case "window": {
      const next = { ...state, window: event.full };
      if (!state.user) {
        return { state: next, command: null };
      }
      if (event.full) {
        return { state: { ...next, seen: true }, command: null };
      }
      // The report that arrives before the transition (still windowed) is not him leaving; once it has been seen full screen, a windowed window is.
      return { state: state.seen ? left(next) : next, command: null };
    }
    case "page":
      return { state: { ...state, page: event.on ? event.tab : state.page === event.tab ? null : state.page }, command: null };
    case "refused":
      return { state: left(state), command: null };
  }
}

/** Whether `tab`'s page has the whole window: he asked, or the page itself is showing an element full screen. */
export function takesWindow(state: Fullscreen, tab: string | null): boolean {
  return state.user || (tab !== null && state.page === tab);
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

/** The row at the top of the window the page never covers in tab full screen: where the pointer is felt. */
export const EDGE_PX = 1;
/** How long the bar stays up on entering, in ms. */
export const HINT_MS = 1_600;
/** How long the pointer rests on the top edge before the bar comes, in ms. */
export const DWELL_MS = 120;
/** How long after the pointer leaves the bar it goes, in ms. */
export const LINGER_MS = 500;

/**
 * Where the native page view goes, from where the slot is drawn (`slot`). In a window, and with the bar up, it is the slot. In tab full screen with the bar
 * tucked the same box is moved up to just under the edge row, over the bar: a move, never a resize, so the page does not reflow.
 */
export function pageRectFor(slot: PageRect, taken: boolean, allowed: boolean, shown: boolean): PageRect {
  return taken && allowed && !shown ? { ...slot, y: EDGE_PX } : slot;
}

/** The part of `rect` inside a window `height` tall: what toasts and layers are placed against (the page view may hang below the window while the bar is up). */
export function visiblePart(rect: PageRect, height: number): PageRect {
  return { ...rect, height: Math.max(1, Math.min(rect.height, height - rect.y)) };
}

/**
 * How far the bar is pushed down, in px. On a Mac without a notch the system menu bar slides over the top of a full-screen window when the pointer brings it
 * down, so the bar sits under it; on a notched Mac the menu bar is in the band above the window (the window is shorter than the screen), and elsewhere there is none.
 */
export function barInset(os: string | null, screen: { height: number; availTop: number }, windowHeight: number): number {
  return os === "macos" && windowHeight >= screen.height ? Math.max(0, Math.round(screen.availTop)) : 0;
}

/** The toast keys let through in full screen: a page's permission request, and the failure of something he just did to the page. The rest wait or are dropped. */
export function toastPasses(key: string): boolean {
  return key.startsWith("web-permission-") || ["web-navigate", "web-local", "web-fill", "web-display", "web-overlay", "web-fullscreen"].includes(key);
}

type Listener = () => void;

let current: Fullscreen = FULLSCREEN_OFF;
const listeners = new Set<Listener>();
let commander: (command: Exclude<WindowCommand, null>) => void = () => undefined;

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

/** Names what carries a command to the window (`useFullscreen`); returns the function that takes it away again. */
export function setWindowCommander(run: (command: Exclude<WindowCommand, null>) => void): () => void {
  commander = run;
  return () => {
    if (commander === run) {
      commander = () => undefined;
    }
  };
}

/** Applies `event`: the store changes first, so the layout is already the new one when the window is asked. */
export function sendFullscreen(event: FullscreenEvent): void {
  const { state, command } = reduceFullscreen(current, event);
  if (state !== current) {
    current = state;
    for (const listener of listeners) {
      listener();
    }
  }
  if (command !== null) {
    commander(command);
  }
}

/** Back to nothing full screen (tests). */
export function resetFullscreen(): void {
  current = FULLSCREEN_OFF;
  commander = () => undefined;
  for (const listener of listeners) {
    listener();
  }
}
