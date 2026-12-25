import type { EditorState } from "@codemirror/state";
import { stepDoc, type Doc, type DocEvent } from "../doc";
import { BOX_HOME, parentPath } from "../../../../shared/lib/content/fileLink";
import type { NasFileEntry } from "../../../../types/nas";
import type { Undoable } from "../../../../contexts/undo";
import { opensFor, type GonePlace } from "./model";

/** Entries just moved to the trash: where the first stood, what to say, and the undo that puts them back. */
export type Gone = GonePlace & { text: string; entry: Undoable };

/** A name being typed in place: an entry renamed where it was asked (its tree row, or the stage's heading), or something new standing at the top of its folder under a default name until it is named. */
export type Naming = { kind: "rename"; entry: NasFileEntry; at: "tree" | "header" } | { kind: "create"; folder: string; type: "file" | "folder" };

/** How long a row that was just named or made keeps its emphasis, in ms (the `landed` wash is a little shorter). */
const LANDED_MS = 1_200;

/** Where a request to show a place in a file lands: the line, and the column when the request knows it. `nonce` makes a repeated request to the same place count again. */
export type Reveal = { path: string; line: number; col: number; nonce: number; /** The last line of a range (`#L40-L52`); absent for a single place. */ endLine?: number };

/** How far back the trail of shown places is kept. */
const TRAIL_MAX = 50;

/**
 * Everything one IDE tab holds while the app runs, outside React so it survives the tab being switched away from: the root of its tree, what it shows, the trail of what it showed,
 * which folders are open, and for each file the document's state against the box and the editor's state (the unsaved text, the undo history, the cursor). It is dropped when the tab is.
 */
export class Session {
  root: string;
  current: string;
  readonly expanded = new Set<string>();
  readonly docs = new Map<string, Doc>();
  readonly editors = new Map<string, EditorState>();
  readonly modes = new Map<string, "view" | "edit" | "diff">();
  reveal: Reveal | null = null;
  /** The name being typed in place, if one is. */
  naming: Naming | null = null;
  /** The path that was just named, made or put back, for a moment: its row glows once. */
  landed: string | null = null;
  /** What was just moved to the trash, while its Undo row stands in the tree. */
  gone: Gone | null = null;
  /** Saves what the file on show holds unsaved, now; set by the document on show and awaited before the tab is hidden. */
  flusher: (() => Promise<void>) | null = null;
  private trail: string[];
  private at = 0;
  private version = 0;
  private readonly listeners = new Set<() => void>();

  constructor(root: string, current: string) {
    this.root = root;
    this.current = current;
    this.trail = [current];
    this.expandFor(current);
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  snapshot = (): number => this.version;

  private changed(): void {
    this.version += 1;
    this.listeners.forEach((listener) => listener());
  }

  private expandFor(path: string): void {
    opensFor(this.root, path).forEach((folder) => this.expanded.add(folder));
  }

  /** Shows `path` and puts it on the trail; its folders open in the tree. A place already on show only moves the reveal. */
  show(path: string, place?: { line: number; col?: number; endLine?: number }): void {
    if (place !== undefined) {
      this.reveal = { path, line: place.line, col: place.col ?? 1, ...(place.endLine === undefined ? {} : { endLine: place.endLine }), nonce: (this.reveal?.nonce ?? 0) + 1 };
    }
    if (path !== this.current) {
      this.trail = [...this.trail.slice(0, this.at + 1), path].slice(-TRAIL_MAX);
      this.at = this.trail.length - 1;
      this.current = path;
    }
    this.expandFor(path);
    this.changed();
  }

  /** Steps along the trail; false at either end. */
  go(direction: -1 | 1): boolean {
    const next = this.at + direction;
    if (next < 0 || next >= this.trail.length) {
      return false;
    }
    this.at = next;
    this.current = this.trail[next]!;
    this.expandFor(this.current);
    this.changed();
    return true;
  }

  get canBack(): boolean {
    return this.at > 0;
  }

  get canForward(): boolean {
    return this.at < this.trail.length - 1;
  }

  /** The places shown before, newest first, each once; the place on show is not among them. */
  recent(): string[] {
    return [...new Set([...this.trail].reverse())].filter((path) => path !== this.current);
  }

  toggle(path: string, open: boolean): void {
    if (open === this.expanded.has(path)) {
      return;
    }
    if (open) {
      this.expanded.add(path);
    } else {
      this.expanded.delete(path);
    }
    this.changed();
  }

  /** Starts typing a name in place, or stops (null). Something new opens its folder first, so it stands where it will be. */
  name(naming: Naming | null): void {
    this.naming = naming;
    if (naming?.kind === "create" && naming.folder !== this.root) {
      this.expanded.add(naming.folder);
    }
    this.changed();
  }

  /** Puts the Undo row of a removal in the tree, or takes it away (null). */
  setGone(gone: Gone | null): void {
    this.gone = gone;
    this.changed();
  }

  /** Gives `path` its moment of emphasis. */
  land(path: string): void {
    this.landed = path;
    this.changed();
    setTimeout(() => {
      if (this.landed === path) {
        this.landed = null;
        this.changed();
      }
    }, LANDED_MS);
  }

  /** Roots the tree at `root`: the folder above, or the one the tab opened at. The place on show stays. */
  reroot(root: string): void {
    this.root = root;
    this.expandFor(this.current);
    this.changed();
  }

  /** The folder above the root, or null at the box home. */
  get above(): string | null {
    return this.root === BOX_HOME ? null : parentPath(this.root);
  }

  /** The document of `path`, if one is open. */
  doc(path: string): Doc | undefined {
    return this.docs.get(path);
  }

  /** Opens a document from what was just read, unless one is held: unsaved edits are never replaced by a read. */
  adopt(path: string, doc: Doc): Doc {
    const held = this.docs.get(path);
    if (held !== undefined && held.dirty) {
      return held;
    }
    this.docs.set(path, doc);
    return doc;
  }

  /** Takes `event` into the document of `path`; the tree hears of it when whether the file is unsaved changes. */
  send(path: string, event: DocEvent): Doc {
    const was = this.docs.get(path);
    if (was === undefined) {
      throw new Error(`no document is open for ${path}`);
    }
    const next = stepDoc(was, event);
    this.docs.set(path, next);
    if (was?.dirty !== next.dirty) {
      this.changed();
    }
    return next;
  }

  /** How `path` is shown: read, edited or compared. */
  setMode(path: string, mode: "view" | "edit" | "diff"): void {
    this.modes.set(path, mode);
    this.changed();
  }

  /** Forgets the document and editor state of `path`, such as a file that was closed clean or moved to the trash. */
  forget(path: string): void {
    this.docs.delete(path);
    this.editors.delete(path);
    this.modes.delete(path);
    this.changed();
  }

  /** Everything held for `from` now belongs to `to`: a renamed or moved file keeps its edits, its place on the trail and its open folders. */
  moved(from: string, to: string): void {
    const rebase = (path: string) => (path === from || path.startsWith(`${from}/`) ? `${to}${path.slice(from.length)}` : path);
    for (const map of [this.docs, this.editors, this.modes] as Array<Map<string, unknown>>) {
      for (const [path, value] of [...map]) {
        if (rebase(path) !== path) {
          map.delete(path);
          map.set(rebase(path), value);
        }
      }
    }
    const expanded = [...this.expanded].map(rebase);
    this.expanded.clear();
    expanded.forEach((path) => this.expanded.add(path));
    this.trail = this.trail.map(rebase);
    this.current = rebase(this.current);
    this.root = rebase(this.root);
    this.changed();
  }

  /** The paths with unsaved edits. */
  unsaved(): string[] {
    return [...this.docs].filter(([, doc]) => doc.dirty).map(([path]) => path);
  }
}

const sessions = new Map<string, Session>();

/** The session of a tab, made from where its link opens on first use. */
export function sessionOf(tab: string, root: string, current: string): Session {
  let held = sessions.get(tab);
  if (held === undefined) {
    held = new Session(root, current);
    sessions.set(tab, held);
  }
  return held;
}

/** Drops the sessions of tabs that are no longer in the tree, with their unsaved buffers. */
export function dropSessionsExcept(tabs: ReadonlySet<string>): void {
  for (const id of [...sessions.keys()]) {
    if (!tabs.has(id)) {
      sessions.delete(id);
    }
  }
}
