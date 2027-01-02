import { useEffect, useSyncExternalStore } from "react";
import { setToastQuiet } from "../../../contexts/toasts";
import { browserEngine } from "../../../shared/desktop/browser";
import { setMenuLabel, useMenuAction } from "../../../shared/desktop/menu";
import { setNotificationsQuiet } from "../../../shared/desktop/notify";
import { useChords } from "../../../shared/interaction/shortcuts";
import { coversWindow, getFullscreen, sendFullscreen, subscribeFullscreen, toastPasses, type Fullscreen } from "./fullscreen";

const ESCAPE = ["escape"];

/** Whether Escape pressed on `target` belongs to what has the keyboard there: a field, an editor, a terminal. */
function typesInto(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("input, textarea, select, [contenteditable], .xterm, .cm-editor") !== null;
}

/**
 * Runs full screen for the page region, once, where the region is mounted. `tab` is the tab on show (null for the blank page and for nothing) and `open` whether the region shows anything.
 * Full screen is the region's, whatever it shows: the View menu's item and its chord toggle it, it ends when the region has nothing to show, and Escape ends it only when nothing else has a use
 * for the key (a field, an editor or a terminal with the keyboard keeps it, an open menu closes first, and a page with the keyboard never sends it here).
 * A page's own element full screen is kept apart: while it has the window the app stays quiet over it (toasts held, notifications not raised), and a page left behind gives it up.
 * It never touches the operating system's window. Returns the state.
 */
export function useFullscreen(tab: string | null, open: boolean): Fullscreen {
  const state = useSyncExternalStore(subscribeFullscreen, getFullscreen);
  const taken = coversWindow(state, tab);

  useMenuAction("tab.fullscreen", () => sendFullscreen({ type: "toggle" }), open);
  useEffect(() => {
    setMenuLabel("tab.fullscreen", state.user ? "Exit Tab Full Screen" : null);
    return () => setMenuLabel("tab.fullscreen", null);
  }, [state.user]);

  useEffect(() => {
    if (!open && state.user) {
      sendFullscreen({ type: "exit" });
    }
  }, [open, state.user]);

  useChords(ESCAPE, () => sendFullscreen({ type: "exit" }), (_, event) => state.user && !event.defaultPrevented && !event.isComposing && !typesInto(event.target));

  // Nothing of the app is drawn over a page that has the whole window: toasts wait (the failure of something just done to the page excepted; a page's own permission request is a prompt, not a toast, and shows), and no notification is raised.
  useEffect(() => {
    if (!taken) {
      return undefined;
    }
    setToastQuiet(toastPasses);
    setNotificationsQuiet(true);
    return () => {
      setNotificationsQuiet(false);
      setToastQuiet(null);
    };
  }, [taken]);

  // A page left behind (another tab chosen) gives up its own element's full screen: the page is asked, and the store does not wait for its answer.
  useEffect(() => {
    const page = state.page;
    if (page === null || page === tab) {
      return;
    }
    void browserEngine().evaluate(page, "void (document.fullscreenElement && document.exitFullscreen())").catch(() => undefined);
    sendFullscreen({ type: "page", tab: page, on: false });
  }, [state.page, tab]);

  return state;
}
