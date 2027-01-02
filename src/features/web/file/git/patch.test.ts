import { describe, expect, it } from "vitest";
import { applyPatch, lineDiff } from "../../../../dev/fixtures/git";
import type { NasGitHunk } from "../../../../types/nas";
import { chosenLines, hunkStaging, readDiff, revertEdit, stagePatch, unstagePatch } from "./patch";

const HEAD_FILE = `${["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"].join("\n")}\n`;
// Line 2 replaced by two lines, a line added after five, ten and eleven removed.
const WORK_FILE = `${["one", "TWO", "two and a half", "three", "four", "five", "new", "six", "seven", "eight", "nine", "twelve"].join("\n")}\n`;
const HEADER = "diff --git a/f.txt b/f.txt\nindex 1111111..2222222 100644\n--- a/f.txt\n+++ b/f.txt\n";

const diffOf = (before: string, after: string) => HEADER + lineDiff(before, after, 3);

/** The gutter's hunks: the zero-context diff of the last commit against the working file. */
function gutter(before: string, after: string): NasGitHunk[] {
  return readDiff(lineDiff(before, after, 0)).hunks.map((hunk) => {
    const removed = hunk.lines.filter((line) => line.sign === "-").map((line) => line.text);
    const count = hunk.lines.filter((line) => line.sign === "+").length;
    return { kind: removed.length === 0 ? "added" : count === 0 ? "deleted" : "modified", start: count === 0 ? hunk.nowAt - 1 : hunk.nowAt, count, old_start: removed.length === 0 ? hunk.oldAt - 1 : hunk.oldAt, old_count: removed.length, removed };
  });
}

const staging = (index: string) => ({ path: "f.txt", rev: "r", unstaged: index === WORK_FILE ? "" : diffOf(index, WORK_FILE), staged: index === HEAD_FILE ? "" : diffOf(HEAD_FILE, index) });

describe("stagePatch and unstagePatch", () => {
  const [modified, added, deleted] = gutter(HEAD_FILE, WORK_FILE) as [NasGitHunk, NasGitHunk, NasGitHunk];

  it("reads the gutter's three hunks from the fixture", () => {
    expect([modified.kind, added.kind, deleted.kind]).toEqual(["modified", "added", "deleted"]);
    expect([modified.start, modified.count, added.start, added.count, deleted.start, deleted.count]).toEqual([2, 2, 7, 1, 11, 0]);
  });

  it("stages one hunk of several that share a unified hunk, and only it", () => {
    const patch = stagePatch(diffOf(HEAD_FILE, WORK_FILE), { start: added.start, count: added.count })!;
    const index = applyPatch(HEAD_FILE, patch, false)!;
    expect(index).toBe(HEAD_FILE.replace("five\n", "five\nnew\n"));
    // What is left unstaged is exactly the other two hunks.
    expect(gutter(index, WORK_FILE).map((hunk) => hunk.kind)).toEqual(["modified", "deleted"]);
  });

  it("stages a modified hunk with the lines it replaced, and a removal by the gap it left", () => {
    const first = applyPatch(HEAD_FILE, stagePatch(diffOf(HEAD_FILE, WORK_FILE), { start: modified.start, count: modified.count })!, false)!;
    expect(first).toBe(HEAD_FILE.replace("two\n", "TWO\ntwo and a half\n"));
    const second = applyPatch(first, stagePatch(diffOf(first, WORK_FILE), { start: deleted.start, count: 0 })!, false)!;
    expect(second).toBe(first.replace("ten\neleven\n", ""));
  });

  it("staging every hunk one after another makes the index the working file", () => {
    let index = HEAD_FILE;
    for (const hunk of [deleted, modified, added]) {
      index = applyPatch(index, stagePatch(diffOf(index, WORK_FILE), { start: hunk.start, count: hunk.count })!, false)!;
    }
    expect(index).toBe(WORK_FILE);
    expect(stagePatch("", { start: 1, count: 1 })).toBeNull();
  });

  it("stages chosen lines of a hunk: the replaced lines go with its first line only", () => {
    const second = applyPatch(HEAD_FILE, stagePatch(diffOf(HEAD_FILE, WORK_FILE), { start: 3, count: 1 })!, false)!;
    expect(second).toBe(HEAD_FILE.replace("two\n", "two\ntwo and a half\n"));
    const first = applyPatch(HEAD_FILE, stagePatch(diffOf(HEAD_FILE, WORK_FILE), { start: 2, count: 1 })!, false)!;
    expect(first).toBe(HEAD_FILE.replace("two\n", "TWO\n"));
  });

  it("takes one staged hunk back out and leaves the others staged", () => {
    const patch = unstagePatch(diffOf(HEAD_FILE, WORK_FILE), modified)!;
    const index = applyPatch(WORK_FILE, patch, true)!;
    expect(index).toBe(WORK_FILE.replace("TWO\ntwo and a half\n", "two\n"));
    const again = applyPatch(index, unstagePatch(diffOf(HEAD_FILE, index), deleted)!, true)!;
    expect(again).toBe(index.replace("nine\n", "nine\nten\neleven\n"));
    const last = applyPatch(again, unstagePatch(diffOf(HEAD_FILE, again), added)!, true)!;
    expect(last).toBe(HEAD_FILE);
    expect(unstagePatch(diffOf(HEAD_FILE, again), modified)).toBeNull();
  });

  it("says how much of a hunk is staged", () => {
    expect(hunkStaging(staging(HEAD_FILE), modified)?.state).toBe("none");
    expect(hunkStaging(staging(WORK_FILE), modified)?.state).toBe("all");
    expect(hunkStaging(staging(HEAD_FILE.replace("two\n", "TWO\n")), modified)?.state).toBe("part");
    // Another hunk being staged says nothing about this one.
    expect(hunkStaging(staging(HEAD_FILE.replace("five\n", "five\nnew\n")), modified)?.state).toBe("none");
    // With lines chosen the state is still the whole hunk's, and Stage is only for chosen lines that are not staged yet.
    const partly = staging(HEAD_FILE.replace("two\n", "two\ntwo and a half\n"));
    expect(hunkStaging(partly, modified, { start: 3, count: 1 })).toMatchObject({ state: "part", stage: null });
    expect(hunkStaging(partly, modified, { start: 2, count: 1 })?.stage).not.toBeNull();
    expect(hunkStaging({ path: "f.txt", rev: "r", unstaged: "", staged: "" }, modified)).toBeNull();
  });

  it("writes counts git accepts for a stretch with nothing on one side", () => {
    const patch = stagePatch(HEADER + lineDiff("", "a\nb\n", 3), { start: 1, count: 1 })!;
    expect(patch.slice(HEADER.length)).toBe("@@ -0,0 +1 @@\n+a\n");
    expect(stagePatch(HEADER + lineDiff("a\nb\n", "", 3), { start: 0, count: 0 })!.slice(HEADER.length)).toBe("@@ -1,2 +0,0 @@\n-a\n-b\n");
  });

  it("keeps the no-newline mark with its line", () => {
    const diff = `${HEADER}@@ -1,2 +1,2 @@\n a\n-b\n\\ No newline at end of file\n+B\n\\ No newline at end of file\n`;
    expect(stagePatch(diff, { start: 2, count: 1 })).toBe(diff);
  });
});

describe("revertEdit and chosenLines", () => {
  const modified: NasGitHunk = { kind: "modified", start: 8, count: 3, old_start: 7, old_count: 1, removed: ["old"] };

  it("puts a hunk back whole", () => {
    expect(revertEdit(modified, ["old"])).toEqual({ from: 8, count: 3, insert: ["old"] });
    expect(revertEdit({ kind: "added", start: 2, count: 1, old_start: 1, old_count: 0 }, [])).toEqual({ from: 2, count: 1, insert: [] });
    expect(revertEdit({ kind: "deleted", start: 13, count: 0, old_start: 11, old_count: 2, removed: ["a", "b"] }, ["a", "b"])).toEqual({ from: 14, count: 0, insert: ["a", "b"] });
  });

  it("puts chosen lines back: the old lines return with the hunk's first line only", () => {
    expect(revertEdit(modified, ["old"], { start: 9, count: 2 })).toEqual({ from: 9, count: 2, insert: [] });
    expect(revertEdit(modified, ["old"], { start: 8, count: 1 })).toEqual({ from: 8, count: 1, insert: ["old"] });
  });

  it("takes a selection as chosen lines only when it is part of the hunk", () => {
    expect(chosenLines(modified, { from: 9, to: 12 })).toEqual({ start: 9, count: 2 });
    expect(chosenLines(modified, { from: 1, to: 8 })).toEqual({ start: 8, count: 1 });
    expect(chosenLines(modified, { from: 8, to: 10 })).toBeNull();
    expect(chosenLines(modified, { from: 1, to: 5 })).toBeNull();
    expect(chosenLines(modified, null)).toBeNull();
  });
});
