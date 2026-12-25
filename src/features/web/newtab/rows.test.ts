import { describe, expect, it } from "vitest";
import { fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";
import type { AgentRecord } from "../../../types/hath";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { boxPath, markOf, restingRows, searchRows } from "./rows";

const HOME = "/var/home/ankur";
const blank = { ...fixtureTab("blank", "w", 0, false, "", "about:blank"), where: "local" as const, state: "frozen" as const };
const page = (id: string, pinned: boolean, title: string, url: string, last = "2026-12-24T08:00:00Z"): NasWebTab => ({ ...fixtureTab(id, "w", 1, pinned, title, url), last_used_at: last });
const tree = (tabs: NasWebTab[]): NasWebTree => ({ rev: 1, workspaces: [fixtureWorkspace("w", "W", 0), fixtureWorkspace("v", "V", 1)], folders: [], tabs: [blank, ...tabs] });
const file = (id: string, path: string): NasWebTab => ({ ...page(id, false, "", ""), kind: "file", path });
const entries = [
  { path: `${HOME}/projects/thaali/src/components/Card.tsx`, is_dir: false },
  { path: `${HOME}/projects/thaali`, is_dir: true },
  { path: `${HOME}/Inbox/2026-12/cardio-plan.pdf`, is_dir: false },
];
const agents = [{ id: "ag1", name: "application-manager", active: true, description: "Applies for jobs" }] as unknown as AgentRecord[];
const keys = (rows: Array<{ key: string }>) => rows.map((row) => row.key);

describe("restingRows", () => {
  it("lists pinned tabs, then recent ones newest first without the blank tab or another blank page, then what it can make", () => {
    const rows = restingRows(
      tree([page("p", true, "GitHub", "https://github.com/"), page("old", false, "Old", "https://old.example/", "2026-12-01T00:00:00Z"), page("new", false, "New", "https://new.example/", "2026-12-24T09:00:00Z"), page("empty", false, "", "about:blank"), file("f", "file:///var/home/ankur/a/notes.md")]),
      blank,
    );
    expect(keys(rows)).toEqual(["tab:p", "tab:new", "tab:f", "tab:old", "command:term", "command:e", "command:mkdir"]);
    expect(rows.map((row) => row.group)).toEqual(["Pinned", "Recent", "Recent", "Recent", "Make", "Make", "Make"]);
  });

  it("is only what it can make in a workspace with nothing else, and ignores other workspaces' tabs", () => {
    const other = { ...page("x", true, "Elsewhere", "https://else.example/"), workspace_id: "v" };
    expect(keys(restingRows(tree([other]), blank))).toEqual(["command:term", "command:e", "command:mkdir"]);
  });
});

describe("markOf", () => {
  it("marks each kind of tab, a folder tab apart from a file tab, and leaves out the kinds the page cannot open", () => {
    expect(markOf(page("a", false, "A", "https://a.example/"))).toBe("web");
    expect(markOf(file("f", "file:///var/home/ankur/a/"))).toBe("folder");
    expect(markOf(file("f", "file:///var/home/ankur/a/b.md"))).toBe("file");
    expect(markOf({ ...page("t", false, "", ""), kind: "terminal" })).toBe("terminal");
    expect(markOf({ ...page("s", false, "", ""), kind: "session" })).toBeNull();
  });
});

describe("boxPath", () => {
  it("reads ~/x, /x and an absolute path under the home as places in your files, and anything else as not a path", () => {
    expect(boxPath("~/projects/th")).toBe(`${HOME}/projects/th`);
    expect(boxPath(`${HOME}/Inbox`)).toBe(`${HOME}/Inbox`);
    expect(boxPath("/projects")).toBe(`${HOME}/projects`);
    expect(boxPath("example.com")).toBeNull();
  });
});

describe("searchRows", () => {
  const search = (query: string, tabs: NasWebTab[] = []) => searchRows(query, { tree: tree(tabs), tab: blank, agents, entries, engine: "google" });

  it("matches files and folders by path as a subsequence, best first, marking folders with a trailing slash", () => {
    const rows = search("card");
    expect(keys(rows).sort()).toEqual([`path:${HOME}/Inbox/2026-12/cardio-plan.pdf`, `path:${HOME}/projects/thaali/src/components/Card.tsx`, "address"].sort());
    expect(rows.find((row) => row.label === "Card.tsx")).toMatchObject({ at: [0, 1, 2, 3], action: { kind: "path", folder: false } });
    const folder = search("thaali").find((row) => row.action.kind === "path" && row.action.folder)!;
    expect(folder.label).toBe("thaali/");
  });

  it("lists a file once: its open tab stands for it", () => {
    const rows = search("card", [file("f", `file://${HOME}/projects/thaali/src/components/Card.tsx`)]);
    expect(rows.filter((row) => row.label === "Card.tsx").map((row) => row.key)).toEqual(["tab:f"]);
  });

  it("finds open tabs by title or host and agents by name, and puts what the address bar would do last for a single word", () => {
    const rows = search("linear", [page("l", true, "Linear", "https://linear.app/")]);
    expect(keys(rows)).toEqual(["tab:l", "address"]);
    expect(rows[1]!.action).toEqual({ kind: "address", url: "https://www.google.com/search?q=linear" });
    expect(search("appl")[0]).toMatchObject({ key: "agent:ag1", action: { kind: "agent", id: "ag1" } });
  });

  it("puts the address row first for an address, or for text that matches nothing here", () => {
    expect(search("example.com")[0]).toMatchObject({ key: "address", detail: "example.com", action: { kind: "address", url: "https://example.com" } });
    expect(search("best pizza near me")[0]!.detail).toBe("Search Google");
    expect(keys(search("zzqx"))).toEqual(["address"]);
  });

  it("treats a box path as a place in the files, never as a web address, and offers to create what is not there", () => {
    const rows = search("~/projects/th");
    expect(rows.every((row) => row.key !== "address")).toBe(true);
    expect(rows[0]!.action.kind).toBe("path");
    const made = search("~/projects/new-note.md");
    expect(made[0]).toMatchObject({ action: { kind: "create", path: `${HOME}/projects/new-note.md`, folder: false }, enter: "Create ~/projects/new-note.md and open it" });
    expect(made).toHaveLength(1);
    expect(search("~/projects/plain")[0]!.action).toMatchObject({ kind: "create", folder: true });
    expect(search("~/projects/fresh/")[0]!.action).toEqual({ kind: "create", path: `${HOME}/projects/fresh`, folder: true });
    expect(keys(search("~/projects/thaali")).some((key) => key.startsWith("create:"))).toBe(false);
  });

  it("finds an agent with @ and searches the web with ?, even for text that reads as an address", () => {
    expect(keys(search("@man"))).toEqual(["agent:ag1"]);
    expect(search("?example.com")[0]).toMatchObject({ action: { kind: "address", url: "https://www.google.com/search?q=example.com" } });
  });

  it("runs a colon line: verbs list as the command is typed, and its argument makes the file or folder", () => {
    expect(keys(search(":"))).toEqual(["command:term", "command:e", "command:mkdir"]);
    expect(keys(search(":m"))).toEqual(["command:mkdir"]);
    expect(search(":e")[0]!.action).toEqual({ kind: "complete", text: ":e " });
    expect(search(":term")[0]!.action).toEqual({ kind: "terminal" });
    expect(search(":e notes/todo.md")[0]).toMatchObject({ action: { kind: "create", path: `${HOME}/notes/todo.md`, folder: false } });
    expect(search(":mkdir ~/projects/x")[0]).toMatchObject({ action: { kind: "create", path: `${HOME}/projects/x`, folder: true } });
    expect(search(":e ~/projects/thaali")[0]!.action).toEqual({ kind: "path", path: `${HOME}/projects/thaali`, folder: true });
  });

  it("offers commands by name without a colon, with its letters marked, ahead of the web when the name leads", () => {
    expect(search("term")[0]).toMatchObject({ key: "command:term", action: { kind: "terminal" } });
    expect(keys(search("new terminal"))).toEqual(["command:term", "address"]);
    expect(keys(search("card"))).not.toContain("command:term");
  });
});
