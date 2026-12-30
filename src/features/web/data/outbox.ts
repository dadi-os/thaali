import { ApiError } from "../../../shared/api/errors";
import type { NasWebTabTarget } from "../../../shared/api/nas/web";
import type { NasWebFolder, NasWebTab, NasWebWorkspace } from "../../../types/nas";

/** The field a patch carries that Nas takes alone (a file tab's view state or current path): such a patch never merges with another change to the tab, only with a newer one of the same field. */
function aloneKey(op: OutboxOp): "view_state" | "path" | null {
  return op.kind === "patch" ? ("view_state" in op.body ? "view_state" : "path" in op.body ? "path" : null) : null;
}

/** A change to the box that was already applied on screen and still has to reach Nas. Every kind is safe to send twice. */
export type OutboxOp =
  | { kind: "delete"; id: string }
  | { kind: "close"; id: string }
  | { kind: "patch"; id: string; body: Record<string, unknown> }
  | { kind: "local"; id: string; body: Record<string, unknown> }
  | { kind: "workspace"; id: string; body: Record<string, unknown> }
  /** Makes a tab the device already shows, under the id the device made for it. `tab` is what the device shows meanwhile. */
  | { kind: "create"; id: string; workspace: string; body: Record<string, unknown>; tab: NasWebTab }
  /** Turns a new tab the device already shows as `tab` into that page, file or terminal, in place. */
  | { kind: "become"; id: string; body: NasWebTabTarget; tab: NasWebTab }
  | { kind: "opened"; id: string }
  /** Makes a workspace the device already shows under a temporary id (`workspace`, until the box answers with its own). */
  | { kind: "newWorkspace"; id: string; body: { name: string }; workspace: NasWebWorkspace }
  /** Makes a folder the device already shows, under the id the device made for it (`f-` and 8 hex digits). `folder` is what the device shows meanwhile. */
  | { kind: "newFolder"; id: string; workspace: string; body: { id: string; name: string }; folder: NasWebFolder }
  /** Renames, repositions or rebinds a folder. */
  | { kind: "folder"; id: string; body: Record<string, unknown> };

type Entry = { op: OutboxOp; label: string; attempts: number; failed: string | null; done: Array<() => void>; fail?: (error: unknown) => boolean | void };

/** What the queue needs from its surroundings; the app's own are in {@link webOutbox}. */
export type OutboxDeps = {
  send: (op: OutboxOp) => Promise<unknown>;
  sleep: (ms: number) => Promise<void>;
  storage: Pick<Storage, "getItem" | "setItem">;
  /** The queue is retrying: one quiet notice, however many changes wait. */
  reconnecting: () => void;
  /** The queue is empty again. */
  settled: () => void;
  /** A note of where a file tab was left was given up on: it is logged and not shown. */
  dropped: (label: string, error: unknown) => void;
  /** A change finally could not be reconciled. */
  failed: (label: string, error: unknown, retry: () => void) => void;
};

const STORE = "thaali.webOutbox";
/** Sends before a change is given up on (with Retry offered): about a minute of backing off. */
export const MAX_ATTEMPTS = 7;

/** The wait before retry number `attempt` (1, 2, ...): 1 s doubling to 15 s. */
export function backoffMs(attempt: number): number {
  return Math.min(1000 * 2 ** (attempt - 1), 15_000);
}

/** Whether a failure is the box or the tunnel being unreachable, which retrying can cure. A refusal (a 4xx other than 408 and 429) is final. */
export function isTransient(error: unknown): boolean {
  return !(error instanceof ApiError) || error.status >= 500 || error.status === 408 || error.status === 429;
}

/**
 * The persistent retry queue behind the browser sidebar's changes. A change is applied on screen first and queued here; it is sent in order with bounded
 * backoff, survives a restart, and a 404 counts as sent (the tab it was about is gone, which is what was wanted). While anything waits there is one
 * `reconnecting` notice; only a change that runs out of attempts or is refused is reported, with a way to try again.
 */
export class Outbox {
  private entries: Entry[] = [];
  private running = false;
  private listeners = new Set<() => void>();
  private version = 0;

  constructor(private readonly deps: OutboxDeps) {
    try {
      const saved = JSON.parse(deps.storage.getItem(STORE) ?? "[]") as { op: OutboxOp; label: string }[];
      this.entries = saved.map((entry) => ({ ...entry, attempts: 0, failed: null, done: [] }));
    } catch {
      this.entries = [];
    }
    if (this.entries.length > 0) {
      void this.run();
    }
  }

  /** Queues `op`; `done` runs once it has reached Nas. A patch to a tab that is already queued is merged into it, so a drag and a pin are one request; a view state or a current path is the exception, and a newer one replaces the older. */
  enqueue(op: OutboxOp, label: string, done?: () => void, fail?: (error: unknown) => boolean | void): void {
    if ((op.kind === "delete" || op.kind === "close") && this.dropUnsent(op.id)) {
      done?.();
      this.changed();
      return;
    }
    const same = this.entries.find((entry) => entry.failed === null && entry.attempts === 0 && entry.op.kind === op.kind && entry.op.id === op.id && op.kind !== "delete" && op.kind !== "close" && aloneKey(entry.op) === aloneKey(op));
    if (same !== undefined && (op.kind === "patch" || op.kind === "local" || op.kind === "workspace" || op.kind === "folder") && (same.op.kind === "patch" || same.op.kind === "local" || same.op.kind === "workspace" || same.op.kind === "folder")) {
      same.op = { ...same.op, body: { ...same.op.body, ...op.body } } as OutboxOp;
      if (done !== undefined) same.done.push(done);
    } else {
      this.entries.push({ op, label, attempts: 0, failed: null, done: done === undefined ? [] : [done], fail });
    }
    this.changed();
    void this.run();
  }

  /**
   * Deleting or closing a tab whose create has not been sent leaves nothing to tell the box: the create and everything queued after it for that tab are dropped.
   * True when that was the case. A create already on its way is left to land, and the delete follows it.
   */
  private dropUnsent(id: string): boolean {
    const creating = this.entries.findIndex((entry) => entry.op.kind === "create" && entry.op.id === id);
    if (creating < 0 || (this.running && creating === this.entries.findIndex((e) => e.failed === null))) {
      return false;
    }
    this.entries = this.entries.filter((entry) => entry.op.id !== id);
    return true;
  }

  /** The tabs the device shows whose create has not reached the box yet, for a tree read from the box meanwhile to keep. */
  creating(): NasWebTab[] {
    return this.entries.flatMap((entry) => (entry.op.kind === "create" && entry.failed === null ? [entry.op.tab] : []));
  }

  /** The tabs the device shows as what they became while the box still holds a new tab, for a tree read meanwhile to keep. */
  becoming(): NasWebTab[] {
    return this.entries.flatMap((entry) => (entry.op.kind === "become" && entry.failed === null ? [entry.op.tab] : []));
  }

  /** The folders the device shows whose create has not reached the box yet, for a tree read from the box meanwhile to keep. */
  creatingFolders(): NasWebFolder[] {
    return this.entries.flatMap((entry) => (entry.op.kind === "newFolder" && entry.failed === null ? [entry.op.folder] : []));
  }

  /** The workspaces the device shows whose create has not reached the box yet; `failed` is true once the queue has given up on one (it waits for Retry or Discard). */
  creatingWorkspaces(): { workspace: NasWebWorkspace; failed: boolean }[] {
    return this.entries.flatMap((entry) => (entry.op.kind === "newWorkspace" ? [{ workspace: entry.op.workspace, failed: entry.failed !== null }] : []));
  }

  /** Drops a workspace create that has not reached the box (the card's Discard). */
  discard(id: string): void {
    this.entries = this.entries.filter((entry) => !(entry.op.kind === "newWorkspace" && entry.op.id === id));
    this.changed();
  }

  /** Takes a queued delete back before it was sent (Undo). True when it was still waiting. */
  cancelDelete(id: string): boolean {
    const at = this.entries.findIndex((entry) => entry.op.kind === "delete" && entry.op.id === id && entry.attempts === 0);
    if (at < 0 || this.running && at === 0) {
      return false;
    }
    this.entries.splice(at, 1);
    this.changed();
    return true;
  }

  /** The tabs whose deletion is queued: the tree on screen leaves them out even when it is read again meanwhile. */
  deleting(): ReadonlySet<string> {
    return new Set(this.entries.filter((entry) => entry.op.kind === "delete" || entry.op.kind === "close").map((entry) => entry.op.id));
  }

  /** Tries the changes that gave up again. */
  retry(): void {
    this.entries.forEach((entry) => {
      entry.failed = null;
      entry.attempts = 0;
    });
    void this.run();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  snapshot(): number {
    return this.version;
  }

  /** How many changes still wait to be sent. */
  get pending(): number {
    return this.entries.filter((entry) => entry.failed === null).length;
  }

  private changed(): void {
    this.version += 1;
    this.deps.storage.setItem(STORE, JSON.stringify(this.entries.map(({ op, label }) => ({ op, label }))));
    this.listeners.forEach((listener) => listener());
  }

  private async run(): Promise<void> {
    if (this.running) {
      return;
    }
    this.running = true;
    let noticed = false;
    try {
      for (let entry = this.entries.find((e) => e.failed === null); entry !== undefined; entry = this.entries.find((e) => e.failed === null)) {
        try {
          await this.deps.send(entry.op);
        } catch (error) {
          if (!(error instanceof ApiError && error.status === 404)) {
            entry.attempts += 1;
            if (!isTransient(error) || entry.attempts >= MAX_ATTEMPTS) {
              this.entries = this.entries.filter((e) => e !== entry);
              if (aloneKey(entry.op) !== null) {
                // Where a file tab was left is the app's own note, which the next one replaces: nothing for a person to retry.
                this.changed();
                this.deps.dropped(entry.label, error);
                entry.fail?.(error);
                continue;
              }
              entry.failed = error instanceof Error ? error.message : String(error);
              this.entries.push(entry);
              if (entry.fail?.(error) !== true) {
                this.deps.failed(entry.label, error, () => this.retry());
              }
              continue;
            }
            if (!noticed) {
              noticed = true;
              this.deps.reconnecting();
            }
            await this.deps.sleep(backoffMs(entry.attempts));
            continue;
          }
        }
        this.entries = this.entries.filter((e) => e !== entry);
        this.changed();
        entry.done.forEach((done) => done());
      }
    } finally {
      this.running = false;
      if (this.entries.every((entry) => entry.failed === null)) {
        this.deps.settled();
      }
    }
  }
}
