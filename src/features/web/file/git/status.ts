import type { NasFileEntry, NasGitCode, NasGitFile, NasGitStatus } from "../../../../types/nas";
import { baseName } from "../../../../shared/lib/content/fileLink";
import { failureFacts } from "../../../../shared/states/failure";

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
  /** The commit the work sits on; empty before the first commit. */
  head: string;
  /** The branch this one follows on a remote, as git names it (`origin/main`); empty when it follows none. */
  upstream: string;
  ahead: number;
  behind: number;
  /** What git is in the middle of (`merge`, `rebase`, `cherry-pick`, `revert`, `bisect`), or `none`. */
  state: string;
  /** The mark of each changed file by absolute path, in git's order. */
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
  return { root: status.root, branch: status.branch, detached: status.detached, head: status.head ?? "", upstream: status.upstream ?? "", ahead: status.ahead, behind: status.behind, state: status.state, files, folders, ghosts, partial: status.truncated || status.watch_partial === true };
}

/** One changed file as a list names it: its name, and the folder it is in below the repository (empty at its top). */
export type ChangedFile = { path: string; name: string; inside: string; mark: GitMark };

/** The changed files of a repository in git's order, each with the folder it is in. */
export function changedFiles(git: Pick<GitIndex, "root" | "files">): ChangedFile[] {
  return [...git.files].map(([path, mark]) => ({ path, name: baseName(path), inside: parentOf(path).slice(git.root.length + 1), mark }));
}

/** Where the branch stands against the one it follows, in words: how many commits each way, or that it follows none. */
export function upstreamWords(git: Pick<GitIndex, "upstream" | "ahead" | "behind">): string {
  if (git.upstream === "") {
    return "Follows no remote branch";
  }
  if (git.ahead === 0 && git.behind === 0) {
    return `Level with ${git.upstream}`;
  }
  const commits = (count: number) => `${count} ${count === 1 ? "commit" : "commits"}`;
  if (git.ahead > 0 && git.behind > 0) {
    return `${git.ahead} ahead of and ${git.behind} behind ${git.upstream}`;
  }
  return git.ahead > 0 ? `${commits(git.ahead)} ahead of ${git.upstream}` : `${commits(git.behind)} behind ${git.upstream}`;
}

const STATE_WORD: Record<string, string> = { merge: "A merge is in progress", rebase: "A rebase is in progress", "cherry-pick": "A cherry-pick is in progress", revert: "A revert is in progress", bisect: "A bisect is in progress" };

/** What git is in the middle of, as a sentence; null when it is at rest. */
export function stateWords(state: string): string | null {
  return STATE_WORD[state] ?? null;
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

/** Why a git action was not done, in the box's own words: git's refusal reads as git wrote it, line breaks and all. */
export function gitWords(error: unknown): string {
  const { message } = failureFacts(error);
  try {
    return (JSON.parse(`"${message.replace(/(?<!\\)"/g, '\\"')}"`) as string).replace(/\t/g, "  ").trim();
  } catch {
    return message;
  }
}

/** A switch git refused, as the branch panel says it: one line, the files in the way (as git named them, relative to the repository) and git's own words for whoever asks. */
export type Refusal = { line: string; files: string[]; full: string };

/** Reads git's refusal to switch to `branch`: the files it lists as in the way, and what kind of files they are. Anything else is said as git's first line. */
export function readRefusal(full: string, branch: string): Refusal {
  const lines = full.split("\n");
  const files = lines.filter((line) => /^\s+\S/.test(line)).map((line) => line.trim());
  if (files.length > 0 && /untracked working tree files would be overwritten/.test(full)) {
    return { line: `Untracked here, and in ${branch} too`, files, full };
  }
  if (files.length > 0 && /local changes .* would be overwritten/.test(full)) {
    return { line: `Changed here, and different in ${branch}`, files, full };
  }
  return { line: (lines.find((line) => line.trim() !== "") ?? full).replace(/^(error|fatal): /, ""), files: [], full };
}
