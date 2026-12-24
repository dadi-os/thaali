import { Channel, invoke } from "@tauri-apps/api/core";

/** One native attachment to a terminal tab's socket (`src-tauri/src/pty.rs`). */
export type NativePty = {
  /** Types bytes into the shell. */
  input: (bytes: Uint8Array) => void;
  /** Tells the box the viewport changed. */
  resize: (cols: number, rows: number) => void;
  /** Detaches; the shell lives on. */
  close: () => void;
};

/**
 * Opens the attachment: Rust dials the box's socket (Nas refuses a webview's `Origin`) and relays its frames to `onMessage`, raw bytes for output and small JSON objects for the rest.
 * Rejects with `<code>: <message>` text when the box refuses or cannot be reached. `onFailure` hears a later command that could not be delivered.
 */
export async function openNativePty(host: string, tab: string, cols: number, rows: number, onMessage: (message: unknown) => void, onFailure: (error: unknown) => void): Promise<NativePty> {
  const events = new Channel<unknown>(onMessage);
  const session = await invoke<number>("pty_open", { host, tab, cols, rows, events });
  const send = (sent: Promise<unknown>) => void sent.catch(onFailure);
  return {
    input: (bytes) => send(invoke("pty_input", bytes, { headers: { session: String(session) } })),
    resize: (nextCols, nextRows) => send(invoke("pty_resize", { session, cols: nextCols, rows: nextRows })),
    close: () => send(invoke("pty_close", { session })),
  };
}
