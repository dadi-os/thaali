import { describe, expect, it } from "vitest";
import { fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { boxQuery, markOf, restingRows, searchRows } from "./rows";

const HOME = "/var/home/dadi";
const blank = { ...fixtureTab("blank", "w", 0, false, "", "about:blank"), where: "local" as const, state: "frozen" as const };
const page = (id: string, pinned: boolean, title: string, url: string, last = "2026-12-24T08:00:00Z"): NasWebTab => ({ ...fixtureTab(id, "w", 1, pinned, title, url), last_used_at: last });
const tree = (tabs: NasWebTab[]): NasWebTree => ({ rev: 1, workspaces: [fixtureWorkspace("w", "W", 0), fixtureWorkspace("v", "V", 1)], folders: [], tabs: [blank, ...tabs] });
const file = (id: string, path: string): NasWebTab => ({ ...page(id, false, "", ""), kind: "file", path });
const entries = [
  { path: `${HOME}/projects/thaali/src/components/Card.tsx`, is_dir: false },
  { path: `${HOME}/projects/thaali`, is_dir: true },
  { path: `${HOME}/Inbox/2026-12/cardio-plan.pdf`, is_dir: false },
];
const keys = (rows: Array<{ key: string }>) => rows.map((row) => row.key);

describe("restingRows", () => {
  it("lists pinned tabs, then recent ones newest first without the blank tab or another blank page, then a new terminal", () => {
    const rows = restingRows(
      tree([page("p", true, "GitHub", "https://github.com/"), page("old", false, "Old", "https://old.example/", "2026-12-01T00:00:00Z"), page("new", false, "New", "https://new.example/", "2026-12-24T09:00:00Z"), page("empty", false, "", "about:blank"), file("f", "file:///var/home/dadi/a/notes.md")]),
      blank,
    );
    expect(keys(rows)).toEqual(["tab:p", "tab:new", "tab:f", "tab:old", "terminal:new"]);
    expect(rows.map((row) => row.group)).toEqual(["Pinned", "Recent", "Recent", "Recent", undefined]);
    expect(rows.map((row) => row.mark)).toEqual(["web", "web", "file", "web", "terminal"]);
  });

  it("is only a new terminal in a workspace with nothing else, and ignores other workspaces' tabs", () => {
    const other = { ...page("x", true, "Elsewhere", "https://else.example/"), workspace_id: "v" };
    expect(keys(restingRows(tree([other]), blank))).toEqual(["terminal:new"]);
  });
});

describe("markOf", () => {
  it("marks each kind of tab, a folder tab apart from a file tab, and leaves out the kinds the page cannot open", () => {
    expect(markOf(page("a", false, "A", "https://a.example/"))).toBe("web");
    expect(markOf(file("f", "file:///var/home/dadi/a/"))).toBe("folder");
    expect(markOf(file("f", "file:///var/home/dadi/a/b.md"))).toBe("file");
    expect(markOf({ ...page("t", false, "", ""), kind: "terminal" })).toBe("terminal");
    expect(markOf({ ...page("s", false, "", ""), kind: "session" })).toBeNull();
  });
});

describe("searchRows", () => {
  const search = (query: string, tabs: NasWebTab[] = []) => searchRows(query, tree(tabs), blank, entries, "google");

  it("matches files and folders by path as a subsequence, best first, marking folders with a trailing slash", () => {
    const rows = search("card");
    expect(keys(rows).sort()).toEqual([`path:${HOME}/Inbox/2026-12/cardio-plan.pdf`, `path:${HOME}/projects/thaali/src/components/Card.tsx`, "address"].sort());
    expect(rows.find((row) => row.label === "Card.tsx")).toMatchObject({ mark: "file", at: [0, 1, 2, 3] });
    const folder = search("thaali").find((row) => row.mark === "folder")!;
    expect(folder.label).toBe("thaali/");
    expect(folder.target).toEqual({ kind: "path", path: `${HOME}/projects/thaali`, folder: true });
  });

  it("lists a file once: its open tab stands for it", () => {
    const rows = search("card", [file("f", `file://${HOME}/projects/thaali/src/components/Card.tsx`)]);
    expect(rows.filter((row) => row.label === "Card.tsx").map((row) => row.key)).toEqual(["tab:f"]);
  });

  it("finds open tabs by title or host, and puts what the address bar would do after the matches for a single word", () => {
    const rows = search("linear", [page("l", true, "Linear", "https://linear.app/")]);
    expect(keys(rows)).toEqual(["tab:l", "address"]);
    expect(rows[1]!.target).toEqual({ kind: "address", url: "https://www.google.com/search?q=linear" });
  });

  it("puts the address row first for an address, or for text that matches nothing here, and a search otherwise last", () => {
    expect(search("example.com")[0]).toMatchObject({ key: "address", detail: "example.com", target: { kind: "address", url: "https://example.com" } });
    expect(search("best pizza near me")[0]!.detail).toBe("Search Google");
    expect(keys(search("zzqx"))).toEqual(["address"]);
  });

  it("treats a box path as a place in the files, never as a web address", () => {
    expect(boxQuery("~/projects/th")).toBe("projects/th");
    expect(boxQuery(`${HOME}/Inbox`)).toBe("Inbox");
    expect(boxQuery("/projects")).toBe("projects");
    expect(boxQuery("example.com")).toBeNull();
    const rows = search("~/projects/th");
    expect(rows.every((row) => row.key !== "address")).toBe(true);
    expect(rows[0]!.mark === "file" || rows[0]!.mark === "folder").toBe(true);
  });

  it("offers a new terminal when what is typed fits it, with its letters marked", () => {
    const rows = search("term");
    expect(rows.find((row) => row.key === "terminal:new")).toMatchObject({ at: [4, 5, 6, 7] });
    expect(keys(search("new terminal"))).toEqual(["terminal:new", "address"]);
    expect(keys(search("card"))).not.toContain("terminal:new");
  });
});
