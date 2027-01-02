import type { NasWebTree } from "../../../types/nas";
import { ApiError, NotSentError } from "../errors";

/** One open socket to Nas's `GET /sync`, as the link drives it. */
export type LinkSocket = {
  /** Writes frames in order. Frames given in one call leave together. */
  send: (frames: string[]) => void;
  /** Closes the socket; with `bye` Nas is told first that the device is leaving on purpose. */
  close: (bye?: boolean) => void;
};

/** Why a socket ended, or was never opened. */
export type LinkClosed = {
  /** The HTTP status Nas answered instead of upgrading, when it did. */
  status?: number;
  /** The body of that answer. */
  body?: string;
  /** The WebSocket close code, 0 when there was none. */
  code: number;
  reason: string;
};

/** What a socket tells the link. `onFrame` gets Nas's frames decoded, in the order it sent them. */
export type LinkHandlers = { onOpen: () => void; onFrame: (frame: unknown) => void; onClose: (closed: LinkClosed) => void };

/** Opens a socket to `GET /sync?<query>`: the desktop app dials from Rust (`shared/desktop/boxLink.ts`), the dev server from fixtures. */
export type LinkDial = (query: string, handlers: LinkHandlers) => LinkSocket;

/** One entity a commit upserts or removes, as Nas lists them in the order to apply. */
export type LinkChange = { type: "tab_upsert" | "folder_upsert" | "workspace_upsert" | "tab_remove" | "folder_remove" | "workspace_remove"; tab?: unknown; folder?: unknown; workspace?: unknown; id?: string };

/** What the link hands on, in the order Nas sent it. */
export type LinkMessage =
  /** The socket is up and Nas said hello: `resumed` when only what was missed follows, else a snapshot does. */
  | { type: "open"; resumed: boolean }
  | { type: "snapshot"; rev: number; tree: unknown }
  | { type: "commit"; rev: number; changes: LinkChange[] }
  /** A `tab_state` event's body. */
  | { type: "state"; state: unknown }
  /** Any other event of Nas's, as `GET /events` carries it. */
  | { type: "event"; event: unknown }
  /** The socket is gone; the link is dialling again. */
  | { type: "down" }
  /** Nas has no `GET /sync`: the box is older than this app. */
  | { type: "unsupported" };

/** What the link needs from its surroundings. */
export type LinkDeps = {
  dial: LinkDial;
  /** This device's id, the one the box knows it by (`deviceId`). */
  client: string;
  /** The app version, which Nas logs with the connection. */
  version: string;
  /** Nas's base URL, for the errors an op is refused with. */
  baseUrl: string;
  now: () => number;
  setTimeout: (run: () => void, ms: number) => unknown;
  clearTimeout: (timer: unknown) => void;
  random: () => number;
  log: (level: "info" | "warn", message: string, code: string) => void;
};

/** How long a reader waits for a tree the link does not hold yet. */
const TREE_WAIT_MS = 15_000;

/**
 * The browsing tree as the link has brought it: the last snapshot with every commit and tab state since applied (`features/web/data/linkFeed.ts` applies them and puts each result here). It can be
 * read while the link is up; a reader that comes while it is down, or before the first snapshot, waits for the link.
 */
export class HeldTree {
  private tree: NasWebTree | null = null;
  private live = false;
  private refusal: Error | null = null;
  private waiting: Array<{ resolve: (tree: NasWebTree) => void; reject: (error: unknown) => void; timer: ReturnType<typeof setTimeout> }> = [];

  /** The tree last put here, current or not. */
  get current(): NasWebTree | null {
    return this.tree;
  }

  /** Takes the tree as it now is. */
  set(tree: NasWebTree): void {
    this.tree = tree;
    this.follows();
  }

  /** The link is up and what is held follows Nas again. */
  follows(): void {
    if (this.tree === null) {
      return;
    }
    this.live = true;
    this.refusal = null;
    const tree = this.tree;
    this.waiting.splice(0).forEach((reader) => {
      clearTimeout(reader.timer);
      reader.resolve(tree);
    });
  }

  /** The link is down: what is held may be behind. With `refusal` every reader is refused with it until the link is up again. */
  lost(refusal: Error | null = null): void {
    this.live = false;
    this.refusal = refusal;
    if (refusal !== null) {
      this.waiting.splice(0).forEach((reader) => {
        clearTimeout(reader.timer);
        reader.reject(refusal);
      });
    }
  }

  /** The tree as Nas holds it: at once while the link is up, else when it next is. Rejects when that takes longer than 15 s, or with what the box refused the link with. */
  read(): Promise<NasWebTree> {
    if (this.live && this.tree !== null) {
      return Promise.resolve(this.tree);
    }
    if (this.refusal !== null) {
      return Promise.reject(this.refusal);
    }
    return new Promise((resolve, reject) => {
      const reader = {
        resolve,
        reject,
        timer: setTimeout(() => {
          this.waiting = this.waiting.filter((held) => held !== reader);
          reject(new Error(`the box did not send the browsing tree within ${TREE_WAIT_MS / 1000}s`));
        }, TREE_WAIT_MS),
      };
      this.waiting.push(reader);
    });
  }
}

type Pending = { id: string; frame: string; resolve: (result: unknown) => void; reject: (error: unknown) => void };

/** The wait before redial number `attempt` (0, 1, ...): at once, then 0.5 s doubling to 15 s, each shortened by up to half so devices do not return together. */
export function redialMs(attempt: number, random: number): number {
  return attempt === 0 ? 0 : Math.round(Math.min(500 * 2 ** (attempt - 1), 15_000) * (0.5 + random / 2));
}

/** How long an asked-for pong may take: four smoothed round trips, and never under a second. */
export function probeDeadlineMs(srtt: number | null): number {
  return Math.max(1000, 4 * (srtt ?? 0));
}

/** Whether a nack's status is a failure that sending the op again can cure; Nas applies nothing the device sent after such an op (`LinkRetryable` in Nas). */
export function isRetryableStatus(status: number): boolean {
  return status >= 500 || status === 408 || status === 429;
}

/**
 * The device's one connection to Nas for what it mirrors (`GET /sync`, `nas/service/web/testdata/contract.md`): the tree as commits, tab state and the other events coming down, its own changes going
 * up as ops, and its presence. It keeps the socket up (redial with backoff, resume from the revision it holds), sends ops the moment they are made without waiting for earlier answers, and sends the
 * ones still unanswered again, in order and under the same ids, on the next socket. It holds no tree: every snapshot and commit is handed to the listeners as it arrives.
 */
export class NasLink {
  private socket: LinkSocket | null = null;
  private open = false;
  private wanted = false;
  private boot = "";
  private rev: number | null = null;
  /** Ops sent or waiting to be, oldest first, until Nas answers each. */
  private pending: Pending[] = [];
  private loaded: string[] | null = null;
  private attempt = 0;
  private redial: unknown = null;
  private srtt: number | null = null;
  private probe: { t: number; timer: unknown } | null = null;
  private seq = 0;
  private unsupported = false;
  private readonly listeners = new Set<(message: LinkMessage) => void>();
  /** The browsing tree the link has brought. */
  readonly held = new HeldTree();

  constructor(private readonly deps: LinkDeps) {}

  /** Hears every message from here on; returns the unsubscribe function. */
  subscribe(listener: (message: LinkMessage) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** Whether Nas has said hello on the socket that is up. */
  get connected(): boolean {
    return this.open;
  }

  /** Whether the box answered that it has no link (it is older than this app). */
  get boxTooOld(): boolean {
    return this.unsupported;
  }

  /** The smoothed round trip to Nas in ms, once one was measured. */
  get roundTripMs(): number | null {
    return this.srtt;
  }

  /** Brings the link up and keeps it up. */
  start(): void {
    if (!this.wanted) {
      this.wanted = true;
      this.attempt = 0;
      this.dial();
    }
  }

  /** Takes the link down. With `bye` the box lets go at once of what this device had loaded; without, it keeps it for its grace, as for a dropped connection. */
  stop(bye: boolean): void {
    this.wanted = false;
    this.clearRedial();
    this.drop(bye);
  }

  /** Forgets the revision held and reconnects, so a snapshot follows: for a listener whose tree cannot follow what arrived. */
  resync(): void {
    this.rev = null;
    if (this.wanted) {
      this.drop(false);
      this.attempt = 0;
      this.dial();
    }
  }

  /**
   * Asks the box for one change and resolves with what its route answers once it is acked; by then every commit the change made has been handed to the listeners. It is written at once when the link is
   * up and otherwise when it next is; either way it stays queued, and is sent again under the same `id` after a reconnect, until Nas answers. A refusal rejects with an {@link ApiError} carrying the
   * route's status and body. When an earlier op fails in a way that may be retried, Nas applies none of the ops after it: those reject with {@link NotSentError}, to be asked again after the failed one.
   * Aborting `signal` gives up on the answer and, if the op has not left, on the op.
   */
  op<T>(kind: string, fields: { target?: string; workspace?: string; pane?: string; body?: unknown }, options: { id?: string; signal?: AbortSignal } = {}): Promise<T> {
    const id = options.id ?? this.mintOpId();
    const frame = JSON.stringify({ type: "op", id, kind, ...fields });
    return new Promise<T>((resolve, reject) => {
      const entry: Pending = { id, frame, resolve: resolve as (result: unknown) => void, reject };
      this.pending.push(entry);
      options.signal?.addEventListener("abort", () => {
        if (this.pending.includes(entry)) {
          this.pending = this.pending.filter((held) => held !== entry);
          reject(options.signal!.reason ?? new Error("aborted"));
        }
      });
      if (this.open) {
        this.socket!.send([frame]);
      }
    });
  }

  /** An id for one change: unique to this device for good, so the box can tell a resend from a new change. */
  mintOpId(): string {
    this.seq += 1;
    return `${this.deps.client.slice(-8)}-${this.deps.now().toString(36)}-${this.seq.toString(36)}`;
  }

  /** Says which tabs this device has loaded, the whole set: sent when it differs from the last one said, and first on every socket. */
  setLoaded(tabs: readonly string[]): void {
    const next = [...tabs].sort();
    if (this.loaded !== null && this.loaded.length === next.length && this.loaded.every((id, at) => id === next[at])) {
      return;
    }
    this.loaded = next;
    if (this.open) {
      this.socket!.send([JSON.stringify({ type: "loaded", tabs: next })]);
    }
  }

  /**
   * Finds out now whether the link is alive, for the moments it may have died unnoticed (the window shown again, the machine awake, the network changed): a ping that must be answered within
   * {@link probeDeadlineMs}, else the socket is dropped and dialled again at once. A link that is already down is dialled without waiting out its backoff. Nothing is read again when the answer comes.
   */
  check(): void {
    if (!this.wanted) {
      return;
    }
    if (!this.open) {
      if (this.socket === null) {
        this.clearRedial();
        this.dial();
      }
      return;
    }
    if (this.probe !== null) {
      return;
    }
    const t = this.deps.now();
    const timer = this.deps.setTimeout(() => {
      this.probe = null;
      this.deps.log("warn", `the box did not answer a ping within ${probeDeadlineMs(this.srtt)} ms; reconnecting`, "nas_link_probe_failed");
      this.drop(false);
      this.lost();
    }, probeDeadlineMs(this.srtt));
    this.probe = { t, timer };
    this.socket!.send([JSON.stringify({ type: "ping", t })]);
  }

  private emit(message: LinkMessage): void {
    this.listeners.forEach((listener) => listener(message));
  }

  private clearRedial(): void {
    if (this.redial !== null) {
      this.deps.clearTimeout(this.redial);
      this.redial = null;
    }
  }

  private clearProbe(): void {
    if (this.probe !== null) {
      this.deps.clearTimeout(this.probe.timer);
      this.probe = null;
    }
  }

  /** Lets go of the socket without hearing of its end. */
  private drop(bye: boolean): void {
    const socket = this.socket;
    this.socket = null;
    this.clearProbe();
    if (this.open) {
      this.open = false;
      this.held.lost();
      this.emit({ type: "down" });
    }
    socket?.close(bye);
  }

  /** The socket is gone and the link is still wanted: dial again, at once the first time and then with backoff. */
  private lost(): void {
    if (!this.wanted || this.redial !== null || this.socket !== null) {
      return;
    }
    const wait = this.unsupported ? 15_000 : redialMs(this.attempt, this.deps.random());
    this.attempt += 1;
    this.redial = this.deps.setTimeout(() => {
      this.redial = null;
      this.dial();
    }, wait);
  }

  private dial(): void {
    const resume = this.rev === null || this.boot === "" ? "" : `&boot=${encodeURIComponent(this.boot)}&rev=${this.rev}`;
    const query = `v=1&client=${encodeURIComponent(this.deps.client)}${resume}&app=thaali&ver=${encodeURIComponent(this.deps.version)}`;
    const socket: LinkSocket = this.deps.dial(query, {
      onOpen: () => {
        if (this.socket !== socket) {
          return;
        }
        // Everything the box is owed leaves with the first write, before it has said a word: what is loaded here, the ops it has not answered, and a ping that times the round trip.
        const t = this.deps.now();
        this.probe = { t, timer: null };
        socket.send([...(this.loaded === null ? [] : [JSON.stringify({ type: "loaded", tabs: this.loaded })]), ...this.pending.map((entry) => entry.frame), JSON.stringify({ type: "ping", t })]);
      },
      onFrame: (frame) => {
        if (this.socket === socket) {
          this.take(frame);
        }
      },
      onClose: (closed) => {
        if (this.socket !== socket) {
          return;
        }
        this.socket = null;
        this.clearProbe();
        const wasOpen = this.open;
        this.open = false;
        if (closed.status === 404 || closed.status === 405) {
          if (!this.unsupported) {
            this.unsupported = true;
            this.deps.log("warn", "the box has no sync link (GET /sync): it is older than this app", "nas_link_unsupported");
            this.held.lost(new ApiError("HTTP 404: the box has no sync link", this.deps.baseUrl, "sync", 404));
            this.emit({ type: "unsupported" });
          }
        } else if (closed.code !== 1000) {
          this.deps.log("warn", `the link to the box closed${closed.code === 0 ? "" : ` (${closed.code})`}: ${closed.status === undefined ? closed.reason : `HTTP ${closed.status} ${closed.body ?? ""}`}`, "nas_link_closed");
        }
        if (wasOpen) {
          this.held.lost();
          this.emit({ type: "down" });
        }
        this.lost();
      },
    });
    this.socket = socket;
  }

  private take(frame: unknown): void {
    if (typeof frame !== "object" || frame === null) {
      return;
    }
    const f = frame as { type?: string; [field: string]: unknown };
    switch (f.type) {
      case "welcome":
        this.boot = String(f.boot);
        this.open = true;
        this.attempt = 0;
        this.unsupported = false;
        if (f.resumed === true) {
          this.held.follows();
        } else {
          this.rev = null;
        }
        this.emit({ type: "open", resumed: f.resumed === true });
        return;
      case "snapshot":
        this.rev = f.rev as number;
        this.emit({ type: "snapshot", rev: this.rev, tree: f.tree });
        return;
      case "commit":
        this.rev = f.rev as number;
        this.emit({ type: "commit", rev: this.rev, changes: f.changes as LinkChange[] });
        return;
      case "state":
        this.emit({ type: "state", state: f.state });
        return;
      case "event":
        this.emit({ type: "event", event: f.event });
        return;
      case "ack":
        this.settle(String(f.id), (entry) => entry.resolve(f.result));
        return;
      case "nack": {
        const status = Number(f.status);
        const error = new ApiError(`HTTP ${status}: ${JSON.stringify({ error: { type: f.code, message: f.message } })}`, this.deps.baseUrl, String(f.id), status);
        const at = this.pending.findIndex((entry) => entry.id === f.id);
        const after = at < 0 || !isRetryableStatus(status) ? [] : this.pending.slice(at + 1);
        this.settle(String(f.id), (entry) => entry.reject(error));
        // Nas applied nothing sent after an op that may be retried; whoever asked for those asks again, after it.
        this.pending = this.pending.filter((entry) => !after.includes(entry));
        after.forEach((entry) => entry.reject(new NotSentError("an earlier change has to be sent again first")));
        return;
      }
      case "ping":
        this.socket?.send([JSON.stringify({ type: "pong", t: f.t })]);
        return;
      case "pong":
        if (this.probe !== null && this.probe.t === f.t) {
          const sample = this.deps.now() - this.probe.t;
          this.srtt = this.srtt === null ? sample : Math.round(0.8 * this.srtt + 0.2 * sample);
          this.clearProbe();
        }
        return;
    }
  }

  private settle(id: string, done: (entry: Pending) => void): void {
    const entry = this.pending.find((held) => held.id === id);
    if (entry !== undefined) {
      this.pending = this.pending.filter((held) => held !== entry);
      done(entry);
    }
  }
}
