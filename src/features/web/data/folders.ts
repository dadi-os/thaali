import { BOX_HOME } from "../../../shared/lib/content/fileLink";
import { logLine } from "../../../shared/lib/log";
import { matchName } from "../../../shared/lib/ux/fuzzy";
import type { NasFindEntry, NasFolders, NasFoldersChanged } from "../../../types/nas";

/** Where the folder list is kept on this device between launches. */
export const FOLDERS_KEY = "thaali.folders.v1";
/** Where the files the box has answered with are kept, newest first. */
export const SEEN_FILES_KEY = "thaali.seenFiles.v1";
/** How many files the box has answered with are remembered. */
const SEEN_FILES = 3_000;
/** How long after a change the list is written to disk, in ms. */
const SAVE_AFTER_MS = 1_500;
/** How soon the list is read again while the box is still reading its home, in ms. */
const INDEXING_MS = 2_000;

/** What the mirror reads the box through, and where it keeps its copy. */
export type FolderMirrorDeps = {
  folders: (since?: { epoch: string; rev: number }) => Promise<NasFolders>;
  storage: Pick<Storage, "getItem" | "setItem">;
  later: (run: () => void, ms: number) => unknown;
};

/** The mirror as its readers see it. `folders` are absolute paths, newest first; `known` is false until a list has been held at all. */
export type FolderSnapshot = { folders: readonly string[]; files: readonly string[]; known: boolean };

type Kept = { epoch: string | null; rev: number; folders: string[] };

const absolute = (path: string) => `${BOX_HOME}/${path}`;

/**
 * This device's copy of the box's folders, so a folder is found as it is typed with no round trip. It is read whole once (GET /fs/folders), kept on disk, and then follows the box: each `fs_folders` event
 * carries what was added and removed, and a gap in their revisions (a dropped event, a restart of the box, a reconnect) asks for what changed since the revision held. The files the box has answered a
 * search with are remembered beside it, so a file opened before is found at once too; the box's own search still answers every text and is folded in when it lands.
 */
export class FolderMirror {
  private kept: Kept = { epoch: null, rev: 0, folders: [] };
  private files: string[] = [];
  private known = false;
  private shot: FolderSnapshot = { folders: [], files: [], known: false };
  private listeners = new Set<() => void>();
  private running: Promise<void> | null = null;
  private again = false;
  private saving = false;

  constructor(private deps: FolderMirrorDeps) {
    try {
      const held = JSON.parse(deps.storage.getItem(FOLDERS_KEY) ?? "null") as Kept | null;
      if (held !== null && Array.isArray(held.folders)) {
        this.kept = { epoch: held.epoch ?? null, rev: held.rev ?? 0, folders: held.folders };
        this.known = true;
      }
      const seen = JSON.parse(deps.storage.getItem(SEEN_FILES_KEY) ?? "null") as string[] | null;
      this.files = Array.isArray(seen) ? seen : [];
    } catch (error) {
      logLine("warn", `folder list on disk could not be read: ${String(error)}`);
    }
    this.publish(false);
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  snapshot = (): FolderSnapshot => this.shot;

  /** Brings the copy up to the box: what changed since the revision held, or the whole list. Calls made while one runs are folded into one more. */
  sync = (): Promise<void> => {
    if (this.running !== null) {
      this.again = true;
      return this.running;
    }
    this.running = this.read()
      .catch((error) => logLine("warn", `folder list: ${error instanceof Error ? error.message : String(error)}`))
      .finally(() => {
        this.running = null;
        if (this.again) {
          this.again = false;
          void this.sync();
        }
      });
    return this.running;
  };

  /** Resolves once no read is under way. */
  settled = async (): Promise<void> => {
    while (this.running !== null) {
      await this.running;
    }
  };

  /** The bar was opened: a copy never read is read. */
  wanted = (): void => {
    if (!this.known) {
      void this.sync();
    }
  };

  /** Takes an `fs_folders` event; true when the event was one. */
  take = (event: unknown): boolean => {
    if (typeof event !== "object" || event === null || (event as { type?: unknown }).type !== "fs_folders") {
      return false;
    }
    const change = event as NasFoldersChanged;
    if (change.epoch === this.kept.epoch && change.from === this.kept.rev && change.added !== undefined && change.removed !== undefined && this.running === null) {
      this.apply(change.added, change.removed, change.rev);
    } else if (change.epoch !== this.kept.epoch || change.rev > this.kept.rev) {
      void this.sync();
    }
    return true;
  };

  /** Remembers the files a search of the box answered with, newest answer first. */
  noteFiles = (entries: readonly NasFindEntry[]): void => {
    const fresh = entries.filter((entry) => !entry.is_dir).map((entry) => entry.path);
    if (fresh.length === 0 || fresh.every((path, index) => this.files[index] === path)) {
      return;
    }
    const taken = new Set(fresh);
    this.files = [...fresh, ...this.files.filter((path) => !taken.has(path))].slice(0, SEEN_FILES);
    this.publish(true);
  };

  private async read(): Promise<void> {
    const answer = await this.deps.folders(this.kept.epoch === null ? undefined : { epoch: this.kept.epoch, rev: this.kept.rev });
    if (answer.folders !== undefined) {
      this.kept = { epoch: answer.epoch, rev: answer.rev, folders: answer.folders };
      this.known = true;
      this.publish(true);
    } else {
      this.kept.epoch = answer.epoch;
      this.apply(answer.added ?? [], answer.removed ?? [], answer.rev);
    }
    if (answer.indexing) {
      this.deps.later(() => void this.sync(), INDEXING_MS);
    }
  }

  private apply(added: readonly string[], removed: readonly string[], rev: number): void {
    const gone = new Set([...removed, ...added]);
    this.kept = { ...this.kept, rev, folders: added.length === 0 && removed.length === 0 ? this.kept.folders : [...added, ...this.kept.folders.filter((path) => !gone.has(path))] };
    this.known = true;
    this.publish(added.length > 0 || removed.length > 0);
  }

  private publish(save: boolean): void {
    this.shot = { folders: this.kept.folders.map(absolute), files: this.files, known: this.known };
    this.listeners.forEach((listener) => listener());
    if (save && !this.saving) {
      this.saving = true;
      this.deps.later(() => {
        this.saving = false;
        try {
          this.deps.storage.setItem(FOLDERS_KEY, JSON.stringify(this.kept));
          this.deps.storage.setItem(SEEN_FILES_KEY, JSON.stringify(this.files));
        } catch (error) {
          logLine("warn", `folder list could not be kept on disk: ${String(error)}`);
        }
      }, SAVE_AFTER_MS);
    }
  }
}

/** A path this device found for what was typed, with where the text matched its name. */
export type PlaceHit = { path: string; folder: boolean; rank: number; at: number[] };

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const whereOf = (path: string) => {
  const parent = path.slice(0, path.lastIndexOf("/"));
  return parent === BOX_HOME ? "~" : parent.startsWith(`${BOX_HOME}/`) ? `~${parent.slice(BOX_HOME.length)}` : parent;
};

/**
 * The paths among `paths` that `text` names, best first and otherwise in the order given (the mirror's is newest first), at most `limit`. Words match as the box matches them ({@link matchName}):
 * every word in the name or in where it lives, ranked by what the last word does to the name.
 */
export function matchPlaces(paths: readonly string[], folder: boolean, text: string, limit: number): PlaceHit[] {
  const hits: PlaceHit[] = [];
  for (const path of paths) {
    const match = matchName(text, nameOf(path), whereOf(path));
    if (match !== null) {
      hits.push({ path, folder, rank: match.rank, at: match.at });
    }
  }
  return hits.sort((a, b) => a.rank - b.rank).slice(0, limit);
}

/** What `dir` holds among `paths` whose name begins or holds `segment`, names that begin with it first; all of it when `segment` is empty. */
export function childPlaces(paths: readonly string[], folder: boolean, dir: string, segment: string, limit: number): PlaceHit[] {
  const prefix = `${dir}/`;
  const typed = segment.toLowerCase();
  const hits: PlaceHit[] = [];
  for (const path of paths) {
    if (!path.startsWith(prefix) || path.indexOf("/", prefix.length) !== -1) {
      continue;
    }
    const at = typed === "" ? 0 : nameOf(path).toLowerCase().indexOf(typed);
    if (at >= 0) {
      hits.push({ path, folder, rank: at === 0 ? 1 : 3, at: Array.from({ length: typed.length }, (_, index) => at + index) });
    }
  }
  return hits.sort((a, b) => a.rank - b.rank || nameOf(a.path).localeCompare(nameOf(b.path))).slice(0, limit);
}
