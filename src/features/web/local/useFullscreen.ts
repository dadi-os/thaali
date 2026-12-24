import { useEffect, useRef, useSyncExternalStore } from "react";
import { setToastQuiet } from "../../../contexts/toasts";
import { browserEngine } from "../../../shared/desktop/browser";
import { setMenuLabel } from "../../../shared/desktop/menu";
import { setNotificationsQuiet } from "../../../shared/desktop/notify";
import { getFullscreen, sendFullscreen, subscribeFullscreen, takesWindow, toastPasses, type Fullscreen } from "./fullscreen";

/**
 * Runs full screen for the page region, once, where the region is mounted: keeps the app quiet over the page (toasts held, notifications not raised) while a page has the window, and ends the mode when there is no
 * local page left to show. It never touches the operating system's window: its full screen is his own and independent. `tab` is the open tab and `local` whether its page runs on this device. Returns the state.
 */
export function useFullscreen(tab: string | null, local: boolean): Fullscreen {
  const state = useSyncExternalStore(subscribeFullscreen, getFullscreen);
  const taken = local && takesWindow(state, tab);

  // Nothing of the app is drawn over a page that has the window: toasts wait (the failure of something just done to the page excepted; a page's own permission request is a prompt, not a toast, and shows), and no notification is raised.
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

  useEffect(() => {
    setMenuLabel("tab.fullscreen", state.user ? "Exit Tab Full Screen" : null);
    return () => setMenuLabel("tab.fullscreen", null);
  }, [state.user]);

  // With no local page to show there is nothing to be full screen: the mode ends, and the window goes back to how it was.
  useEffect(() => {
    if (!local && state.user) {
      sendFullscreen({ type: "exit" });
    }
  }, [local, state.user]);

  // A page left behind (another tab chosen) or taken out of tab full screen gives up its own element's full screen: the page is asked, and the store does not wait for its answer.
  const was = useRef(state.user);
  useEffect(() => {
    const leftByHim = was.current && !state.user;
    was.current = state.user;
    const page = state.page;
    if (page === null || (page === tab && !leftByHim)) {
      return;
    }
    void browserEngine().evaluate(page, "void (document.fullscreenElement && document.exitFullscreen())").catch(() => undefined);
    if (page !== tab) {
      sendFullscreen({ type: "page", tab: page, on: false });
    }
  }, [state.page, state.user, tab]);

  return state;
}
