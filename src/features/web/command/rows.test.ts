import { describe, expect, it, vi } from "vitest";
import { BOX_HOME } from "../../../shared/lib/content/fileLink";
import type { NasWebTab } from "../../../types/nas";

vi.mock("../../../shared/api", () => ({ nas: { web: { faviconUrl: () => "" } } }));

const { askFor, barRows, mergeRows, noneWords } = await import("./rows");
type BarSources = import("./rows").BarSources;
type BarRow = import("./rows").BarRow;

const at = (path: string) => `${BOX_HOME}/${path}`;
const tab = (id: string, more: Partial<NasWebTab>): NasWebTab => ({ id, workspace_id: "w", kind: "web", pinned: false, where: "box", order: 0, url: "", title: "", state: "live", loading: false, snapshot_version: 0, can_back: false, can_forward: false, created_by: "user", created_at: "", last_used_at: "", ...more }) as NasWebTab;
const FOLDERS = ["Projects/resume-site", "Projects/lumen", "Documents/Resumes", "Projects/tidepool", "Documents/Resume drafts 2026", "School/Semester 5/BIO 210", "Projects", "Documents"].map(at);
const FILES = ["Documents/Resumes/resume-2026.pdf", "Projects/lumen/src/App.tsx"].map(at);
const sources = (more: Partial<BarSources> = {}): BarSources => ({
  here: { id: "blank", kind: "blank", busy: false, mine: true },
  tabs: [tab("t1", { url: "https://docs.fernway.example/guide", title: "Fernway docs" }), tab("t5", { kind: "terminal", terminal: { alive: true, busy: false, cwd: at("Projects/tidepool") } })],
  agents: [],
  engine: "google",
  folders: FOLDERS,
  files: FILES,
  box: [],
  boxSettled: true,
  suggestions: [],
  ...more,
});
const labels = (rows: BarRow[]) => rows.map((row) => row.label);

describe("a shell bar", () => {
  it("lists only folders, fuzzy-ranked, the first of them what Enter opens a terminal in", () => {
    const rows = barRows("shell", "resume", sources());
    expect(labels(rows)).toEqual(["resume-site", "Resumes", "Resume drafts 2026"]);
    expect(rows.every((row) => row.action.kind === "shell")).toBe(true);
    expect(rows[0]!.action).toEqual({ kind: "shell", cwd: at("Projects/resume-site") });
    expect(rows[0]!.enter).toBe("Open a terminal in ~/Projects/resume-site");
    expect(rows[0]!.complete).toBe("~/Projects/resume-site/");
  });

  it("answers from this device alone, before dadi has said anything", () => {
    expect(labels(barRows("shell", "tide", sources({ boxSettled: false })))).toEqual(["tidepool"]);
  });

  it("folds in what only dadi found, under what was already listed", () => {
    const rows = barRows("shell", "resume", sources({ box: [{ path: at("Projects/old-resume-builder"), is_dir: true }, { path: at("Projects/resume-site"), is_dir: true }, { path: at("Documents/Resumes/resume-2026.pdf"), is_dir: false }] }));
    expect(labels(rows)).toEqual(["resume-site", "Resumes", "Resume drafts 2026", "old-resume-builder"]);
  });

  it("starts in the home, then where other shells are, while nothing is typed", () => {
    const rows = barRows("shell", "", sources());
    expect(rows[0]).toMatchObject({ label: "Home", group: "Start in", action: { kind: "shell", cwd: BOX_HOME } });
    expect(rows[1]).toMatchObject({ label: "tidepool", group: "Recent" });
  });

  it("lists what a typed path holds, spaces and all", () => {
    expect(labels(barRows("shell", "~/School/Semester 5/BIO", sources()))).toEqual(["BIO 210"]);
    expect(labels(barRows("shell", "~/Projects/", sources()))).toEqual(["Projects", "lumen", "resume-site", "tidepool"]);
  });

  it("says what Enter does to the shell the bar is on", () => {
    const idle = barRows("shell", "lumen", sources({ here: { id: "t5", kind: "shell", busy: false, mine: true } }));
    expect(idle[0]!.enter).toBe("cd to ~/Projects/lumen in this shell");
    const busy = barRows("shell", "lumen", sources({ here: { id: "t5", kind: "shell", busy: true, mine: true }, running: "npm run dev" }));
    expect(busy[0]!.enter).toBe("New terminal in ~/Projects/lumen; npm run dev keeps running here");
    const page = barRows("shell", "lumen", sources({ here: { id: "t1", kind: "web", busy: false, mine: true } }));
    expect(page[0]!.enter).toBe("Open a terminal in ~/Projects/lumen");
    const theirs = barRows("shell", "lumen", sources({ here: { id: "t1", kind: "web", busy: false, mine: false } }));
    expect(theirs[0]!.enter).toBe("New terminal in ~/Projects/lumen, beside this tab");
  });
});

describe("a web bar", () => {
  it("searches for words and goes to an address", () => {
    const search = barRows("web", "can pigs fly", sources({ suggestions: ["can pigs fly idiom meaning", "can pigs swim"] }));
    expect(search[0]).toMatchObject({ label: "can pigs fly", enter: "Search Google for “can pigs fly”" });
    expect(search[0]!.action).toEqual({ kind: "web", url: expect.stringContaining("can%20pigs%20fly") });
    expect(labels(search).slice(1)).toEqual(["can pigs fly idiom meaning", "can pigs swim"]);
    expect(barRows("web", "fernway.example", sources())[0]).toMatchObject({ enter: "Go to fernway.example", action: { kind: "web", url: "https://fernway.example" } });
  });

  it("says it opens beside only on a tab that is not his to turn", () => {
    expect(barRows("web", "fernway.example", sources({ here: { id: "t5", kind: "shell", busy: true, mine: true } }))[0]!.enter).toBe("Go to fernway.example");
    expect(barRows("web", "fernway.example", sources({ here: { id: "t5", kind: "shell", busy: false, mine: false } }))[0]!.enter).toBe("Go to fernway.example, beside this tab");
  });
});

describe("a bar set to nothing", () => {
  it("lists nothing until something is typed, or asked for", () => {
    expect(barRows(null, "", sources())).toEqual([]);
    expect(barRows(null, "", sources({ peek: true })).length).toBeGreaterThan(0);
  });

  it("mixes tabs, folders and files, with the web search last", () => {
    const rows = barRows(null, "res", sources());
    expect([...new Set(rows.map((row) => row.group))]).toEqual(["Folders", "Files", "Web"]);
    expect(rows[0]!.action).toEqual({ kind: "file", path: at("Projects/resume-site"), folder: true });
    expect(rows[rows.length - 1]!.enter).toBe("Search Google for “res”");
  });

  it("puts an address first", () => {
    expect(barRows(null, "docs.fernway.example", sources())[0]!.enter).toBe("Go to docs.fernway.example");
  });

  it("lists the kinds for a colon, and sets one when chosen", () => {
    expect(labels(barRows(null, ":", sources()))).toEqual([":web", ":file", ":shell"]);
    expect(barRows(null, ":sh", sources())[0]).toMatchObject({ label: ":shell", complete: ":shell ", action: { kind: "mode", mode: "shell" } });
    expect(barRows(null, ":term", sources())[0]!.action).toEqual({ kind: "mode", mode: "shell" });
  });

  it("only opens an agent's thread, whatever follows the name", () => {
    const agents = [{ id: "study-specialist", name: "study-specialist", active: true }] as unknown as BarSources["agents"];
    const named = barRows(null, "@study can you look at this", sources({ agents }));
    expect(named).toHaveLength(1);
    expect(named[0]).toMatchObject({ action: { kind: "agent", id: "study-specialist" }, enter: "Open study-specialist’s thread" });
  });

  it("offers to make what a path names only once dadi has said nothing is there", () => {
    expect(barRows(null, "~/Projects/new-note.md", sources({ boxSettled: false }))).toEqual([]);
    const rows = barRows(null, "~/Projects/new-note.md", sources());
    expect(rows[0]).toMatchObject({ group: "Create", action: { kind: "create", path: at("Projects/new-note.md"), folder: false } });
    expect(barRows(null, "~/Projects/lumen", sources()).some((row) => row.action.kind === "create")).toBe(false);
  });
});

describe("what dadi is asked", () => {
  it("is asked for folders by a shell bar, for nothing by a web bar or a command", () => {
    expect(askFor("shell", "resume")).toEqual({ query: "resume", kind: "folder" });
    expect(askFor("file", "'~/School/Semester 5'")).toEqual({ query: "~/School/Semester 5" });
    expect(askFor("web", "resume")).toBeNull();
    expect(askFor(null, ":sh")).toBeNull();
    expect(askFor(null, "@study")).toBeNull();
    expect(askFor(null, "https://fernway.example/x")).toBeNull();
    expect(askFor(null, "")).toBeNull();
    expect(askFor("shell", "")).toBeNull();
    // An empty file bar asks for the newest files.
    expect(askFor("file", "")).toEqual({ query: "", kind: "file" });
  });
});

describe("the list when dadi's answer lands", () => {
  const row = (key: string): BarRow => ({ key, group: "Folders", mark: { kind: "command", icon: "folder" }, label: key, at: [], detail: "", enter: "", action: { kind: "shell", cwd: key } });

  it("keeps every row down to the cursor where it is, and settles the rest in under it", () => {
    const merged = mergeRows([row("a"), row("b"), row("c")], 1, [row("x"), row("b"), row("a"), row("c")]);
    expect(merged.rows.map((one) => one.key)).toEqual(["a", "b", "x", "c"]);
    expect([...merged.fresh]).toEqual(["x"]);
  });

  it("takes the new list whole when nothing was shown", () => {
    expect(mergeRows([], 0, [row("x")]).rows.map((one) => one.key)).toEqual(["x"]);
  });
});

describe("nothing matching", () => {
  it("says what kind of thing was not found, and whether dadi may still have it", () => {
    expect(noneWords("shell", "zzqx", "asking")).toBe("No folder matches “zzqx” on this Mac yet.");
    expect(noneWords("shell", "zzqx", "answered")).toBe("No folder matches “zzqx”.");
    expect(noneWords("file", "zzqx", "unreachable")).toBe("No file or folder matches “zzqx” on this Mac. dadi has more, when it is back.");
    expect(noneWords(null, "@zz", "unused")).toBe("No agent matches “zz”.");
  });
});

describe("a row dragged onto a composer", () => {
  it("is a link to its file, folder or tab; a command, a search and an agent are not dragged", () => {
    const rows = barRows(null, "resume", sources({ tabs: [tab("t9", { url: "https://resume.fernway.example/", title: "Resume tips" })] }));
    const links = Object.fromEntries(rows.map((row) => [row.label, row.carry?.link?.markdown]));
    expect(links["resume-site/"]).toBe(`[resume-site](file://${at("Projects/resume-site")}/)`);
    expect(links["resume-2026.pdf"]).toBe(`[resume-2026.pdf](file://${at("Documents/Resumes/resume-2026.pdf")})`);
    expect(links["Resume tips"]).toContain("[Resume tips](");
    expect(rows.find((row) => row.group === "Web")?.carry).toBeUndefined();
    expect(barRows(null, ":sh", sources())[0]!.carry).toBeUndefined();
  });
});
