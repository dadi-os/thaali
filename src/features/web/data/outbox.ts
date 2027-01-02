import { ApiError, NotSentError } from "../../../shared/api/errors";
import type { NasWebCompose, NasWebPaneTab, NasWebSeat, NasWebTabTarget } from "../../../shared/api/nas/web";
import type { NasWebFolder, NasWebLayout, NasWebTab, NasWebWorkspace } from "../../../types/nas";

/**
 * The part of a tab a patch is about when it is sent apart from the tab's other changes, merging only with a newer patch of the same part: a file tab's view state or current path, each of which Nas takes alone,
 * or a pinned tab's bookmark, which Nas refuses in one request with an unpin that was asked for after it.
 */
function apartKey(op: OutboxOp): "view_state" | "path" | "layout" | "bookmark" | null {
  return op.kind !== "patch" ? null : "view_state" in op.body ? "view_state" : "layout" in op.body ? "layout" : "path" in op.body ? "path" : "pinned_url" in op.body || "pinned_path" in op.body || "pinned_cwd" in op.body || "pinned_view" in op.body ? "bookmark" : null;
}

/** Whether a patch is the app's own note of where a file tab was left, which the next one replaces and nobody is told about. */
function isPlaceNote(op: OutboxOp): boolean {
  const key = apartKey(op);
  // A composed tab's arrangement is sent the same way: the newest replaces the one before, and one the box refuses (its panes changed meanwhile) is dropped for the box's own tree.
  return key === "view_state" || key === "path" || key === "layout";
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
  /** Turns a tab into the page, file or terminal the device already shows it as (`tab`), in place. It never ends what a shell is running (see {@link unforced}). */
  | { kind: "become"; id: string; body: NasWebTabTarget; tab: NasWebTab }
  | { kind: "opened"; id: string }
  /** Makes the composed tab `id` of the tabs `body` names, in one request; `made` is what the device shows for the ones the request makes. */
  | { kind: "compose"; id: string; body: NasWebCompose; made: NasWebTab[] }
  /** A tab joins the composed tab `id`; `made` is what the device shows for a tab the request makes. */
  | { kind: "addPane"; id: string; body: { tab: NasWebPaneTab; layout: NasWebLayout; pinned_layout?: NasWebLayout }; made?: NasWebTab }
  /** The pane `tab` is taken out of the composed tab `id`, which ends when one pane is left. */
  | { kind: "removePane"; id: string; tab: string; body: { layout?: NasWebLayout; to?: NasWebSeat } }
  /** Unloads a composed tab: every pane as its kind. */
  | { kind: "unloadComposed"; id: string }
  /** Makes a workspace the device already shows under a temporary id (`workspace`, until the box answers with its own). */
  | { kind: "newWorkspace"; id: string; body: { name: string }; workspace: NasWebWorkspace }
  /** Makes a folder the device already shows, under the id the device made for it (`f-` and 8 hex digits). `folder` is what the device shows meanwhile. */
  | { kind: "newFolder"; id: string; workspace: string; body: { id: string; name: string }; folder: NasWebFolder }
  /** Renames, repositions or rebinds a folder. */
  | { kind: "folder"; id: string; body: Record<string, unknown> }
  /** Removes an empty folder. */
  | { kind: "deleteFolder"; id: string }
  /**
   * Moves a page tab to another workspace, as `body` asks Nas: out of its folder unless one is named, and pinned there when `pinned` says so, with the bookmark it had unless one is named. With `after` left out
   * it lands last in its tier, or first among the temporary tabs when it was pinned and is not any more.
   * It is never merged with another change to the tab, and none merges across it: a pin or reorder queued before it names a sibling of the workspace the tab left.
   */
  | { kind: "move"; id: string; body: { workspace_id: string; pinned: boolean; folder_id?: string; after?: string; pinned_url?: string } };

type Entry = { op: OutboxOp; label: string; attempts: number; failed: string | null; done: Array<() => void>; fail?: (error: unknown) => boolean | void };

/** What the queue needs from its surroundings; the app's own are in {@link webOutbox}. */
export type OutboxDeps = {
  /** Asks the box for `op`. Changes are handed over in order without waiting for earlier answers, and the box applies them in that order. */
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

/**
 * `op` without `endRunning`. Ending a running command is confirmed for that moment only, so the queue never saves it or takes it from what was saved.
 */
function unforced(op: OutboxOp): OutboxOp {
  const { endRunning: _, ...rest } = op as OutboxOp & { endRunning?: unknown };
  return rest as OutboxOp;
}

const STORE = "thaali.webOutbox";
/** Sends before a change is given up on (with Retry offered): about a minute of backing off. */
export const MAX_ATTEMPTS = 7;

/** The wait before retry number `attempt` (1, 2, ...): 1 s doubling to 15 s. */
export function backoffMs(attempt: number): number {
  return Math.min(1000 * 2 ** (attempt - 1), 15_000);
}

/** Whether an answer to this change is needed before any later one can be sent: it gives something a new id, which the later ones are turned to. */
function renames(op: OutboxOp): boolean {
  return op.kind === "newWorkspace" || op.kind === "move";
}

/** Whether a failure is the box or the tunnel being unreachable, which retrying can cure. A refusal (a 4xx other than 408 and 429) is final. */
export function isTransient(error: unknown): boolean {
  return !(error instanceof ApiError) || error.status >= 500 || error.status === 408 || error.status === 429;
}

/**
 * The persistent retry queue behind the browser sidebar's changes. A change is applied on screen first and queued here; it is sent at once, in order and without waiting for the answers to the ones
 * before it, survives a restart, and a 404 counts as sent (the tab it was about is gone, which is what was wanted). A change the box could not take is sent again, and everything after it with it, with
 * bounded backoff. While that goes on there is one `reconnecting` notice; only a change that runs out of attempts or is refused is reported, with a way to try again.
 */
export class Outbox {
  private entries: Entry[] = [];
  /**
   * The entries Nas has been asked for, each with its answer once that has come: an entry that has left takes no more merges. Answers are taken in the order the changes were asked, so one that
   * comes early waits for those before it, and what is on screen never shows a later change settled over an earlier one that is not.
   */
  private flying = new Map<Entry, { error?: unknown } | null>();
  /** Nothing is sent while the queue backs off from a failure. */
  private paused = false;
  private noticed = false;
  private up = true;
  private listeners = new Set<() => void>();
  private version = 0;

  constructor(private readonly deps: OutboxDeps) {
    try {
      const saved = JSON.parse(deps.storage.getItem(STORE) ?? "[]") as { op: OutboxOp; label: string }[];
      this.entries = saved.map((entry) => ({ ...entry, op: unforced(entry.op), attempts: 0, failed: null, done: [] }));
    } catch {
      this.entries = [];
    }
    this.pump();
  }

  /**
   * Queues `op`; `done` runs once it has reached Nas. A patch to a tab that is already queued and not yet on its way is merged into it, so a drag and a pin are one request; a view state or a current path is the exception, and a newer one replaces the older.
   * Nothing merges into a change queued before a move or a new bookmark of the same tab: it stays in the order it was asked.
   */
  enqueue(op: OutboxOp, label: string, done?: () => void, fail?: (error: unknown) => boolean | void): void {
    if ((op.kind === "delete" || op.kind === "close") && this.dropUnsent(op.id)) {
      done?.();
      this.changed();
      return;
    }
    const same = this.entries.filter((entry) => !this.flying.has(entry) && entry.failed === null && entry.attempts === 0 && entry.op.kind === op.kind && entry.op.id === op.id && op.kind !== "delete" && op.kind !== "close" && apartKey(entry.op) === apartKey(op)).pop();
    // Merged into a change queued before a move or a bookmark of the same tab, it would be sent ahead of them: a place in the workspace the tab has not reached yet, or an unpin that leaves the bookmark refused.
    const moved = same !== undefined && this.entries.slice(this.entries.indexOf(same) + 1).some((entry) => entry.op.id === op.id && (entry.op.kind === "move" || apartKey(entry.op) === "bookmark"));
    if (same !== undefined && !moved && (op.kind === "patch" || op.kind === "local" || op.kind === "workspace" || op.kind === "folder") && (same.op.kind === "patch" || same.op.kind === "local" || same.op.kind === "workspace" || same.op.kind === "folder")) {
      same.op = { ...same.op, body: { ...same.op.body, ...op.body } } as OutboxOp;
      if (done !== undefined) same.done.push(done);
    } else {
      this.entries.push({ op, label, attempts: 0, failed: null, done: done === undefined ? [] : [done], fail });
    }
    this.changed();
    this.pump();
  }

  /**
   * Deleting or closing a tab whose create has not been sent leaves nothing to tell the box: the create and everything queued after it for that tab are dropped.
   * True when that was the case. A create already on its way is left to land, and the delete follows it.
   */
  private dropUnsent(id: string): boolean {
    const creating = this.entries.findIndex((entry) => entry.op.kind === "create" && entry.op.id === id);
    if (creating < 0 || this.flying.has(this.entries[creating]!)) {
      return false;
    }
    this.entries = this.entries.filter((entry) => entry.op.id !== id);
    return true;
  }

  /**
   * The changes the device shows that the box has not taken yet, oldest first, for a tree read from the box meanwhile to be folded with (see `withOp`). A change the queue has given up on
   * is left out, so what it changed shows as the box holds it while it waits for Retry; a workspace that could not be made is the exception, and stays as a card that says so.
   */
  shown(): OutboxOp[] {
    return this.entries.flatMap((entry) => (entry.failed === null || entry.op.kind === "newWorkspace" ? [entry.op] : []));
  }

  /**
   * The box has reopened the tab `from` under the id `to` (a box page moved to another workspace): everything still queued for it, and every place that names it as the tab to sit after, is turned to the new id.
   * Left on the old one it would be answered 404, which counts as sent.
   */
  retarget(from: string, to: string): void {
    this.entries.forEach((entry) => {
      const op = entry.op.id === from ? ({ ...entry.op, id: to } as OutboxOp) : entry.op;
      entry.op = "body" in op && (op.body as { after?: unknown }).after === from ? ({ ...op, body: { ...op.body, after: to } } as OutboxOp) : op;
    });
    this.changed();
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

  /** Forgets a change the box refused and that asking again cannot cure, so Retry does not send it again. */
  drop(op: OutboxOp): void {
    this.entries = this.entries.filter((entry) => entry.op !== op);
    this.changed();
  }

  /** Takes a queued delete back before it was sent (Undo). True when it was still waiting. */
  cancelDelete(id: string): boolean {
    const at = this.entries.findIndex((entry) => entry.op.kind === "delete" && entry.op.id === id && entry.attempts === 0);
    if (at < 0 || this.flying.has(this.entries[at]!)) {
      return false;
    }
    this.entries.splice(at, 1);
    this.changed();
    return true;
  }

  /** Tries the changes that gave up again. */
  retry(): void {
    this.entries.forEach((entry) => {
      entry.failed = null;
      entry.attempts = 0;
    });
    this.changed();
    this.pump();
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
    this.deps.storage.setItem(STORE, JSON.stringify(this.entries.map(({ op, label }) => ({ op: unforced(op), label }))));
    this.listeners.forEach((listener) => listener());
  }

  /**
   * Says whether the box can be reached. While it cannot, changes are kept here, where a newer one can still merge with or undo an older one, and they are sent when it can again. Changes that had
   * already left are the sender's to deliver.
   */
  reachable(up: boolean): void {
    this.up = up;
    if (up) {
      this.pump();
    }
  }

  /** Sends every change that can go now: all that wait, in order, up to one that must wait for the answer to an earlier one (see {@link renames}). */
  private pump(): void {
    if (this.paused || !this.up) {
      return;
    }
    for (const entry of this.entries) {
      if (entry.failed !== null) {
        continue;
      }
      if (this.flying.has(entry)) {
        if (renames(entry.op)) {
          return;
        }
        continue;
      }
      this.flying.set(entry, null);
      let asked: Promise<unknown>;
      try {
        asked = Promise.resolve(this.deps.send(entry.op));
      } catch (error) {
        asked = Promise.reject(error);
      }
      void asked.then(
        () => this.answered(entry, {}),
        (error: unknown) => this.answered(entry, error instanceof ApiError && error.status === 404 ? {} : { error }),
      );
      if (renames(entry.op)) {
        return;
      }
    }
    if (this.flying.size === 0) {
      this.noticed = false;
      if (this.entries.every((entry) => entry.failed === null)) {
        this.deps.settled();
      }
    }
  }

  private answered(entry: Entry, answer: { error?: unknown }): void {
    if (!this.flying.has(entry)) {
      return;
    }
    this.flying.set(entry, answer);
    for (const [next, got] of [...this.flying]) {
      if (got === null) {
        return;
      }
      if ("error" in got) {
        this.unsent(next, got.error);
      } else {
        this.sent(next);
      }
    }
  }

  private sent(entry: Entry): void {
    this.flying.delete(entry);
    this.entries = this.entries.filter((e) => e !== entry);
    this.changed();
    entry.done.forEach((done) => done());
    this.pump();
  }

  private unsent(entry: Entry, error: unknown): void {
    this.flying.delete(entry);
    if (!this.entries.includes(entry)) {
      this.pump();
      return;
    }
    if (error instanceof NotSentError) {
      // The box applied nothing after a change it has to be sent again: this one waits its turn behind it.
      this.pump();
      return;
    }
    entry.attempts += 1;
    if (isTransient(error) && entry.attempts < MAX_ATTEMPTS) {
      if (!this.noticed) {
        this.noticed = true;
        this.deps.reconnecting();
      }
      if (!this.paused) {
        this.paused = true;
        void this.deps.sleep(backoffMs(entry.attempts)).then(() => {
          this.paused = false;
          this.pump();
        });
      }
      return;
    }
    this.entries = this.entries.filter((e) => e !== entry);
    if (isPlaceNote(entry.op)) {
      // Where a file tab was left is the app's own note, which the next one replaces: nothing for a person to retry.
      this.changed();
      this.deps.dropped(entry.label, error);
      entry.fail?.(error);
    } else {
      entry.failed = error instanceof Error ? error.message : String(error);
      this.entries.push(entry);
      this.changed();
      if (entry.fail?.(error) !== true) {
        this.deps.failed(entry.label, error, () => this.retry());
      }
    }
    this.pump();
  }
}
