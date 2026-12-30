import { describe, expect, it, vi } from "vitest";
import { BOX_HOME } from "../../../shared/lib/content/fileLink";
import type { NasFolders } from "../../../types/nas";
import { childPlaces, FolderMirror, FOLDERS_KEY, matchPlaces, type FolderMirrorDeps } from "./folders";

const at = (path: string) => `${BOX_HOME}/${path}`;

function harness(answers: Array<NasFolders | Error>, kept: Record<string, string> = {}) {
  const store = new Map(Object.entries(kept));
  const timers: Array<() => void> = [];
  const folders = vi.fn(async (_since?: { epoch: string; rev: number }) => {
    const next = answers.shift();
    if (next === undefined) throw new Error("no answer left");
    if (next instanceof Error) throw next;
    return next;
  });
  const deps: FolderMirrorDeps = { folders, storage: { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => void store.set(key, value) }, later: (run) => void timers.push(run) };
  return { mirror: new FolderMirror(deps), folders, store, flush: () => timers.splice(0).forEach((run) => run()) };
}

describe("this device's copy of the box's folders", () => {
  it("reads the whole list once, keeps it on disk, and holds absolute paths newest first", async () => {
    const { mirror, folders, store, flush } = harness([{ epoch: "e1", rev: 4, indexing: false, folders: ["Projects/lumen", "Documents"] }]);
    expect(mirror.snapshot().known).toBe(false);
    await mirror.sync();
    expect(folders).toHaveBeenCalledWith(undefined);
    expect(mirror.snapshot()).toMatchObject({ known: true, folders: [at("Projects/lumen"), at("Documents")] });
    flush();
    expect(JSON.parse(store.get(FOLDERS_KEY)!)).toEqual({ epoch: "e1", rev: 4, folders: ["Projects/lumen", "Documents"] });
  });

  it("starts from what it kept, and asks only for what changed since", async () => {
    const { mirror, folders } = harness([{ epoch: "e1", rev: 6, indexing: false, added: ["Projects/kites"], removed: ["Documents"] }], { [FOLDERS_KEY]: JSON.stringify({ epoch: "e1", rev: 4, folders: ["Projects/lumen", "Documents"] }) });
    expect(mirror.snapshot()).toMatchObject({ known: true, folders: [at("Projects/lumen"), at("Documents")] });
    await mirror.sync();
    expect(folders).toHaveBeenCalledWith({ epoch: "e1", rev: 4 });
    expect(mirror.snapshot().folders).toEqual([at("Projects/kites"), at("Projects/lumen")]);
  });

  it("applies an event that follows the revision held, without asking", async () => {
    const { mirror, folders } = harness([{ epoch: "e1", rev: 4, indexing: false, folders: ["Projects/lumen"] }]);
    await mirror.sync();
    expect(mirror.take({ type: "fs_folders", epoch: "e1", from: 4, rev: 5, added: ["Inbox/Downloads"], removed: [] })).toBe(true);
    expect(mirror.snapshot().folders).toEqual([at("Inbox/Downloads"), at("Projects/lumen")]);
    expect(folders).toHaveBeenCalledTimes(1);
    expect(mirror.take({ type: "fs_changed", path: "/x" })).toBe(false);
  });

  it("asks again when an event was missed, carries no lists, or comes from another run of the box", async () => {
    const { mirror, folders } = harness([
      { epoch: "e1", rev: 4, indexing: false, folders: ["a"] },
      { epoch: "e1", rev: 7, indexing: false, added: ["b"], removed: [] },
      { epoch: "e1", rev: 8, indexing: false, added: ["c"], removed: ["a"] },
      { epoch: "e2", rev: 1, indexing: false, folders: ["z"] },
    ]);
    await mirror.sync();
    mirror.take({ type: "fs_folders", epoch: "e1", from: 6, rev: 7, added: ["b"], removed: [] });
    await mirror.settled();
    expect(folders).toHaveBeenLastCalledWith({ epoch: "e1", rev: 4 });
    expect(mirror.snapshot().folders).toEqual([at("b"), at("a")]);
    mirror.take({ type: "fs_folders", epoch: "e1", from: 7, rev: 8 });
    await mirror.settled();
    expect(mirror.snapshot().folders).toEqual([at("c"), at("b")]);
    mirror.take({ type: "fs_folders", epoch: "e2", from: 0, rev: 1 });
    await mirror.settled();
    expect(mirror.snapshot().folders).toEqual([at("z")]);
    // An event already held changes nothing and asks nothing.
    mirror.take({ type: "fs_folders", epoch: "e2", from: 0, rev: 1 });
    expect(folders).toHaveBeenCalledTimes(4);
  });

  it("reads again shortly while the box is still reading its home", async () => {
    const { mirror, folders, flush } = harness([
      { epoch: "e1", rev: 0, indexing: true, folders: ["a"] },
      { epoch: "e1", rev: 1, indexing: false, folders: ["a", "b"] },
    ]);
    await mirror.sync();
    flush();
    await mirror.settled();
    expect(folders).toHaveBeenCalledTimes(2);
    expect(mirror.snapshot().folders).toEqual([at("a"), at("b")]);
  });

  it("keeps what it holds when the box cannot be reached", async () => {
    const { mirror } = harness([new Error("offline")], { [FOLDERS_KEY]: JSON.stringify({ epoch: "e1", rev: 4, folders: ["a"] }) });
    await mirror.sync();
    expect(mirror.snapshot().folders).toEqual([at("a")]);
  });

  it("remembers the files a search answered with, newest answer first", () => {
    const { mirror } = harness([]);
    mirror.noteFiles([{ path: at("a.md"), is_dir: false }, { path: at("Projects"), is_dir: true }]);
    mirror.noteFiles([{ path: at("b.md"), is_dir: false }, { path: at("a.md"), is_dir: false }]);
    expect(mirror.snapshot().files).toEqual([at("b.md"), at("a.md")]);
  });
});

describe("finding a place on this device", () => {
  const folders = ["Projects/resume-site", "Documents/Resumes", "Projects/old-resume-builder", "Projects/lumen", "School/Semester 5/BIO 210"].map(at);

  it("ranks a name that begins with the text over one that holds it, and keeps the order given within a rank", () => {
    expect(matchPlaces(folders, true, "resume", 10).map((hit) => hit.path)).toEqual([at("Projects/resume-site"), at("Documents/Resumes"), at("Projects/old-resume-builder")]);
    expect(matchPlaces(folders, true, "zzqx", 10)).toEqual([]);
    expect(matchPlaces(folders, true, "resume", 1)).toHaveLength(1);
  });

  it("lists what a folder holds, narrowed by the name begun", () => {
    expect(childPlaces(folders, true, at("Projects"), "", 10).map((hit) => hit.path)).toEqual([at("Projects/lumen"), at("Projects/old-resume-builder"), at("Projects/resume-site")]);
    expect(childPlaces(folders, true, at("School/Semester 5"), "BIO", 10).map((hit) => hit.path)).toEqual([at("School/Semester 5/BIO 210")]);
  });
});
