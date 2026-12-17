import { ApiError } from "../../../shared/api/errors";
import type { ViewportMessage } from "./protocol";
import type { StreamRefusal } from "./session";

/** Longest wait for the viewer to report its size before a stream opens at the server's default size. */
export const VIEWPORT_WAIT_MS = 1_000;

/** The statuses that mean Nas will not stream this tab now, which a retry would only repeat (`stream_limit`, `encoder_unavailable`). */
const REFUSALS: Readonly<Record<number, StreamRefusal>> = { 429: "stream_limit", 503: "encoder_unavailable" };

/** Why Nas refused to stream, when `error` is its refusal. */
export function refusalOf(error: unknown): StreamRefusal | undefined {
  return error instanceof ApiError ? REFUSALS[error.status] : undefined;
}

/**
 * Holds the newest `viewport` message the viewer sent, so a session that has not opened its picture yet can set the size first (`PUT .../viewport`) and
 * then tell what changed since. `known` resolves once the viewer has reported a size, or after `waitMs`.
 */
export function createViewportGate(waitMs: number) {
  let latest: ViewportMessage | null = null;
  let wake: (() => void) | null = null;
  return {
    /** Remembers a viewport message. */
    set(message: ViewportMessage): void {
      latest = message;
      wake?.();
    },
    /** The newest one, or null before any. */
    get latest(): ViewportMessage | null {
      return latest;
    },
    /** Resolves when a size is known, `waitMs` has passed or `signal` aborts. */
    known(signal: AbortSignal): Promise<void> {
      if (latest !== null) {
        return Promise.resolve();
      }
      return new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          wake = null;
          resolve();
        };
        const timer = setTimeout(done, waitMs);
        wake = done;
        signal.addEventListener("abort", done);
      });
    },
  };
}
