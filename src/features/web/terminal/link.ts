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

/** Control-C, as the keyboard types it. */
const CTRL_C = new Uint8Array([3]);

/** The terminals on show, by tab: each types into its own attachment. */
const typing = new Map<string, (bytes: Uint8Array) => boolean>();

/** A terminal on show offers its attachment's input, so {@link cancelCommand} types there and opens no second attachment. Returns the function that withdraws it. */
export function offerInput(tab: string, input: (bytes: Uint8Array) => boolean): () => void {
  typing.set(tab, input);
  return () => void (typing.get(tab) === input ? typing.delete(tab) : undefined);
}

/**
 * Cancels what the shell of `tab` is running, as Control-C at its keyboard does: the shell and the tab stay. A terminal on show takes it through its own attachment;
 * for one that is not, an attachment is opened for the one key and closed again. Rejects with a {@link PtyRefusal} when the shell cannot be reached.
 */
export async function cancelCommand(tab: string): Promise<void> {
  if (typing.get(tab)?.(CTRL_C) === true) {
    return;
  }
  const link = await openPty(tab, 80, 24, () => undefined);
  link.input(CTRL_C);
  link.close();
}
