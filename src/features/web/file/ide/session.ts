import type { EditorState } from "@codemirror/state";
import { stepDoc, type Doc, type DocEvent, type Version } from "../doc";
import { BOX_HOME, parentPath } from "../../../../shared/lib/content/fileLink";
import type { NasFileEntry, NasFileView, NasWebViewState } from "../../../../types/nas";
import type { Undoable } from "../../../../contexts/undo";
import { opensFor, rootOf, type GonePlace } from "./model";

/** Entries just moved to the trash: where the first stood, what to say, and the undo that puts them back. */
export type Gone = GonePlace & { text: string; entry: Undoable };

/** A file from the Mac dropped on `folder`: on its way there, or `failed` with Nas's reason until it is tried again or dismissed. */
export type Upload = { id: string; folder: string; file: File; failed: string | null };

/** A name being typed in place: an entry renamed where it was asked (its tree row, or the stage's heading), or something new standing at the top of its folder under a default name until it is named. */
export type Naming = { kind: "rename"; entry: NasFileEntry; at: "tree" | "header" } | { kind: "create"; folder: string; type: "file" | "folder" };

/** How long a row that was just named or made keeps its emphasis, in ms (the `landed` wash is a little shorter). */
const LANDED_MS = 1_200;

/** Where a request to show a place in a file lands: the line, and the column when the request knows it. `nonce` makes a repeated request to the same place count again. */
export type Reveal = { path: string; line: number; col: number; nonce: number; /** The last line of a range (`#L40-L52`); absent for a single place. */ endLine?: number };

/** The most open files and open folders the box keeps in a tab's view state. */
const OPEN_MAX = 50;
const EXPANDED_MAX = 200;

/** How far back the trail of shown places is kept. */
const TRAIL_MAX = 50;

/**
 * Everything one IDE tab holds while the app runs, outside React so it survives the tab being switched away from. The tab is at one *place*, which the file tree sets: the folder the tree is rooted at,
 * or a file chosen in it. The place names the tab, is what a pin keeps and is what the box is told. What the stage *shows* follows the place, and can then look around on its own (`look`) without moving it.
 * Also here: the trail of what was shown,
 * which folders are open, and for each file the document's state against the box and the editor's state (the unsaved text, the undo history, the cursor). It is dropped when the tab is.
 */
export class Session {
  /** The folder the file tree is rooted at. */
  root: string;
  /** Where the tab is: {@link root}, or a file chosen in the tree. */
  place: string;
  /** What the stage shows. */
  current: string;
  /** The tree's highlighted row; the place until another row is pressed. */
  selected: string;
  readonly expanded = new Set<string>();
  readonly docs = new Map<string, Doc>();
  readonly editors = new Map<string, EditorState>();
  readonly modes = new Map<string, "view" | "edit" | "diff">();
  /** The view each file with a rendered form was last left in here; a file not in it shows its text. */
  private readonly views = new Map<string, NasFileView>();
  reveal: Reveal | null = null;
  /** The name being typed in place, if one is. */
  naming: Naming | null = null;
  /** The path that was just named, made or put back, for a moment: its row glows once. */
  landed: string | null = null;
  /** What was just moved to the trash, while its Undo row stands in the tree. */
  gone: Gone | null = null;
  /** Files from the Mac on their way into a folder of the tab, and those that did not get there. */
  uploads: readonly Upload[] = [];
  /** Saves what the file on show holds unsaved, now; set by the document on show and awaited before the tab is hidden. */
  flusher: (() => Promise<void>) | null = null;
  /** Each thing shown, with where the tab was then, so Back brings the tree back too. */
  private trail: Array<{ path: string; place: string; root: string }>;
  private at = 0;
  private version = 0;
  private readonly listeners = new Set<() => void>();

  constructor(root: string, current: string) {
    this.root = root;
    this.place = current;
    this.current = current;
    this.selected = current;
    this.trail = [{ path: current, place: current, root }];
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

  /** Whether `path` is the root or somewhere under it. */
  private holds(path: string): boolean {
    return path === this.root || path.startsWith(`${this.root}/`);
  }

  /** Moves the tab to `folder`: the tree is rooted there and the stage shows what is in it. */
  enter(folder: string): void {
    this.moveTo(folder, folder);
  }

  /** Moves the tab to the file `path`, chosen in the tree or named by the address: the stage shows it. The tree keeps its folder while it holds the file. */
  choose(path: string): void {
    this.moveTo(path, this.holds(path) ? this.root : rootOf({ path, folder: false }));
  }

  /** Moves the tab to what a link names. `root` is the folder a file is shown in: by default the tree's own while it holds the file, else the file's folder. */
  visit(target: { path: string; folder: boolean; line?: { from: number; to: number } }, root?: string): void {
    if (target.folder) {
      this.enter(target.path);
      return;
    }
    this.moveTo(target.path, root ?? (this.holds(target.path) ? this.root : rootOf(target)));
    if (target.line !== undefined) {
      this.look(target.path, { line: target.line.from, endLine: target.line.to });
    }
  }

  private moveTo(place: string, root: string): void {
    this.root = root;
    this.place = place;
    this.selected = place;
    this.current = place;
    this.push();
    this.expandFor(place);
    this.changed();
  }

  private push(): void {
    const last = this.trail[this.at]!;
    if (last.path === this.current && last.place === this.place && last.root === this.root) {
      return;
    }
    this.trail = [...this.trail.slice(0, this.at + 1), { path: this.current, place: this.place, root: this.root }].slice(-TRAIL_MAX);
    this.at = this.trail.length - 1;
  }

  /** Shows `path` on the stage only: the tab, its tree and its name stay where they are. */
  look(path: string, at?: { line: number; col?: number; endLine?: number }): void {
    if (at !== undefined) {
      this.reveal = { path, line: at.line, col: at.col ?? 1, ...(at.endLine === undefined ? {} : { endLine: at.endLine }), nonce: (this.reveal?.nonce ?? 0) + 1 };
    }
    this.current = path;
    this.push();
    this.changed();
  }

  /** Highlights a row of the tree and moves nothing. */
  select(path: string): void {
    this.selected = path;
    this.changed();
  }

  /** Opens the tree down to `path` and highlights it. */
  uncover(path: string): void {
    this.expandFor(path);
    this.select(path);
  }

  /** `path` was removed: a tab that was in it goes to the folder that held it, and a stage that was only looking at it looks there. */
  removed(path: string): void {
    const within = (one: string) => one === path || one.startsWith(`${path}/`);
    if (within(this.root)) {
      this.enter(parentPath(path));
    } else if (within(this.place)) {
      this.enter(this.root);
    } else if (within(this.current)) {
      this.look(parentPath(path));
    }
  }

  /** Steps along the trail; false at either end. */
  go(direction: -1 | 1): boolean {
    const next = this.at + direction;
    if (next < 0 || next >= this.trail.length) {
      return false;
    }
    this.at = next;
    const held = this.trail[next]!;
    this.current = held.path;
    this.root = held.root;
    if (this.place !== held.place) {
      this.place = held.place;
      this.selected = held.place;
      this.expandFor(held.place);
    }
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
    return [...new Set(this.trail.map((held) => held.path).reverse())].filter((path) => path !== this.current);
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

  /** Starts typing a name in place, or stops (null). The tree opens down to it first, so it stands where it will be. */
  name(naming: Naming | null): void {
    this.naming = naming;
    if (naming?.kind === "create") {
      this.expandFor(`${naming.folder}/new`);
    } else if (naming?.kind === "rename" && naming.at === "tree") {
      this.expandFor(naming.entry.path);
    }
    this.changed();
  }

  /** Puts the Undo row of a removal in the tree, or takes it away (null). */
  setGone(gone: Gone | null): void {
    this.gone = gone;
    this.changed();
  }

  /** Lists an upload, changes it (by id), or with `null` takes it off the list. */
  setUpload(id: string, upload: Upload | null): void {
    const rest = this.uploads.filter((one) => one.id !== id);
    this.uploads = upload === null ? rest : this.uploads.some((one) => one.id === id) ? this.uploads.map((one) => (one.id === id ? upload : one)) : [...this.uploads, upload];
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

  /** The folder above the root, or null at the box home and outside it. */
  get above(): string | null {
    return this.root.startsWith(`${BOX_HOME}/`) ? parentPath(this.root) : null;
  }

  /** The document of `path`, if one is open. */
  doc(path: string): Doc | undefined {
    return this.docs.get(path);
  }

  /** Set once the box answered that it has no code hover (an older box): nothing more is asked in this tab. */
  hoverless = false;

  /** The read each held document was last opened from. */
  private readonly reads = new Map<string, Version>();

  /**
   * Opens a document from what was just read, unless one is held: unsaved edits are never replaced by a read, and neither is a document by the read it was opened from (asked again at every render),
   * which a save has since moved past.
   */
  adopt(path: string, doc: Doc): Doc {
    const held = this.docs.get(path);
    if (held !== undefined && (held.dirty || this.reads.get(path) === doc.base)) {
      return held;
    }
    this.reads.set(path, doc.base);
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

  /** Which of its two views `path` is shown in: rendered, or its text (where every file starts). */
  viewOf(path: string): NasFileView {
    return this.views.get(path) ?? "edit";
  }

  /** Shows `path` rendered or as its text from now on. */
  setView(path: string, view: NasFileView): void {
    if (this.viewOf(path) !== view) {
      this.views.set(path, view);
      this.changed();
    }
  }

  /** Forgets the document and editor state of `path`, such as a file that was closed clean or moved to the trash. */
  forget(path: string): void {
    this.docs.delete(path);
    this.editors.delete(path);
    this.modes.delete(path);
    this.views.delete(path);
    this.changed();
  }

  /** Everything held for `from` now belongs to `to`: a renamed or moved file keeps its edits, its place on the trail and its open folders. */
  moved(from: string, to: string): void {
    const rebase = (path: string) => (path === from || path.startsWith(`${from}/`) ? `${to}${path.slice(from.length)}` : path);
    for (const map of [this.docs, this.editors, this.modes, this.views] as Array<Map<string, unknown>>) {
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
    this.trail = this.trail.map((held) => ({ path: rebase(held.path), place: rebase(held.place), root: rebase(held.root) }));
    this.current = rebase(this.current);
    this.place = rebase(this.place);
    this.selected = rebase(this.selected);
    this.root = rebase(this.root);
    this.changed();
  }

  /** What the box remembers of the tab besides its place: the open files, which of them is on show (none while a folder or an unread file is; the tab's path says that), and the open folders. */
  viewState(): Pick<NasWebViewState, "open_files" | "active" | "expanded"> {
    const open = [...this.docs.keys()].filter((path) => path !== this.current).slice(1 - OPEN_MAX);
    const reading = this.docs.has(this.current);
    return { open_files: reading ? [...open, this.current] : open, active: reading ? this.current : undefined, expanded: [...this.expanded].slice(-EXPANDED_MAX) };
  }

  /** The paths with unsaved edits. */
  unsaved(): string[] {
    return [...this.docs].filter(([, doc]) => doc.dirty).map(([path]) => path);
  }
}

const sessions = new Map<string, Session>();

/** The session of a tab, made from where its link opens on first use. */
export function sessionOf(tab: string, root: string, current: string, view: NasFileView = "edit"): Session {
  let held = sessions.get(tab);
  if (held === undefined) {
    held = new Session(root, current);
    held.setView(current, view);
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
