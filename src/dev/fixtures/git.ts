import type { NasGitBranches, NasGitHunk, NasGitStaging } from "../../types/nas";
import { ApiError } from "../../shared/api/errors";
import { readDiff } from "../../features/web/file/git/patch";

const REQUEST = "7be0c2d4-1f9a-4a68-b5c3-2a84e0d91c57";

/** The fixture repository: the project folder. */
export const GIT_ROOT = "/var/home/ankur/projects/thaali";

/** The one file whose lines the fixture repository tracks: what the last commit holds of it. The working file is the files fixture's. */
export const GIT_TRACKED = `${GIT_ROOT}/src/App.tsx`;
const APP_HEAD = 'import { load } from "./schedule";\n\nexport function App() {\n  const sessions = load("sessions.json");\n  return (\n    <main>\n      {sessions.map((session) => <li key={session.week}>{session.title}</li>)}\n    </main>\n  );\n}\n\nexport const LEGACY = true;\n';

/** What the last commit holds of every other file, for the deleted file's view. */
const OTHER_HEAD = "// the schedule\nexport const slot = 30;\nexport const legacy = 1;\n";

const linesOf = (text: string): string[] => (text === "" ? [] : text.replace(/\n$/, "").split("\n"));

function gitError(status: number, type: string, message: string): ApiError {
  return new ApiError(`HTTP ${status}: ${JSON.stringify({ error: { type, message } })}`, "http://nas.dadi", REQUEST, status);
}

/** The unified diff of two texts with `context` unchanged lines around each change, hunks only (no header); empty when they are the same. */
export function lineDiff(before: string, after: string, context: number): string {
  const a = linesOf(before);
  const b = linesOf(after);
  // The longest common subsequence, by table: these files are a dozen lines.
  const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i]![j] = a[i] === b[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
    }
  }
  const steps: { sign: " " | "+" | "-"; text: string; old: number; now: number }[] = [];
  for (let i = 0, j = 0; i < a.length || j < b.length; ) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      steps.push({ sign: " ", text: a[i]!, old: i + 1, now: j + 1 });
      i += 1;
      j += 1;
    } else if (i < a.length && (j === b.length || table[i + 1]![j]! >= table[i]![j + 1]!)) {
      steps.push({ sign: "-", text: a[i]!, old: i + 1, now: j + 1 });
      i += 1;
    } else {
      steps.push({ sign: "+", text: b[j]!, old: i + 1, now: j + 1 });
      j += 1;
    }
  }
  let out = "";
  for (let at = 0; at < steps.length; ) {
    if (steps[at]!.sign === " ") {
      at += 1;
      continue;
    }
    // A hunk runs from `context` lines before a change to `context` lines after the last change that is within 2 × context of the one before.
    let end = at;
    for (let scan = at; scan < steps.length && scan - end <= 2 * context + 1; scan++) {
      if (steps[scan]!.sign !== " ") {
        end = scan;
      }
    }
    const from = Math.max(0, at - context);
    const to = Math.min(steps.length - 1, end + context);
    const part = steps.slice(from, to + 1);
    const olds = part.filter((step) => step.sign !== "+").length;
    const nows = part.filter((step) => step.sign !== "-").length;
    const first = part[0]!;
    out += `@@ -${olds === 0 ? first.old - 1 : first.old}${olds === 1 ? "" : `,${olds}`} +${nows === 0 ? first.now - 1 : first.now}${nows === 1 ? "" : `,${nows}`} @@\n${part.map((step) => `${step.sign}${step.text}\n`).join("")}`;
    at = to + 1;
  }
  return out;
}

/** Applies a patch's hunks to `text` (or takes them back out with `reverse`), exactly: null when a hunk's lines are not where it says. */
export function applyPatch(text: string, patch: string, reverse: boolean): string | null {
  const lines = linesOf(text);
  let moved = 0;
  for (const hunk of readDiff(patch).hunks) {
    const from = reverse ? "+" : "-";
    const want = hunk.lines.filter((line) => line.sign === " " || line.sign === from).map((line) => line.text);
    const put = hunk.lines.filter((line) => line.sign !== from).map((line) => line.text);
    const at = (reverse ? hunk.nowAt : hunk.oldAt) - 1 + moved;
    if (want.some((line, index) => lines[at + index] !== line)) {
      return null;
    }
    lines.splice(at, want.length, ...put);
    moved += put.length - want.length;
  }
  return lines.length === 0 ? "" : `${lines.join("\n")}\n`;
}

/** The gutter hunks of a zero-context diff, as Nas GET /git/hunks gives them. */
function hunksOf(diff: string): NasGitHunk[] {
  return readDiff(diff).hunks.map((hunk) => {
    const removed = hunk.lines.filter((line) => line.sign === "-").map((line) => line.text);
    const count = hunk.lines.filter((line) => line.sign === "+").length;
    return {
      kind: removed.length === 0 ? "added" : count === 0 ? "deleted" : "modified",
      start: count === 0 ? hunk.nowAt - 1 : hunk.nowAt,
      count,
      old_start: removed.length === 0 ? hunk.oldAt - 1 : hunk.oldAt,
      old_count: removed.length,
      ...(removed.length === 0 ? {} : { removed }),
    };
  });
}

const BRANCHES: NasGitBranches = {
  root: GIT_ROOT,
  current: "main",
  local: [
    { name: "main", head: "3f2a9c1", upstream: "origin/main", ahead: 1, at: 1798880000 },
    { name: "feature/cards", head: "9b04e7d", upstream: "origin/feature/cards", behind: 2, at: 1798790000 },
    { name: "scratch", head: "51c0aa2", at: 1798000000 },
  ],
  remote: [
    { name: "origin/main", head: "c1d2e3f", at: 1798870000 },
    { name: "origin/feature/cards", head: "aa01bb2", at: 1798800000 },
    { name: "origin/release", head: "77e6d5c", at: 1797000000 },
  ],
  truncated: false,
};

/**
 * The fixture repository's git: branches that can be switched between, and one tracked file (`src/App.tsx`) whose index the page can stage lines into, as Nas's /git routes answer. `scratch` is the
 * branch git refuses to switch to, in git's own words. `read` gives the working file as the files fixture holds it now.
 */
export class FixtureGit {
  private branch = "main";
  private index = APP_HEAD;
  private readonly made = new Set<string>();

  constructor(private readonly read: (path: string) => string) {}

  /** The branch HEAD is on. */
  current(): string {
    return this.branch;
  }

  /** The letters of the tracked file's two sides for /git/status. */
  sides(): { index: "M" | "."; worktree: "M" | "." } {
    return { index: this.index === APP_HEAD ? "." : "M", worktree: this.index === this.read(GIT_TRACKED) ? "." : "M" };
  }

  hunks(path: string): NasGitHunk[] {
    return path === GIT_TRACKED ? hunksOf(lineDiff(APP_HEAD, this.read(path), 0)) : [];
  }

  show(path: string): string {
    return path === GIT_TRACKED ? APP_HEAD : OTHER_HEAD;
  }

  branches(): NasGitBranches {
    return { ...BRANCHES, current: this.branch, local: [...BRANCHES.local, ...[...this.made].map((name) => ({ name, head: "77e6d5c", upstream: `origin/${name}`, at: 1797000000 }))] };
  }

  switch(branch: string, remote: boolean): { root: string; branch: string } {
    if (branch === "scratch") {
      throw gitError(409, "git_refused", "error: Your local changes to the following files would be overwritten by checkout:\n\tsrc/App.tsx\nPlease commit your changes or stash them before you switch branches.\nAborting");
    }
    const local = remote ? branch.slice(branch.indexOf("/") + 1) : branch;
    if (remote && !this.branches().local.some((one) => one.name === local)) {
      this.made.add(local);
    }
    this.branch = local;
    return { root: GIT_ROOT, branch: local };
  }

  staging(path: string): NasGitStaging {
    const head = `diff --git a/src/App.tsx b/src/App.tsx\nindex 1111111..2222222 100644\n--- a/src/App.tsx\n+++ b/src/App.tsx\n`;
    const unstaged = path === GIT_TRACKED ? lineDiff(this.index, this.read(path), 3) : "";
    const staged = path === GIT_TRACKED ? lineDiff(APP_HEAD, this.index, 3) : "";
    const both = `${unstaged}\0${staged}`;
    let sum = 0;
    for (let at = 0; at < both.length; at++) {
      sum = (sum * 31 + both.charCodeAt(at)) >>> 0;
    }
    return { path: path.slice(GIT_ROOT.length + 1), rev: sum.toString(16).padStart(8, "0"), unstaged: unstaged === "" ? "" : head + unstaged, staged: staged === "" ? "" : head + staged };
  }

  stage(path: string, rev: string, patch: string, reverse: boolean): NasGitStaging {
    const next = this.staging(path).rev === rev ? applyPatch(this.index, patch, reverse) : null;
    if (next === null) {
      throw gitError(409, "git_stale", "the file or what is staged of it has changed");
    }
    this.index = next;
    return this.staging(path);
  }
}
