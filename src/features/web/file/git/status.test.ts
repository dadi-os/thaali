import { describe, expect, it } from "vitest";
import type { NasFileEntry, NasGitStatus } from "../../../../types/nas";
import { indexStatus, markOf, withGhosts } from "./status";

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
