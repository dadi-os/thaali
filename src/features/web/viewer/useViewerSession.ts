import { useEffect, useState, useSyncExternalStore } from "react";
import { isMeshOnline } from "../../../shared/api";
import { useConnection } from "../../../shared/hooks/useConnection";
import { logLine } from "../../../shared/lib/log";
import { openSession, webTransportChoice } from "./openSession";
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
 * demand through the returned session's `retry`. A session that spent its retries while the mesh was down starts over when the mesh is back, so a dropped tunnel
 * recovers by itself; a refusal from Nas does not. Its state follows the session's own.
 */
export function useViewerSession(tab: string, live: boolean): ViewerSession {
  const visible = useWindowVisible();
  const [held, setHeld] = useState<ViewerSession>({ session: null, state: null });
  useEffect(() => {
    if (!live || !visible) {
      logLine("info", `viewer idle tab=${tab} live=${live} window_visible=${visible}`, "web_viewer_idle");
      setHeld({ session: null, state: null });
      return undefined;
    }
    logLine("info", `viewer connect tab=${tab} transport=${webTransportChoice()}`, "web_viewer_connect");
    const session = openSession(tab);
    let last = "";
    const stop = session.onState((state) => {
      const phase = `${state.phase}${state.refused === undefined ? "" : ` refused=${state.refused}`}`;
      if (phase !== last) {
        last = phase;
        logLine(state.phase === "failed" ? "warn" : "info", `viewer ${phase} tab=${tab}${state.error === undefined ? "" : ` error=${state.error}`}`, state.phase === "failed" ? "web_viewer_failed" : "web_viewer_state");
      }
      setHeld({ session, state });
    });
    setHeld({ session, state: { phase: "connecting" } });
    session.connect();
    return () => {
      stop();
      session.close();
    };
  }, [tab, live, visible]);
  const online = isMeshOnline(useConnection().state);
  const { session, state } = held;
  const stranded = state?.phase === "failed" && state.refused === undefined;
  useEffect(() => {
    if (online && stranded && session !== null) {
      logLine("info", `viewer retry tab=${tab} after the mesh came back`, "web_viewer_retry");
      session.retry();
    }
    // Only the mesh coming back starts it over: a failure while online waits for Retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online]);
  return held;
}
