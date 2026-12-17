import { useEffect, useState, useSyncExternalStore } from "react";
import { openSession } from "./openSession";
import type { Session, SessionState } from "./session";

const subscribeVisible = (listener: () => void) => {
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener("visibilitychange", listener);
};

/** Whether the window is showing: a hidden window stops its stream and picks it up again when shown (frontend.md row 4). */
function useWindowVisible(): boolean {
  return useSyncExternalStore(subscribeVisible, () => document.visibilityState === "visible");
}

/** What {@link useViewerSession} holds. */
export type ViewerSession = { session: Session | null; state: SessionState | null };

/**
 * The tab's live session while `live` and the window shows: opened and connected when both turn true, closed when either turns false or the tab changes, and retried on
 * demand through the returned session's `retry`. Its state follows the session's own.
 */
export function useViewerSession(tab: string, live: boolean): ViewerSession {
  const visible = useWindowVisible();
  const [held, setHeld] = useState<ViewerSession>({ session: null, state: null });
  useEffect(() => {
    if (!live || !visible) {
      setHeld({ session: null, state: null });
      return undefined;
    }
    const session = openSession(tab);
    const stop = session.onState((state) => setHeld({ session, state }));
    setHeld({ session, state: { phase: "connecting" } });
    session.connect();
    return () => {
      stop();
      session.close();
    };
  }, [tab, live, visible]);
  return held;
}
