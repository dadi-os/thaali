import { ApiError } from "../../../shared/api/errors";
import { logLine } from "../../../shared/lib/log";
import type { SessionState, StreamRefusal } from "./session";

/** The statuses that mean Nas will not stream this tab now, which a retry would only repeat (`stream_limit`, `encoder_unavailable`). */
const REFUSALS: Readonly<Record<number, StreamRefusal>> = { 429: "stream_limit", 503: "encoder_unavailable" };

/** Why Nas refused to stream, when `error` is its refusal. */
export function refusalOf(error: unknown): StreamRefusal | undefined {
  return error instanceof ApiError ? REFUSALS[error.status] : undefined;
}

/** Delays before each reconnect after a drop; a connection that delivers a picture starts the list over. */
export const RETRY_MS = [1_000, 2_000, 4_000, 8_000] as const;

/** A promise that resolves after `ms`, or at once when `signal` aborts. */
export const pause = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    });
  });

/** What {@link runAttempts} drives. */
export type RunOptions = {
  signal: AbortSignal;
  retryMs: readonly number[];
  /** One connection: resolves when it ends cleanly, rejects when it drops. `delivered` tells the loop a picture arrived, which resets the backoff. */
  attempt: (delivered: () => void) => Promise<void>;
  state: () => SessionState;
  setState: (state: SessionState) => void;
  /** Names the transport in logs: `stream` or `rtc`. */
  transport: string;
};

/**
 * Keeps a session connected: runs `attempt` again on the bounded backoff after each drop (`reconnecting`, the last picture stays), and ends in `failed`
 * when the retries are spent, when Nas says the tab is gone (404) or frozen (409), or when it refuses to stream at all (429, 503), none of which a retry changes.
 */
export async function runAttempts({ signal, retryMs, attempt, state, setState, transport }: RunOptions): Promise<void> {
  let failures = 0;
  while (!signal.aborted) {
    let message: string;
    try {
      await attempt(() => {
        failures = 0;
      });
      return;
    } catch (error) {
      if (signal.aborted) {
        return;
      }
      message = error instanceof Error ? error.message : String(error);
      const refused = refusalOf(error);
      if (refused !== undefined) {
        logLine("warn", `tab ${transport} refused: ${message}`, `web_${transport}_refused`);
        setState({ phase: "failed", error: message, refused, inputDown: state().inputDown });
        return;
      }
      if (error instanceof ApiError && (error.status === 404 || error.status === 409)) {
        setState({ phase: "failed", error: message, inputDown: state().inputDown });
        return;
      }
    }
    const delay = retryMs[failures];
    if (delay === undefined) {
      logLine("error", `tab ${transport} failed: ${message}`, `web_${transport}_failed`);
      setState({ phase: "failed", error: message, inputDown: state().inputDown });
      return;
    }
    logLine("warn", `tab ${transport} dropped: ${message}; retrying in ${delay}ms`, `web_${transport}_retry`);
    setState({ phase: "reconnecting", error: message, inputDown: state().inputDown });
    failures += 1;
    await pause(delay, signal);
  }
}
