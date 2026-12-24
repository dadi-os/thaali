import type { NasFileEntry, NasGitCode, NasGitFile, NasGitStatus } from "../../../../types/nas";
import { baseName } from "../../../../shared/lib/content/fileLink";

/** What a mark says about a file or, rolled up, about what is under a folder. */
export type GitMark = "modified" | "added" | "deleted" | "conflict";

/** The words of each mark, for tooltips. */
export const MARK_WORD: Record<GitMark, string> = { modified: "Changed", added: "New", deleted: "Deleted", conflict: "Conflicted" };

const parentOf = (path: string): string => path.slice(0, path.lastIndexOf("/"));

/** How a file's two status letters read as one mark: a conflict outranks all, then a deletion, then new (added or untracked), else modified. */
export function markOf(file: Pick<NasGitFile, "index" | "worktree">): GitMark {
  const sides: NasGitCode[] = [file.index, file.worktree];
  if (sides.includes("U")) {
    return "conflict";
  }
  if (sides.includes("D")) {
    return "deleted";
  }
  return sides.includes("A") || sides.includes("?") ? "added" : "modified";
}

const RANK: Record<GitMark, number> = { modified: 0, added: 1, deleted: 2, conflict: 3 };

/** Everything the tree, the folder view and the editor ask of one status answer, worked out once. */
export type GitIndex = {
  root: string;
  branch: string;
  detached: boolean;
  ahead: number;
  behind: number;
  /** The mark of each changed file by absolute path. */
  files: ReadonlyMap<string, GitMark>;
  /** The mark a folder shows for what is changed beneath it, by absolute path: the loudest of them. */
  folders: ReadonlyMap<string, GitMark>;
  /** The deleted files directly in each folder, by the folder's absolute path. */
  ghosts: ReadonlyMap<string, readonly string[]>;
  /** Some changes are not listed or watched, said quietly. */
  partial: boolean;
};

/** Reads a status answer into a {@link GitIndex}: one pass, each file counted into every folder above it up to the root. */
export function indexStatus(status: NasGitStatus): GitIndex {
  const files = new Map<string, GitMark>();
  const folders = new Map<string, GitMark>();
  const ghosts = new Map<string, string[]>();
  for (const file of status.files) {
    const path = `${status.root}/${file.path}`;
    const mark = markOf(file);
    files.set(path, mark);
    if (mark === "deleted") {
      const folder = parentOf(path);
      ghosts.set(folder, [...(ghosts.get(folder) ?? []), path]);
    }
    for (let folder = parentOf(path); folder.length >= status.root.length; folder = parentOf(folder)) {
      const held = folders.get(folder);
      if (held === undefined || RANK[mark] > RANK[held]) {
        folders.set(folder, mark);
      }
      if (folder === status.root) {
        break;
      }
    }
  }
  return { root: status.root, branch: status.branch, detached: status.detached, ahead: status.ahead, behind: status.behind, files, folders, ghosts, partial: status.truncated || status.watch_partial === true };
}

/** `entries` with a row for each file deleted in their folder, in name order among them; `ghost` names the added paths. Files already listed are not doubled. */
export function withGhosts(entries: readonly NasFileEntry[], deleted: readonly string[] | undefined): NasFileEntry[] {
  if (deleted === undefined) {
    return [...entries];
  }
  const listed = new Set(entries.map((entry) => entry.path));
  const ghosts = deleted.filter((path) => !listed.has(path)).map((path): NasFileEntry => ({ name: baseName(path), path, kind: "file", size: 0, modified: "", media_type: "" }));
  const folders = entries.filter((entry) => entry.kind === "folder");
  const files = [...entries.filter((entry) => entry.kind !== "folder"), ...ghosts].sort((a, b) => a.name.localeCompare(b.name));
  return [...folders, ...files];
}
