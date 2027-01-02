import { describe, expect, it } from "vitest";
import type { NasFileEntry, NasGitStatus } from "../../../../types/nas";
import { changedFiles, indexStatus, markOf, stateWords, upstreamWords, withGhosts } from "./status";

const status: NasGitStatus = {
  root: "/home/dadi/app",
  branch: "main",
  head: "abc",
  ahead: 1,
  behind: 0,
  detached: false,
  state: "none",
  truncated: false,
  files: [
    { path: "src/main.go", index: ".", worktree: "M" },
    { path: "docs/new.md", index: "A", worktree: "." },
    { path: "src/old.go", index: ".", worktree: "D" },
    { path: "scratch.txt", index: "?", worktree: "?" },
  ],
};

describe("git marks", () => {
  it("reads two letters as one mark, the loudest winning", () => {
    expect(markOf({ index: "M", worktree: "." })).toBe("modified");
    expect(markOf({ index: "A", worktree: "M" })).toBe("added");
    expect(markOf({ index: ".", worktree: "?" })).toBe("added");
    expect(markOf({ index: "M", worktree: "D" })).toBe("deleted");
    expect(markOf({ index: "U", worktree: "U" })).toBe("conflict");
  });

  it("looks files up by absolute path and rolls the loudest mark up to every folder once", () => {
    const index = indexStatus(status);
    expect(index.files.get("/home/dadi/app/src/main.go")).toBe("modified");
    expect(index.folders.get("/home/dadi/app/src")).toBe("deleted");
    expect(index.folders.get("/home/dadi/app/docs")).toBe("added");
    expect(index.folders.get("/home/dadi/app")).toBe("deleted");
    expect(index.folders.has("/home/dadi")).toBe(false);
  });

  it("lists the deleted files of each folder and says when the answer is partial", () => {
    expect(indexStatus(status).ghosts.get("/home/dadi/app/src")).toEqual(["/home/dadi/app/src/old.go"]);
    expect(indexStatus(status).partial).toBe(false);
    expect(indexStatus({ ...status, watch_partial: true }).partial).toBe(true);
  });

  it("adds a row for each deleted file in name order, folders first, never doubling a listed one", () => {
    const file = (name: string): NasFileEntry => ({ name, path: `/home/dadi/app/src/${name}`, kind: "file", size: 1, modified: "", media_type: "" });
    const dir: NasFileEntry = { ...file("lib"), kind: "folder" };
    const rows = withGhosts([dir, file("a.go"), file("z.go")], ["/home/dadi/app/src/m.go", "/home/dadi/app/src/a.go"]);
    expect(rows.map((row) => row.name)).toEqual(["lib", "a.go", "m.go", "z.go"]);
    expect(withGhosts([file("a.go")], undefined)).toHaveLength(1);
  });
});

describe("what the branch panel reads", () => {
  it("lists the changed files in git's order, each with the folder it is in", () => {
    expect(changedFiles(indexStatus(status))).toEqual([
      { path: "/home/dadi/app/src/main.go", name: "main.go", inside: "src", mark: "modified" },
      { path: "/home/dadi/app/docs/new.md", name: "new.md", inside: "docs", mark: "added" },
      { path: "/home/dadi/app/src/old.go", name: "old.go", inside: "src", mark: "deleted" },
      { path: "/home/dadi/app/scratch.txt", name: "scratch.txt", inside: "", mark: "added" },
    ]);
  });

  it("says where the branch stands against the one it follows", () => {
    const stands = (ahead: number, behind: number, upstream = "origin/main") => upstreamWords({ upstream, ahead, behind });
    expect(stands(0, 0)).toBe("Level with origin/main");
    expect(stands(1, 0)).toBe("1 commit ahead of origin/main");
    expect(stands(0, 3)).toBe("3 commits behind origin/main");
    expect(stands(2, 1)).toBe("2 ahead of and 1 behind origin/main");
    expect(stands(0, 0, "")).toBe("Follows no remote branch");
  });

  it("keeps an older box's answer readable: no commit and no upstream are empty, not missing", () => {
    const { head: _head, ...bare } = status;
    const read = indexStatus(bare);
    expect([read.head, read.upstream]).toEqual(["", ""]);
  });

  it("names what git is in the middle of, and nothing at rest or for a word it does not know", () => {
    expect(stateWords("rebase")).toBe("A rebase is in progress");
    expect(stateWords("none")).toBeNull();
    expect(stateWords("something-new")).toBeNull();
  });
});
