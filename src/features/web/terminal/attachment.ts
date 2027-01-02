import { logLine } from "../../../shared/lib/log";
import type { PtyEvent } from "./frames";
import { PtyRefusal, type PtyLink, type PtyOpener } from "./link";

/** Where a terminal tab's attachment stands. `reconnecting` keeps the screen and says why and when it tries next; `gone` (the session vanished) and `ended` (the shell exited) are final and different. */
export type AttachPhase =
  | { phase: "connecting" }
  | { phase: "live" }
  | { phase: "reconnecting"; attempt: number; reason: string; delayMs: number }
  | { phase: "gone" }
  | { phase: "ended" }
  | { phase: "offline" }
  /** The box has no socket for terminals (405 or 501): it predates live terminals. */
  | { phase: "unsupported" }
  | { phase: "failed"; code: string; message: string };

/** The waits before each reattach (ms): quick first, then 15 s, eight tries in all (about a minute and a half) before the tab asks for a Retry. */
export const RECONNECT_MS = [500, 1000, 2000, 4000, 8000, 15_000, 15_000, 15_000] as const;
/** How long an attachment must hold before its failures stop counting against the tries, so a box that drops every viewer at once cannot loop forever. */
export const STABLE_MS = 10_000;

/** What an attachment needs from its surroundings. */
export type AttachmentDeps = {
  tab: string;
  open: PtyOpener;
  /** The viewport now. */
  size: () => { cols: number; rows: number };
  /** Bytes for the screen; `replay` is true for the first frame of an attachment, which redraws the whole screen. */
  onOutput: (bytes: Uint8Array, replay: boolean) => void;
  now?: () => number;
};

/** How a refusal at the handshake is treated: the shell is gone, the box is old, it can never work, or it may work in a moment. */
export function classify(refusal: PtyRefusal): "gone" | "unsupported" | "failed" | "transient" {
  if (refusal.code === "terminal_gone") {
    return "gone";
  }
  if (refusal.code === "pty_http_405" || refusal.code === "pty_http_501") {
    return "unsupported";
  }
  if (refusal.code === "tab_not_terminal" || refusal.code === "invalid_request" || /^pty_http_4/.test(refusal.code)) {
    return "failed";
  }
  return "transient";
}

/**
 * One terminal tab's attachment: attaches, relays output, takes input only while live, and reattaches by itself with bounded, logged backoff when the socket drops.
 * Every attachment starts with Nas's replay, so `onOutput(_, true)` tells the screen to start over rather than append what it already shows.
 */
export class Attachment {
  private state: AttachPhase = { phase: "connecting" };
  private listeners = new Set<() => void>();
  private link: PtyLink | null = null;
  private generation = 0;
  private attempts = 0;
  private liveSince: number | null = null;
  private replay = true;
  private online = true;
  private disposed = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly deps: AttachmentDeps) {}

  getState = (): AttachPhase => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** Attaches for the first time. */
  start(): void {
    this.attach();
  }

  /** Types into the shell; false when not live, so nothing typed while detached is held back and replayed later. */
  input(bytes: Uint8Array): boolean {
    if (this.state.phase !== "live" || this.link === null) {
      return false;
    }
    this.link.input(bytes);
    return true;
  }

  resize(cols: number, rows: number): void {
    this.link?.resize(cols, rows);
  }

  /** The mesh went away or came back: an attachment waits for it rather than counting tries against a path that cannot work. */
  setOnline(online: boolean): void {
    if (this.online === online || this.disposed) {
      return;
    }
    this.online = online;
    if (!online) {
      this.detach();
      if (this.state.phase !== "gone" && this.state.phase !== "ended") {
        this.set({ phase: "offline" });
      }
    } else if (this.state.phase === "offline") {
      this.attempts = 0;
      this.attach();
    }
  }

  /** Tries again after a failure or an unsupported answer, from the first wait. */
  retry(): void {
    if (this.state.phase === "failed" || this.state.phase === "unsupported") {
      this.attempts = 0;
      this.attach();
    }
  }

  /** Output cannot be drawn as fast as it arrives: leave and come back, which replays, as Nas does to a viewer that falls behind. */
  resync(reason: string): void {
    if (this.state.phase === "live") {
      this.detach();
      this.lost(reason, "pty_slow");
    }
  }

  /** The box has started the tab's shell again: attaches to it, from the first wait. */
  restart(): void {
    this.attempts = 0;
    this.attach();
  }

  /** The box now says the session is gone (the tab's own state): there is nothing to reattach to. */
  markGone(): void {
    if (this.state.phase !== "gone" && this.state.phase !== "ended") {
      this.detach();
      this.set({ phase: "gone" });
    }
  }

  dispose(): void {
    this.disposed = true;
    this.detach();
    this.listeners.clear();
  }

  private set(next: AttachPhase): void {
    this.state = next;
    for (const listener of this.listeners) {
      listener();
    }
  }

  private detach(): void {
    this.generation += 1;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.link?.close();
    this.link = null;
  }

  private attach(): void {
    this.detach();
    if (this.state.phase !== "reconnecting") {
      this.set({ phase: "connecting" });
    }
    const generation = this.generation;
    const { cols, rows } = this.deps.size();
    this.replay = true;
    this.deps
      .open(this.deps.tab, cols, rows, (event) => this.hear(generation, event))
      .then(
        (link) => {
          if (generation !== this.generation) {
            link.close();
            return;
          }
          this.link = link;
          this.liveSince = (this.deps.now ?? Date.now)();
          this.set({ phase: "live" });
          const latest = this.deps.size();
          if (latest.cols !== cols || latest.rows !== rows) {
            link.resize(latest.cols, latest.rows);
          }
        },
        (error: unknown) => {
          if (generation === this.generation) {
            this.refused(error instanceof PtyRefusal ? error : new PtyRefusal("pty_failed", error instanceof Error ? error.message : String(error)));
          }
        },
      );
  }

  private hear(generation: number, event: PtyEvent): void {
    if (generation !== this.generation) {
      return;
    }
    if (event.kind === "output") {
      this.deps.onOutput(event.bytes, this.replay);
      this.replay = false;
    } else if (event.kind === "closed") {
      this.detach();
      logLine("info", `terminal ${this.deps.tab} ended: ${event.reason}`, "pty_ended");
      this.set({ phase: "ended" });
    } else {
      this.link = null;
      this.lost(event.reason);
    }
  }

  private refused(refusal: PtyRefusal): void {
    const kind = classify(refusal);
    if (kind === "transient") {
      this.lost(refusal.message, refusal.code);
    } else if (kind === "gone") {
      this.set({ phase: "gone" });
    } else if (kind === "unsupported") {
      logLine("warn", `terminal ${this.deps.tab}: the box has no pty route (${refusal.code})`, "pty_unsupported");
      this.set({ phase: "unsupported" });
    } else {
      logLine("error", `terminal ${this.deps.tab} refused: ${refusal.code}: ${refusal.message}`, "pty_refused");
      this.set({ phase: "failed", code: refusal.code, message: refusal.message });
    }
  }

  /** The attachment was lost: wait and reattach, or give up after {@link RECONNECT_MS} runs out. */
  private lost(reason: string, code = "pty_dropped"): void {
    if (this.liveSince !== null && (this.deps.now ?? Date.now)() - this.liveSince >= STABLE_MS) {
      this.attempts = 0;
    }
    this.liveSince = null;
    if (!this.online) {
      this.set({ phase: "offline" });
      return;
    }
    const delayMs = RECONNECT_MS[this.attempts];
    if (delayMs === undefined) {
      logLine("error", `terminal ${this.deps.tab}: gave up reattaching after ${RECONNECT_MS.length} tries: ${reason}`, "pty_gave_up");
      this.set({ phase: "failed", code, message: reason });
      return;
    }
    this.attempts += 1;
    logLine("warn", `terminal ${this.deps.tab}: reattaching in ${delayMs} ms (try ${this.attempts}): ${reason}`, "pty_reconnect");
    this.set({ phase: "reconnecting", attempt: this.attempts, reason, delayMs });
    this.timer = setTimeout(() => this.attach(), delayMs);
  }
}
