import type { NasWebTab } from "../../../types/nas";
import type { SessionState, StreamRefusal } from "./session";

/** What the viewport is showing the person, and so what it can say about it. */
export type ViewerStatus =
  | { kind: "connecting" }
  | { kind: "live" }
  /** The connection dropped; the last frame stays and the session is trying again. */
  | { kind: "reconnecting"; error: string }
  | { kind: "failed"; error: string }
  /** Nas will not stream this tab now; retrying by itself would not change that. */
  | { kind: "refused"; code: StreamRefusal }
  /** The tab is frozen: its snapshot stands in, and a click or key wakes it. */
  | { kind: "frozen" }
  | { kind: "waking" }
  /** Waking was refused, such as `busy` when the box has no memory for another workspace. */
  | { kind: "wake-refused"; code: string; message: string }
  | { kind: "crashed"; reason: string | null }
  /** The mesh or Nas is not reachable, so nothing can be shown or sent. */
  | { kind: "unreachable" };

/** The inputs of {@link viewerStatus}. */
export type StatusInput = {
  tab: Pick<NasWebTab, "state" | "crash_reason">;
  /** The live session's state, or null while the tab is not live and none is open. */
  session: SessionState | null;
  meshOnline: boolean;
  /** Why the last wake was refused. */
  wakeRefused: { code: string; message: string } | null;
};

/** Reduces a tab's state, its session and the mesh to the one thing the viewport shows. A tab's own state wins over its session's: a frozen tab has no session to speak of. */
export function viewerStatus({ tab, session, meshOnline, wakeRefused }: StatusInput): ViewerStatus {
  if (!meshOnline) {
    return { kind: "unreachable" };
  }
  switch (tab.state) {
    case "frozen":
      return wakeRefused === null ? { kind: "frozen" } : { kind: "wake-refused", ...wakeRefused };
    case "waking":
      return { kind: "waking" };
    case "crashed":
      return { kind: "crashed", reason: tab.crash_reason ?? null };
    case "live":
      break;
  }
  if (session === null || session.phase === "connecting") {
    return { kind: "connecting" };
  }
  if (session.phase === "reconnecting") {
    return { kind: "reconnecting", error: session.error ?? "the connection dropped" };
  }
  if (session.phase === "failed" && session.refused !== undefined) {
    return { kind: "refused", code: session.refused };
  }
  if (session.phase === "failed") {
    return { kind: "failed", error: session.error ?? "the stream stopped" };
  }
  return { kind: "live" };
}

/** Whether the page can take input in this status: only while it is live. */
export function acceptsInput(status: ViewerStatus): boolean {
  return status.kind === "live";
}
