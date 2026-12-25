import { describe, expect, it } from "vitest";
import type { NasFileEntry } from "../../../../types/nas";
import { BOX_HOME } from "../../../../shared/lib/content/fileLink";
import { flatten, freeName, opensFor, patternOf, resultRows, rootOf, windowOf, type Listing } from "./model";

const R = `${BOX_HOME}/projects/app`;
const entry = (path: string, kind: "file" | "folder"): NasFileEntry => ({ name: path.slice(path.lastIndexOf("/") + 1), path, kind, size: 1, modified: "2026-12-24T00:00:00Z" }) as NasFileEntry;
const ready = (...entries: NasFileEntry[]): Listing => ({ state: "ready", entries });

describe("rootOf", () => {
  it("roots at a folder itself and at a file's folder, never above the box home", () => {
    expect(rootOf({ path: R, folder: true } as never)).toBe(R);
    expect(rootOf({ path: `${R}/a.ts`, folder: false } as never)).toBe(R);
    expect(rootOf({ path: "/etc/hosts", folder: false } as never)).toBe(BOX_HOME);
  });
});

describe("flatten", () => {
  const src = entry(`${R}/src`, "folder");
  const listings = new Map<string, Listing>([[R, ready(src, entry(`${R}/a.ts`, "file"))], [src.path, ready(entry(`${src.path}/b.ts`, "file"))]]);

  it("walks only the open folders, in reading order", () => {
    expect(flatten(R, new Set(), listings).map((row) => row.path)).toEqual([src.path, `${R}/a.ts`]);
    expect(flatten(R, new Set([src.path]), listings).map((row) => row.path)).toEqual([src.path, `${src.path}/b.ts`, `${R}/a.ts`]);
  });

  it("stands a state in for a folder with nothing to show", () => {
    expect(flatten(R, new Set(), new Map()).map((row) => row.kind)).toEqual(["loading"]);
    expect(flatten(R, new Set(), new Map([[R, ready()]])).map((row) => row.kind)).toEqual(["empty"]);
    expect(flatten(R, new Set(), new Map([[R, { state: "error", message: "no" } as Listing]])).map((row) => row.kind)).toEqual(["error"]);
  });

  it("stands something new at the top of the folder it is named in, in place of Empty", () => {
    expect(flatten(R, new Set([src.path]), listings, src.path).map((row) => `${row.kind}:${row.depth}`)).toEqual(["entry:0", "draft:1", "entry:1", "entry:0"]);
    expect(flatten(R, new Set(), new Map([[R, ready()]]), R).map((row) => row.kind)).toEqual(["draft"]);
  });
});

describe("the Undo row of a removed entry", () => {
  it("stands where the entry was: after the one it followed, or first", () => {
    const src = entry(`${R}/src`, "folder");
    const listings = new Map<string, Listing>([[R, ready(src, entry(`${R}/b.ts`, "file"))], [src.path, ready()]]);
    expect(flatten(R, new Set(), listings, null, { folder: R, after: src.path }).map((row) => row.kind)).toEqual(["entry", "gone", "entry"]);
    expect(flatten(R, new Set(), listings, null, { folder: R, after: null }).map((row) => row.kind)).toEqual(["gone", "entry", "entry"]);
    expect(flatten(R, new Set([src.path]), listings, null, { folder: src.path, after: null }).map((row) => `${row.kind}:${row.depth}`)).toEqual(["entry:0", "gone:1", "entry:0"]);
  });
});

describe("freeName", () => {
  it("numbers a default name past the ones taken", () => {
    expect(freeName("New folder", new Set(["a"]))).toBe("New folder");
    expect(freeName("New folder", new Set(["New folder", "New folder 2"]))).toBe("New folder 3");
  });
});

describe("windowOf and opensFor", () => {
  it("draws the visible rows plus an overscan, clamped", () => {
    expect(windowOf(0, 240, 24, 1000, 2)).toEqual({ from: 0, to: 12 });
    expect(windowOf(2400, 240, 24, 1000, 2)).toEqual({ from: 98, to: 112 });
    expect(windowOf(0, 240, 24, 3, 8)).toEqual({ from: 0, to: 3 });
  });
  it("lists the folders to open for a path, from the root", () => {
    expect(opensFor(R, `${R}/src/lib/x.ts`)).toEqual([R, `${R}/src`, `${R}/src/lib`]);
  });
});

describe("search", () => {
  it("escapes plain text and ignores case unless asked", () => {
    expect(patternOf({ text: "a.b(", regex: false, matchCase: false })).toBe("(?i)a\\.b\\(");
    expect(patternOf({ text: "a.b", regex: true, matchCase: true })).toBe("a.b");
    expect(patternOf({ text: "", regex: false, matchCase: false })).toBe("");
  });
  it("groups matches by file in first-match order and numbers the lines", () => {
    const rows = resultRows([{ path: "b", line: 1, text: " x " }, { path: "a", line: 2, text: "y" }, { path: "b", line: 5, text: "z" }]);
    expect(rows.map((row) => (row.kind === "file" ? `${row.path}:${row.count}` : `${row.path}#${row.index}`))).toEqual(["b:2", "b#0", "b#1", "a:1", "a#2"]);
  });
});
