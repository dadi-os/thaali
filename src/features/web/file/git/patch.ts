import type { NasGitHunk, NasGitStaging } from "../../../../types/nas";

/** A stretch of lines in the working file, 1-based; `count` 0 stands for the gap after line `start` (where lines were removed). */
export type LineRange = { start: number; count: number };

/** One line of a unified hunk with where it sits: `old` and `now` are the numbers the next old and new line have at this point. */
export type PatchLine = { sign: " " | "+" | "-"; text: string; old: number; now: number; bare: boolean };

/** One hunk of a unified diff, its lines numbered. */
export type PatchHunk = { oldAt: number; nowAt: number; lines: PatchLine[] };

const HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** The position of a hunk side's first line: a header of count 0 names the line before. */
const firstOf = (start: number, count: number): number => (count === 0 ? start + 1 : start);

/** Reads a one-file unified diff into its header (everything before the first hunk) and its hunks. `bare` marks a line the diff says has no newline after it. */
export function readDiff(diff: string): { head: string; hunks: PatchHunk[] } {
  const at = diff.startsWith("@@ ") ? 0 : diff.indexOf("\n@@ ") + 1;
  if (at === 0 && !diff.startsWith("@@ ")) {
    return { head: diff, hunks: [] };
  }
  const hunks: PatchHunk[] = [];
  let old = 0;
  let now = 0;
  for (const line of diff.slice(at).split("\n")) {
    const header = HEADER.exec(line);
    if (header !== null) {
      old = firstOf(Number(header[1]), Number(header[2] ?? 1));
      now = firstOf(Number(header[3]), Number(header[4] ?? 1));
      hunks.push({ oldAt: old, nowAt: now, lines: [] });
      continue;
    }
    const hunk = hunks[hunks.length - 1];
    const sign = line[0];
    if (hunk === undefined) {
      continue;
    }
    if (sign === "\\") {
      const last = hunk.lines[hunk.lines.length - 1];
      if (last !== undefined) {
        last.bare = true;
      }
    } else if (sign === " " || sign === "+" || sign === "-") {
      hunk.lines.push({ sign, text: line.slice(1), old, now, bare: false });
      old += sign === "+" ? 0 : 1;
      now += sign === "-" ? 0 : 1;
    }
  }
  return { head: diff.slice(0, at), hunks };
}

/** A run of changed lines with no unchanged line between them: what one gutter bar stands for. */
type Block = { lines: PatchLine[]; added: PatchLine[]; removed: PatchLine[] };

function blocksOf(hunk: PatchHunk): Block[] {
  const blocks: Block[] = [];
  let open: Block | null = null;
  for (const line of hunk.lines) {
    if (line.sign === " ") {
      open = null;
      continue;
    }
    if (open === null) {
      open = { lines: [], added: [], removed: [] };
      blocks.push(open);
    }
    open.lines.push(line);
    (line.sign === "+" ? open.added : open.removed).push(line);
  }
  return blocks;
}

/**
 * Writes the chosen changes of a diff that was read as a patch, or null when none is chosen. Forward (for staging) the patch applies to the diff's old side: a `+` line left out is dropped and a `-` line left out
 * stays as context. Reversed (for unstaging) it is taken back out of the diff's new side: a `-` line left out is dropped and a `+` line left out stays as context. Counts and starts are written anew.
 */
function pick({ head, hunks }: { head: string; hunks: PatchHunk[] }, chosen: ReadonlySet<PatchLine>, reverse: boolean): string | null {
  const drop = reverse ? "-" : "+";
  let shift = 0;
  let out = "";
  for (const hunk of hunks) {
    const kept = hunk.lines.filter((line) => line.sign === " " || chosen.has(line) || line.sign !== drop).map((line) => (line.sign === " " || chosen.has(line) ? line : { ...line, sign: " " as const }));
    if (!kept.some((line) => line.sign !== " ")) {
      continue;
    }
    const olds = kept.filter((line) => line.sign !== "+").length;
    const nows = kept.filter((line) => line.sign !== "-").length;
    // The side the patch is matched against keeps its place; the other side moves by what earlier hunks of this patch added or took away.
    const oldAt = reverse ? hunk.nowAt - shift : hunk.oldAt;
    const nowAt = reverse ? hunk.nowAt : hunk.oldAt + shift;
    out += `@@ -${olds === 0 ? oldAt - 1 : oldAt}${olds === 1 ? "" : `,${olds}`} +${nows === 0 ? nowAt - 1 : nowAt}${nows === 1 ? "" : `,${nows}`} @@\n`;
    for (const line of kept) {
      out += `${line.sign}${line.text}\n${line.bare ? "\\ No newline at end of file\n" : ""}`;
    }
    shift += nows - olds;
  }
  return out === "" ? null : head + out;
}

/**
 * The patch that stages what `range` of the working file holds, from a file's `unstaged` diff; null when nothing there is unstaged. A changed stretch is staged whole when the range covers it. When
 * the range covers only some of its new lines, those lines are staged, and the lines it replaced go with them only if its first new line is among them. Removed lines with nothing in their place are
 * staged when the range reaches the gap they left.
 */
export function stagePatch(unstaged: string, range: LineRange): string | null {
  const first = range.start;
  const last = range.start + Math.max(range.count, 1) - 1;
  const chosen = new Set<PatchLine>();
  const read = readDiff(unstaged);
  for (const hunk of read.hunks) {
    for (const block of blocksOf(hunk)) {
      const added = block.added.filter((line) => line.now >= first && line.now <= last);
      added.forEach((line) => chosen.add(line));
      const gap = block.lines[0]!.now - 1;
      const withRemoved = block.added.length === 0 ? (range.count === 0 ? gap === range.start : gap >= first - 1 && gap <= last) : added.includes(block.added[0]!);
      if (withRemoved) {
        block.removed.forEach((line) => chosen.add(line));
      }
    }
  }
  return pick(read, chosen, false);
}

/** The patch that takes the staged part of one gutter hunk back out of the index, from a file's `staged` diff; null when nothing of it is staged. The hunk is matched by the lines of the last commit it replaced. */
export function unstagePatch(staged: string, hunk: Pick<NasGitHunk, "old_start" | "old_count" | "removed" | "kind">): string | null {
  const count = hunk.old_count ?? hunk.removed?.length ?? 0;
  // git counts a stretch that replaced nothing from the line before it.
  const first = count === 0 ? hunk.old_start + 1 : hunk.old_start;
  const last = first + count - 1;
  const chosen = new Set<PatchLine>();
  const read = readDiff(staged);
  for (const part of read.hunks) {
    for (const block of blocksOf(part)) {
      const touches = block.removed.length === 0 ? block.lines[0]!.old >= first && block.lines[0]!.old <= last + 1 : block.removed.some((line) => line.old >= first && line.old <= last) || (count === 0 && block.removed[0]!.old === first);
      if (touches) {
        block.lines.forEach((line) => chosen.add(line));
      }
    }
  }
  return pick(read, chosen, true);
}

/** How much of a gutter hunk is staged, and the patches that would stage the rest and take the staged part back. */
export type HunkStaging = { state: "none" | "part" | "all"; stage: string | null; unstage: string | null };

/** Reads a file's staging for one gutter hunk (or the lines of it in `range`); null when neither diff holds any of it, so nothing can be offered. */
export function hunkStaging(staging: NasGitStaging, hunk: NasGitHunk, range: LineRange = { start: hunk.start, count: hunk.count }): HunkStaging | null {
  const whole = stagePatch(staging.unstaged, { start: hunk.start, count: hunk.count });
  const unstage = unstagePatch(staging.staged, hunk);
  if (whole === null && unstage === null) {
    return null;
  }
  // The state is the whole hunk's; Stage is for the lines asked about, and is not offered when those are staged already.
  return { state: whole === null ? "all" : unstage === null ? "none" : "part", stage: stagePatch(staging.unstaged, range), unstage };
}

/**
 * The lines that put a gutter hunk back as the last commit had it: replace `count` lines from line `from` of the buffer with `insert`. With `range` (some of the hunk's new lines) only those lines
 * go, and the lines they replaced come back only if the hunk's first new line is among them, as in {@link stagePatch}. `before` is the hunk's lines in the last commit.
 */
export function revertEdit(hunk: NasGitHunk, before: readonly string[], range?: LineRange): { from: number; count: number; insert: readonly string[] } {
  if (hunk.kind === "deleted") {
    return { from: hunk.start + 1, count: 0, insert: before };
  }
  if (range === undefined) {
    return { from: hunk.start, count: hunk.count, insert: before };
  }
  return { from: range.start, count: range.count, insert: range.start === hunk.start ? before : [] };
}

/** The part of a selection that lies in a hunk's new lines when it covers some but not all of them; null when the selection is empty, misses the hunk or covers all of it. */
export function chosenLines(hunk: NasGitHunk, selection: { from: number; to: number } | null): LineRange | null {
  if (selection === null || hunk.count === 0) {
    return null;
  }
  const start = Math.max(selection.from, hunk.start);
  const end = Math.min(selection.to, hunk.start + hunk.count - 1);
  return end < start || (start === hunk.start && end === hunk.start + hunk.count - 1) ? null : { start, count: end - start + 1 };
}
