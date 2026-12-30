import { describe, expect, it } from "vitest";
import { fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";
import type { AgentRecord } from "../../../types/hath";
import type { NasFindEntry, NasWebTab, NasWebTree } from "../../../types/nas";
import { askFor, boxPath, drawnFromBox, newTabRows, readQuery, type NewTabSources } from "./rows";

const HOME = "/var/home/ankur";
const blank = fixtureTab("blank", "w", 0, false, "", "", { kind: "new", state: "frozen" });
const page = (id: string, pinned: boolean, title: string, url: string, last = "2026-12-24T08:00:00Z"): NasWebTab => ({ ...fixtureTab(id, "w", 1, pinned, title, url), last_used_at: last });
const file = (id: string, path: string): NasWebTab => ({ ...page(id, false, "", ""), kind: "file", path });
const shell = (id: string, title: string, cwd: string): NasWebTab => ({ ...page(id, false, title, ""), kind: "terminal", terminal: { alive: true, busy: false, cwd } });
const agent = (id: string, name: string, active = true) => ({ id, name, active, description: "Applies for jobs" }) as unknown as AgentRecord;
const folder = (path: string): NasFindEntry => ({ path: `${HOME}/${path}`, is_dir: true });
const doc = (path: string): NasFindEntry => ({ path: `${HOME}/${path}`, is_dir: false });

const list = (query: string, tabs: NasWebTab[] = [], entries: NasFindEntry[] = [], more: Partial<NewTabSources> = {}) => {
  const tree: NasWebTree = { rev: 1, workspaces: [fixtureWorkspace("w", "W", 0), fixtureWorkspace("v", "V", 1)], folders: [], tabs: [blank, ...tabs] };
  return newTabRows(readQuery(query), { tree, tab: blank, agents: [agent("ag1", "application-manager"), agent("old", "retired", false)], entries, looking: false, engine: "google", ...more });
};
const keys = (rows: Array<{ key: string }>) => rows.map((row) => row.key);
const MAKES = ["make:web", "make:file", "make:folder", "make:terminal"];

describe("the resting page", () => {
  it("lists pinned and recent tabs of every kind and a way to make each kind, without itself, another new tab or a blank page", () => {
    const rows = list("", [page("p", true, "GitHub", "https://github.com/"), page("old", false, "Old", "https://old.example/", "2026-12-01T00:00:00Z"), file("f", `file://${HOME}/a/notes.md`), page("empty", false, "", "about:blank"), { ...blank, id: "other" }]);
    expect(keys(rows)).toEqual(["tab:p", "tab:f", "tab:old", ...MAKES]);
    expect(rows.map((row) => row.group)).toEqual(["Pinned", "Recent", "Recent", "New", "New", "New", "New"]);
  });

  it("is only what it can make in a workspace with nothing else, and leaves out other workspaces' tabs", () => {
    expect(keys(list("", [{ ...page("x", true, "Elsewhere", "https://else.example/"), workspace_id: "v" }]))).toEqual(MAKES);
  });

  it("shows every pinned and recent tab, the makes in sight before the long rest", () => {
    const rows = list("", Array.from({ length: 30 }, (_, index) => page(`r${index}`, index < 15, `T${index}`, `https://t${index}.example/`)));
    expect(rows).toHaveLength(34);
    expect(keys(rows).indexOf("make:terminal")).toBeLessThan(12);
    expect(rows[12]!.group).toBe("More pinned");
  });
});

describe("plain text", () => {
  it("puts the folder that is called that first, with or without a slash", () => {
    const entries = [folder("Documents/Resume"), doc("Documents/Resume/resume.pdf")];
    for (const query of ["resume", "/resume"]) {
      expect(list(query, [page("t", false, "Resume tips", "https://tips.example/")], entries)[0]).toMatchObject({ key: `path:${HOME}/Documents/Resume`, label: "Resume/", detail: "~/Documents", action: { kind: "path", folder: true } });
      expect(askFor(readQuery(query))).toEqual({ query });
    }
  });

  it("puts a kind whose match is better first, and never lets many files push a tab or an agent out of sight", () => {
    const files = Array.from({ length: 40 }, (_, index) => doc(`notes/app-${index}.md`));
    const rows = list("app", [page("t", false, "App", "https://app.example/")], files);
    expect(rows[0]!.key).toBe("tab:t");
    expect(keys(rows).indexOf("agent:ag1")).toBeLessThan(12);
    expect(rows.filter((row) => row.action.kind === "path")).toHaveLength(40);
    expect(rows[rows.length - 1]!.group).toBe("More files");
  });

  it("lists an open file once, as its tab, and keeps a file whose tab does not match", () => {
    const entries = [doc("projects/Card.tsx")];
    expect(keys(list("card", [file("f", `file://${HOME}/projects/Card.tsx`)], entries))).toEqual(["tab:f", "address"]);
  });

  it("searches the web last, first only when nothing here matches, and says nothing of making while files match", () => {
    expect(keys(list("linear", [page("l", true, "Linear", "https://linear.app/")]))).toEqual(["tab:l", "address"]);
    expect(list("zzqx")).toMatchObject([{ key: "address", enter: "Search Google for “zzqx”" }]);
  });

  it("goes to an address first, unless something is called exactly that", () => {
    expect(list("example.com", [], [doc("example.com-notes.html")])[0]).toMatchObject({ key: "address", enter: "Go to example.com" });
    expect(list("notes.md", [], [doc("a/notes.md")])[0]!.key).toBe(`path:${HOME}/a/notes.md`);
    expect(askFor(readQuery("https://example.com/a"))).toBeNull();
  });

  it("offers to make a kind named by its words, after what matches", () => {
    expect(keys(list("term", [], [doc("terms.md")]))).toEqual([`path:${HOME}/terms.md`, "make:terminal", "address"]);
    expect(keys(list("new f"))).toEqual(["make:file", "make:folder", "address"]);
  });
});

describe("a path", () => {
  it("is a place in the box, never a web address, with creating offered after what matches", () => {
    expect(boxPath("~/projects/th")).toBe(`${HOME}/projects/th`);
    expect(boxPath(`${HOME}/Inbox`)).toBe(`${HOME}/Inbox`);
    expect(boxPath("/projects")).toBe(`${HOME}/projects`);
    expect(boxPath("example.com")).toBeNull();
    expect(keys(list("~/projects/th", [], [folder("projects/thaali")]))).toEqual([`path:${HOME}/projects/thaali`, "create:folder", "create:file"]);
  });

  it("offers what the name says, nothing for what is there, and nothing until the box has answered", () => {
    expect(list("~/a/new-note.md")).toMatchObject([{ action: { kind: "create", path: `${HOME}/a/new-note.md`, folder: false }, enter: "Create ~/a/new-note.md and open it" }]);
    expect(list("~/a/fresh/")).toMatchObject([{ action: { kind: "create", path: `${HOME}/a/fresh`, folder: true } }]);
    expect(keys(list("~/projects/thaali", [], [folder("projects/thaali")]))).toEqual([`path:${HOME}/projects/thaali`]);
    expect(list("~/a/new-note.md", [], [], { looking: true })).toEqual([]);
  });
});

describe("the colon grammar", () => {
  const tabs = [page("w1", false, "Card games", "https://cards.example/"), file("f1", `file://${HOME}/a/card.md`), file("d1", `file://${HOME}/cards/`), shell("s1", "card build", `${HOME}/projects`)];

  it("lists every kind, and nothing for a name that is none", () => {
    expect(list(":").map((row) => [row.label, row.action])).toEqual([":web", ":file", ":folder", ":term"].map((verb) => [verb, { kind: "complete", text: `${verb} ` }]));
    expect(list(":zz")).toEqual([]);
  });

  it("shows a kind's own recent things and a way to make one, a terminal at once", () => {
    expect(keys(list(":web", tabs))).toEqual(["tab:w1", "make:web"]);
    expect(keys(list(":file ", tabs, [doc("new.md"), doc("a/card.md")]))).toEqual(["tab:f1", `path:${HOME}/new.md`, "make:file"]);
    expect(keys(list(":folder", tabs, [folder("x")]))).toEqual(["tab:d1", `path:${HOME}/x`, "make:folder"]);
    expect(list(":term", tabs)[0]).toMatchObject({ key: "make:terminal", action: { kind: "terminal" } });
    expect(keys(list(":term", tabs))).toEqual(["make:terminal", "tab:s1"]);
  });

  it("narrows to that kind alone", () => {
    expect(keys(list(":web card", tabs))).toEqual(["tab:w1", "address"]);
    expect(keys(list(":file card", tabs, [doc("b/Card.tsx")]))).toEqual([`path:${HOME}/b/Card.tsx`, "tab:f1", "create:file"]);
    expect(keys(list(":folder cards", tabs))).toEqual(["tab:d1", "create:folder"]);
    expect(list(":term proj", tabs, [folder("projects")])[0]).toMatchObject({ action: { kind: "terminal", cwd: `${HOME}/projects` }, enter: "Open a terminal in ~/projects" });
  });

  it("asks the box only for what the kind lists", () => {
    const asked = (query: string) => askFor(readQuery(query));
    expect(asked(":file ~/a")).toEqual({ query: "~/a", kind: "file" });
    expect(asked(":folder res")).toEqual({ query: "res", kind: "folder" });
    expect(asked(":term res")).toEqual({ query: "res", kind: "folder" });
    expect([":web x", ":term", ":", "@x", "?x", ""].map(asked)).toEqual([null, null, null, null, null, null]);
  });

  it("takes any start of a name, the old names, and shows the other kinds a start could mean", () => {
    const named = (query: string) => {
      const reading = readQuery(query);
      return reading.mode === "kind" ? reading.info.kind : reading.mode;
    };
    expect([":w x", ":f x", ":fo x", ":t x", ":e x", ":mkdir x", ":md x", ":shell"].map(named)).toEqual(["web", "file", "folder", "terminal", "file", "folder", "folder", "terminal"]);
    expect(keys(list(":f"))).toEqual(["make:file", "kind:folder"]);
  });

  it("makes a file or folder at the path, words alone naming one in the home", () => {
    expect(list(":e notes/todo.md")).toMatchObject([{ action: { kind: "create", path: `${HOME}/notes/todo.md`, folder: false } }]);
    expect(list(":mkdir ~/projects/x")).toMatchObject([{ action: { kind: "create", path: `${HOME}/projects/x`, folder: true } }]);
  });
});

describe("@ and ?", () => {
  it("finds every active agent, and searches the web even for text that reads as an address", () => {
    expect(keys(list("@"))).toEqual(["agent:ag1"]);
    expect(keys(list("@man"))).toEqual(["agent:ag1"]);
    expect(list("?example.com")).toMatchObject([{ action: { kind: "address", url: "https://www.google.com/search?q=example.com" } }]);
    expect(list("?")).toEqual([]);
  });
});

describe("where a row comes from", () => {
  it("is the box for a file, a folder, a shell in a found folder and something to make, and this device for everything else", () => {
    const from = (query: string, tabs: NasWebTab[] = [], entries: NasFindEntry[] = []) => list(query, tabs, entries).map((row) => [row.key.split(":")[0], drawnFromBox(row)]);
    expect(from("resume", [page("t", false, "Resume tips", "https://tips.example/")], [folder("Documents/Resume")])).toEqual([["path", true], ["tab", false], ["address", false]]);
    expect(from(":term res", [], [folder("Documents/Resume")])).toEqual([["shell", true]]);
    expect(from("~/fresh.md")).toEqual([["create", true]]);
    expect(from("example.com")[0]).toEqual(["address", false]);
    expect(from("@app")).toEqual([["agent", false]]);
    expect(from("").every(([, box]) => box === false)).toBe(true);
    expect(from(":").every(([, box]) => box === false)).toBe(true);
  });
});
