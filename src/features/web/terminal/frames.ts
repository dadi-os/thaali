/** What the native attachment (`src-tauri/src/pty.rs`) hands the page: output as raw bytes, everything else as a small JSON event. */
export type PtyEvent =
  | { kind: "output"; bytes: Uint8Array }
  /** The shell ended: Nas said so before closing the socket. Nothing is retried. */
  | { kind: "closed"; reason: string }
  /** The socket ended without the shell ending (a slow viewer dropped, the path broke, Nas restarted): reattach. */
  | { kind: "dropped"; reason: string };

/**
 * Reads one message of the attachment's channel.
 * @throws when it is neither bytes nor an event this version knows, since silently ignoring a frame would corrupt the screen or hide an ending.
 */
export function eventOf(message: unknown): PtyEvent {
  if (message instanceof ArrayBuffer) {
    return { kind: "output", bytes: new Uint8Array(message) };
  }
  if (ArrayBuffer.isView(message)) {
    return { kind: "output", bytes: new Uint8Array(message.buffer, message.byteOffset, message.byteLength) };
  }
  if (typeof message === "object" && message !== null) {
    const { type, reason } = message as { type?: unknown; reason?: unknown };
    if ((type === "closed" || type === "dropped") && typeof reason === "string") {
      return { kind: type, reason };
    }
  }
  throw new Error(`pty_frame_unknown: ${JSON.stringify(message)?.slice(0, 120)}`);
}

/** The columns and rows of a viewport clamped to what Nas accepts (1 to 1000), so a hidden or collapsing pane never sends a refused size. */
export function clampSize(cols: number, rows: number): { cols: number; rows: number } {
  const within = (n: number) => Math.min(1000, Math.max(1, Math.floor(n)));
  return { cols: within(cols), rows: within(rows) };
}

/** Collects output between animation frames: `push` takes bytes in order, `take` gives everything held as one chunk and empties it. */
export class OutputQueue {
  private chunks: Uint8Array[] = [];
  private held = 0;

  /** Bytes waiting to be written. */
  get size(): number {
    return this.held;
  }

  push(bytes: Uint8Array): void {
    this.chunks.push(bytes);
    this.held += bytes.byteLength;
  }

  take(): Uint8Array {
    const out = new Uint8Array(this.held);
    let at = 0;
    for (const chunk of this.chunks) {
      out.set(chunk, at);
      at += chunk.byteLength;
    }
    this.chunks = [];
    this.held = 0;
    return out;
  }
}
