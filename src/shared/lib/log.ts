/** Structured frontend logs aligned with the nas JSON contract. */

type LogSink = (level: string, msg: string, code?: string) => void;
let sink: LogSink | null = null;

/** Sends every line to `next` as well (the desktop app writes them to its log file), so a UI event is in `thaali.log` and not only in the console. */
export function setLogSink(next: LogSink | null): void {
  sink = next;
}

/**
 * Emit one JSON log line to stdout (dev tools). Prefer this over `console.error`
 * so levels and codes stay machine-readable.
 */
export function logLine(
  /** Log level. */
  level: "debug" | "info" | "warn" | "error",
  /** Human message; may include newlines. */
  msg: string,
  /** Optional stable error/event code. */
  code?: string,
): void {
  const payload: Record<string, string> = {
    time: new Date().toISOString(),
    level,
    service: "thaali",
    msg,
  };
  if (code) {
    payload.code = code;
  }
  console.log(JSON.stringify(payload));
  sink?.(level, msg, code);
}
