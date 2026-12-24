import { openNativePty } from "../../../shared/desktop/pty";
import { NAS } from "../../../shared/api/constants";
import { eventOf, type PtyEvent } from "./frames";

/** One live attachment to a terminal tab's shell. */
export interface PtyLink {
  /** Types bytes into the shell (the page splits nothing; the native side frames them at 64 KiB). */
  input(bytes: Uint8Array): void;
  /** Tells the box the viewport changed. */
  resize(cols: number, rows: number): void;
  /** Detaches; the shell lives on. */
  close(): void;
}

/** Why Nas or the path refused an attachment, with the code Nas gave (`terminal_gone`, `tab_not_terminal`, `not_found`, `pty_dial_failed`, ...). */
export class PtyRefusal extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "PtyRefusal";
  }
}

/** Opens an attachment: resolves once the socket is up, rejects with a {@link PtyRefusal}; every later event goes to `onEvent`. */
export type PtyOpener = (tab: string, cols: number, rows: number, onEvent: (event: PtyEvent) => void) => Promise<PtyLink>;

let installed: PtyOpener | null = null;

/** Replaces the native attachment, for the dev fixtures that have no Tauri shell. */
export function installPtyOpener(next: PtyOpener): void {
  installed = next;
}

function refusalOf(error: unknown): PtyRefusal {
  const text = error instanceof Error ? error.message : String(error);
  const match = /^([a-z_0-9]+): (.*)$/s.exec(text);
  return match === null ? new PtyRefusal("pty_failed", text) : new PtyRefusal(match[1]!, match[2]!);
}

/** The native attachment, dialled from Rust (see `shared/desktop/pty.ts`). */
export const openPty: PtyOpener = async (tab, cols, rows, onEvent) => {
  if (installed !== null) {
    return installed(tab, cols, rows, onEvent);
  }
  const dropped = (error: unknown) => onEvent({ kind: "dropped", reason: refusalOf(error).message });
  try {
    return await openNativePty(new URL(NAS).hostname, tab, cols, rows, (message) => onEvent(eventOf(message)), dropped);
  } catch (error) {
    throw refusalOf(error);
  }
};
