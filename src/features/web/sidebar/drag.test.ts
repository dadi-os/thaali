import { describe, expect, it } from "vitest";
import type { NasWebTree } from "../../../types/nas";
import { fixtureAgentWorkspace, fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";

const t = (id: string, workspace: string, pinned: boolean, order: number) => fixtureTab(id, workspace, order, pinned, "t", "https://site.example/x");
import { isDroppable, parseDrop, planDrop, type DropTarget, type Held, type Shown } from "./drag";

const tree: NasWebTree = {
  rev: 1,
  folders: [{ id: "f1", workspace_id: "a", name: "Course", order: 1 }, { id: "f2", workspace_id: "a", name: "Notes", order: 2 }, { id: "fb", workspace_id: "b", name: "Other", order: 0 }],
  workspaces: [fixtureWorkspace("a", "A", 0), fixtureWorkspace("b", "B", 1), fixtureWorkspace("c", "C", 2), fixtureAgentWorkspace("x", "finance-specialist", 0, true)],
  tabs: [t("g1", "x", false, 0), t("p1", "a", true, 0), t("t1", "a", false, 0), t("t2", "a", false, 1), { ...t("c1", "a", true, 0), folder_id: "f1" }, { ...t("c2", "a", true, 1), folder_id: "f1" }, { ...t("s1", "a", true, 2), kind: "session" as const, folder_id: "f1" }, { ...t("k1", "a", true, 5), kind: "terminal" as const, folder_id: "f2" }],
};

const shown = (workspace: string | null = "a", open: string[] = []): Shown => ({ workspace, isOpen: (folder) => open.includes(folder) });
const held = (key: string): Held => {
  const [kind, id] = key.split(":") as [string, string];
  return kind === "file" ? { kind: "file", path: id, folder: false } : { kind: kind as "tab" | "folder" | "workspace", id };
};
/** The plan and its mark for `key` over `target`: on a folder row `fy` is how far down the row the pointer is. */
const drop = (key: string, target: DropTarget, edge: "before" | "after" = "after", fy = target.kind === "tab" ? (edge === "before" ? 0.2 : 0.8) : 0.6, where: Shown = shown(), fx = 0.7) => planDrop(tree, held(key), target, { edge, fy, fx }, where);
const plan = (...args: Parameters<typeof drop>) => drop(...args)?.plan ?? null;

describe("planDrop", () => {
  it("reorders a tab by edge and pins or unpins it across the divider", () => {
    expect(plan("tab:t2", { kind: "tab", id: "t1" }, "before")).toMatchObject({ kind: "tab-place", tier: "temporary", index: 0 });
    expect(plan("tab:t2", { kind: "tab", id: "p1" }, "after")).toMatchObject({ kind: "tab-place", tier: "pinned", index: 1 });
    expect(plan("tab:p1", { kind: "zone", id: "temporary" })).toMatchObject({ kind: "tab-place", tier: "temporary", index: 2 });
    expect(plan("tab:p1", { kind: "zone", id: "first" })).toMatchObject({ kind: "tab-place", tier: "temporary", index: 0 });
    expect(drop("tab:t1", { kind: "tab", id: "t1" })).toBeNull();
    expect(drop("tab:t2", { kind: "tab", id: "t1" }, "after")).toBeNull();
    expect(drop("tab:t2", { kind: "tab", id: "t1" }, "before")?.mark).toEqual({ type: "insert", edge: "before" });
    expect(drop("tab:p1", { kind: "zone", id: "temporary" })?.mark).toEqual({ type: "insert", edge: "after", inside: true, on: "zone:temporary" });
  });

  it("moves a page onto another workspace, which opens under it, and says nothing over the one already listed", () => {
    const move = drop("tab:t1", { kind: "workspace", id: "b" });
    expect(move).toMatchObject({ plan: { kind: "tab-move", workspace: "b", place: null }, mark: { type: "into", spring: "workspace" } });
    expect(drop("tab:t1", { kind: "workspace", id: "a" })).toBeNull();
    expect(parseDrop("group:g1")).toBeNull();
  });

  it("places a page among another workspace's tabs once it has been carried there, and lets it go home again", () => {
    const there = shown("b");
    expect(plan("tab:t1", { kind: "zone", id: "pinned" }, "after", 0.6, there)).toEqual({ kind: "tab-move", tab: "t1", workspace: "b", place: { tier: "pinned", folder: null, index: 1 } });
    expect(drop("tab:t1", { kind: "folder", id: "fb" }, "after", 0.6, there)).toMatchObject({ plan: { kind: "tab-move", place: { folder: "fb", index: 0 } }, mark: { type: "into", spring: "folder" } });
    expect(drop("tab:t1", { kind: "workspace", id: "a" }, "after", 0.6, there)).toMatchObject({ plan: { kind: "blocked" }, mark: { type: "into", spring: "workspace" } });
    expect(plan("tab:k1", { kind: "zone", id: "pinned" }, "after", 0.6, there)).toMatchObject({ kind: "blocked" });
  });

  it("places workspaces among the user's others, and refuses everything that touches an agent's workspace", () => {
    expect(plan("workspace:a", { kind: "workspace", id: "c" }, "before")).toMatchObject({ kind: "workspace-place", index: 1 });
    expect(plan("workspace:c", { kind: "workspace", id: "a" }, "before")).toMatchObject({ kind: "workspace-place", index: 0 });
    expect(drop("workspace:x", { kind: "workspace", id: "a" }, "before")).toBeNull();
    expect(drop("workspace:a", { kind: "workspace", id: "x" })).toBeNull();
    const intoAgent = drop("tab:t1", { kind: "workspace", id: "x" });
    expect(intoAgent).toMatchObject({ plan: { kind: "blocked" }, mark: { type: "refuse" } });
    expect(isDroppable(intoAgent!.plan)).toBe(false);
    expect(plan("tab:g1", { kind: "zone", id: "pinned" })).toMatchObject({ kind: "blocked" });
  });

  it("parses drop keys", () => {
    expect(parseDrop("zone:pinned")).toEqual({ kind: "zone", id: "pinned" });
    expect(parseDrop("within:f1")).toEqual({ kind: "within", id: "f1" });
    expect(parseDrop("day:2026-01-01")).toBeNull();
  });

  it("puts a tab into the folder and tier of the tab it lands on, or at the end of the folder it lands on", () => {
    expect(plan("tab:t1", { kind: "tab", id: "c2" }, "before")).toMatchObject({ kind: "tab-place", folder: "f1", tier: "pinned", index: 1 });
    expect(plan("tab:t1", { kind: "folder", id: "f1" })).toMatchObject({ kind: "tab-place", folder: "f1", tier: "pinned", index: 3 });
    expect(plan("tab:p1", { kind: "folder", id: "f2" })).toMatchObject({ folder: "f2", tier: "pinned", index: 1 });
    expect(plan("tab:c1", { kind: "zone", id: "pinned" })).toMatchObject({ kind: "tab-place", folder: null, tier: "pinned" });
    expect(drop("tab:c1", { kind: "zone", id: "temporary" })).toMatchObject({ plan: { kind: "tab-place", folder: null, tier: "pinned" }, mark: { on: "zone:pinned" } });
    expect(plan("tab:c1", { kind: "tab", id: "t1" })).toMatchObject({ kind: "tab-place", folder: null, tier: "pinned", index: 3 });
    expect(plan("tab:c2", { kind: "tab", id: "c1" }, "before")).toMatchObject({ folder: "f1", index: 0 });
    expect(plan("tab:t1", { kind: "within", id: "f2" })).toMatchObject({ kind: "tab-place", folder: "f2", index: 0 });
  });

  it("takes a tab before a folder along the folder's top edge, and in below it: a closed folder opens first", () => {
    expect(drop("tab:t1", { kind: "folder", id: "f1" }, "before", 0.1)).toMatchObject({ plan: { kind: "tab-place", folder: null, tier: "pinned", index: 1 }, mark: { type: "insert", edge: "before" } });
    expect(drop("tab:t1", { kind: "folder", id: "f1" }, "before", 0.4)?.mark).toEqual({ type: "into", spring: "folder" });
    expect(drop("tab:t1", { kind: "folder", id: "f1" }, "after", 0.9, shown("a", ["f1"]))?.mark).toEqual({ type: "into", spring: null });
  });

  it("keeps a tab to the folders of the workspace listed and a helper session out of the root", () => {
    expect(drop("tab:t1", { kind: "folder", id: "fb" })).toBeNull();
    expect(plan("tab:s1", { kind: "zone", id: "pinned" })).toMatchObject({ kind: "blocked" });
    expect(plan("tab:s1", { kind: "tab", id: "c1" }, "before")).toMatchObject({ kind: "tab-place", folder: "f1" });
    expect(plan("tab:k1", { kind: "workspace", id: "b" })).toMatchObject({ kind: "blocked" });
  });

  it("reorders folders among their workspace's, and takes a folder nowhere else", () => {
    expect(plan("folder:f2", { kind: "folder", id: "f1" }, "before")).toMatchObject({ kind: "folder-place", folder: "f2", index: 1 });
    expect(plan("folder:f1", { kind: "folder", id: "f2" })).toMatchObject({ kind: "folder-place", index: 2 });
    expect(drop("folder:f1", { kind: "folder", id: "fb" })).toBeNull();
    expect(drop("folder:f1", { kind: "workspace", id: "b" })).toBeNull();
    expect(plan("folder:f1", { kind: "zone", id: "pinned" })).toMatchObject({ kind: "folder-place", folder: "f1" });
    expect(plan("folder:f1", { kind: "zone", id: "temporary" })).toMatchObject({ kind: "blocked" });
    expect(plan("folder:f1", { kind: "tab", id: "t1" }, "before")).toMatchObject({ kind: "blocked" });
    // A folder's gap shows before the entry that will follow it, or at the tier's end: its own open tabs never part.
    expect(drop("folder:f2", { kind: "folder", id: "f1" }, "before")?.mark).toEqual({ type: "insert", edge: "before", on: "folder:f1" });
    expect(drop("folder:f1", { kind: "folder", id: "f2" })?.mark).toEqual({ type: "insert", edge: "after", inside: true, on: "zone:pinned" });
  });

  it("opens a file of the box as a tab where it is dropped, or last in the workspace it is dropped on", () => {
    expect(plan("file:/home/notes.md", { kind: "tab", id: "p1" }, "before")).toEqual({ kind: "file-open", path: "/home/notes.md", folder: false, workspace: "a", place: { tier: "pinned", folder: null, index: 0 } });
    expect(plan("file:/home/notes.md", { kind: "zone", id: "temporary" })).toMatchObject({ kind: "file-open", place: { tier: "temporary", index: 2 } });
    expect(drop("file:/home/notes.md", { kind: "workspace", id: "b" })).toMatchObject({ plan: { kind: "file-open", workspace: "b", place: null }, mark: { type: "into", spring: "workspace" } });
    expect(drop("file:/home/notes.md", { kind: "workspace", id: "a" })).toBeNull();
    expect(plan("file:/home/notes.md", { kind: "workspace", id: "x" })).toMatchObject({ kind: "blocked" });
  });
});

describe("planDrop beside", () => {
  it("puts a tab beside the one whose row's middle it is over, on the side the pointer is", () => {
    expect(drop("tab:t1", { kind: "tab", id: "t2" }, "after", 0.5)).toEqual({ plan: { kind: "tab-beside", tab: "t1", host: "t2", side: "right" }, mark: { type: "into", spring: "tab" } });
    expect(drop("tab:t1", { kind: "tab", id: "p1" }, "before", 0.4, shown(), 0.2)?.plan).toEqual({ kind: "tab-beside", tab: "t1", host: "p1", side: "left" });
  });

  it("keeps the top and the bottom of a row for placing before and after it", () => {
    expect(plan("tab:t2", { kind: "tab", id: "t1" }, "before", 0.27)).toMatchObject({ kind: "tab-place" });
    expect(plan("tab:p1", { kind: "tab", id: "t2" }, "after", 0.73)).toMatchObject({ kind: "tab-place" });
  });

  it("places what cannot be a pane as before: a helper session, an agent's tab", () => {
    expect(plan("tab:s1", { kind: "tab", id: "c1" }, "after", 0.5)).toMatchObject({ kind: "tab-place" });
    expect(plan("tab:g1", { kind: "tab", id: "t1" }, "after", 0.5)).toEqual({ kind: "blocked" });
  });
});

