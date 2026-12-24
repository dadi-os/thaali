import { describe, expect, it } from "vitest";
import type { NasWebTab, NasWebTree } from "../../types/nas";
import { fixtureAgentWorkspace, fixtureTab, fixtureWorkspace } from "../../dev/fixtures/web";
import { afterOf, foldersOf, insertIndex, isSystemOwned, leftWords, liveAgentWorkspaces, placed, tabsOf, visualTabs, withFolderIn, sectionOf, withTabIn, withWorkspaceAt, workspacesOf } from "./tree";

const tab = (id: string, workspace: string, pinned: boolean, order: number, expires?: string): NasWebTab => ({ ...fixtureTab(id, workspace, order, pinned, id, "https://a.example"), ...(expires === undefined ? {} : { expires_at: expires }) });
const tree: NasWebTree = {
  rev: 1,
  folders: [],
  workspaces: [fixtureWorkspace("a", "A", 0), fixtureWorkspace("b", "B", 1), fixtureWorkspace("c", "C", 2), fixtureAgentWorkspace("x", "finance-specialist", 0, true), fixtureAgentWorkspace("y", "career-specialist", 1, false)],
  tabs: [tab("p1", "a", true, 0), tab("p2", "a", true, 1), tab("t1", "a", false, 0), tab("t2", "a", false, 1), tab("t3", "a", false, 2)],
};
const ids = (list: Array<{ id: string }>) => list.map((x) => x.id);

describe("ordering", () => {
  it("places an id before or after a target once it is out of the list", () => {
    expect(insertIndex(["x", "y", "z"], "x", "z", "after")).toBe(2);
    expect(insertIndex(["x", "y", "z"], "z", "x", "before")).toBe(0);
    expect(placed(["x", "y", "z"], "x", 2)).toEqual(["y", "z", "x"]);
  });

  it("keeps the user's workspaces in one flat list apart from the agents', and reorders them", () => {
    expect(ids(workspacesOf(tree))).toEqual(["a", "b", "c"]);
    const moved = withWorkspaceAt(tree, "c", 0);
    expect(ids(workspacesOf(moved))).toEqual(["c", "a", "b"]);
    expect(workspacesOf(moved).map((w) => w.order)).toEqual([0, 1, 2]);
    expect(moved.workspaces.find((w) => w.id === "x")!.order).toBe(0);
  });

  it("shows only the agents' workspaces Nas marks live, and knows which are system-owned", () => {
    expect(ids(liveAgentWorkspaces(tree))).toEqual(["x"]);
    expect(ids(liveAgentWorkspaces({ ...tree, workspaces: tree.workspaces.map((w) => (w.id === "y" ? { ...w, live: true } : w)) }))).toEqual(["x", "y"]);
    expect(isSystemOwned(tree, "x")).toBe(true);
    expect(isSystemOwned(tree, "y")).toBe(true);
    expect(isSystemOwned(tree, "a")).toBe(false);
    expect(isSystemOwned(tree, "missing")).toBe(false);
  });

  it("pins, unpins and reorders tabs within a workspace", () => {
    const pinned = tabsOf(withTabIn(tree, "t2", "pinned", 1, null), "a");
    expect(ids(pinned.pinned)).toEqual(["p1", "t2", "p2"]);
    expect(ids(pinned.temporary)).toEqual(["t1", "t3"]);
    expect(pinned.temporary.map((t) => t.order)).toEqual([0, 1]);
    const unpinned = tabsOf(withTabIn(tree, "p1", "temporary", 0, null), "a");
    expect(ids(unpinned.pinned)).toEqual(["p2"]);
    expect(ids(unpinned.temporary)).toEqual(["p1", "t1", "t2", "t3"]);
    expect(ids(tabsOf(withTabIn(tree, "t1", "temporary", 2, null), "a").temporary)).toEqual(["t2", "t3", "t1"]);
  });

  it("names the tab to sit after for Nas", () => {
    expect(afterOf(["t1", "t2", "t3"], "t3", 0)).toBeNull();
    expect(afterOf(["t1", "t2", "t3"], "t3", 1)).toBe("t1");
  });
});

describe("folders", () => {
  const inFolder = (id: string, folder: string, pinned: boolean, order: number): NasWebTab => ({ ...tab(id, "a", pinned, order), folder_id: folder });
  const folder = (id: string, order: number) => ({ id, workspace_id: "a", name: id, order });
  const held: NasWebTree = { ...tree, folders: [folder("f2", 4), folder("f1", 3)], tabs: [...tree.tabs, inFolder("c1", "f1", false, 0), inFolder("c2", "f1", false, 1), inFolder("d1", "f2", true, 0)] };

  it("lists a workspace's folders in order and keeps a folder's tabs out of the root", () => {
    expect(ids(foldersOf(held, "a"))).toEqual(["f1", "f2"]);
    expect(ids(tabsOf(held, "a").temporary)).toEqual(["t1", "t2", "t3"]);
    expect(ids(tabsOf(held, "a", "f1").temporary)).toEqual(["c1", "c2"]);
    expect(ids(tabsOf(held, "a", "f2").pinned)).toEqual(["d1"]);
  });

  it("reads the sidebar's order: each tier by its one order, a folder's tabs after it", () => {
    expect(ids(visualTabs(held, "a"))).toEqual(["p1", "p2", "t1", "t2", "t3", "c1", "c2", "d1"]);
  });

  it("moves a tab into a folder and numbers both places again", () => {
    const moved = withTabIn(held, "t2", "temporary", 1, "f1");
    expect(ids(tabsOf(moved, "a", "f1").temporary)).toEqual(["c1", "t2", "c2"]);
    expect(tabsOf(moved, "a", "f1").temporary.map((t) => t.order)).toEqual([0, 1, 2]);
    expect(ids(tabsOf(moved, "a").temporary)).toEqual(["t1", "t3"]);
    expect(tabsOf(moved, "a").temporary.map((t) => t.order)).toEqual([0, 1]);
  });

  it("moves a tab out of a folder to the root, pinned or not", () => {
    const out = withTabIn(held, "c1", "pinned", 0, null);
    expect(out.tabs.find((t) => t.id === "c1")).toMatchObject({ pinned: true });
    expect(out.tabs.find((t) => t.id === "c1")?.folder_id).toBeUndefined();
    expect(ids(tabsOf(out, "a").pinned)).toEqual(["c1", "p1", "p2"]);
    expect(ids(tabsOf(out, "a", "f1").temporary)).toEqual(["c2"]);
    expect(tabsOf(out, "a", "f1").temporary.map((t) => t.order)).toEqual([0]);
  });

  it("puts a folder at a position among the root's tabs and folders of a tier, and can pin it", () => {
    const first = withFolderIn(held, "f2", "temporary", 0);
    expect(sectionOf(first, "a", null, "temporary")).toEqual(["f2", "t1", "t2", "t3", "f1"]);
    expect(sectionOf(first, "a", null, "temporary").map((id) => [...first.tabs, ...first.folders].find((e) => e.id === id)!.order)).toEqual([0, 1, 2, 3, 4]);
    const pinned = withFolderIn(held, "f1", "pinned", 1);
    expect(sectionOf(pinned, "a", null, "pinned")).toEqual(["p1", "f1", "p2"]);
    expect(pinned.folders.find((f) => f.id === "f1")?.pinned).toBe(true);
    expect(sectionOf(pinned, "a", null, "temporary")).toEqual(["t1", "t2", "t3", "f2"]);
    expect(withFolderIn(held, "missing", "temporary", 0)).toBe(held);
  });

  it("keeps a tab's own flag inside a folder and renumbers the folder as one list", () => {
    const into = withTabIn(held, "p1", "pinned", 1, "f1");
    expect(into.tabs.find((t) => t.id === "p1")).toMatchObject({ pinned: true, folder_id: "f1" });
    expect(sectionOf(into, "a", "f1", "temporary")).toEqual(["c1", "p1", "c2"]);
  });
});

describe("expiry words", () => {
  it("words the time left", () => {
    expect(leftWords(40 * 60_000)).toBe("40 min");
    expect(leftWords(190 * 60_000)).toBe("3 h 10 min");
    expect(leftWords(72 * 3_600_000)).toBe("3 days");
  });
});

describe("root entries", () => {
  it("lists root tabs and folders of a tier in one order, folders' tabs following them", async () => {
    const { rootEntries, visualTabs } = await import("./tree");
    const t = (id: string, order: number, pinned: boolean, folder_id?: string) => ({ id, workspace_id: "w", order, pinned, ...(folder_id === undefined ? {} : { folder_id }) });
    const tree = {
      rev: 1,
      workspaces: [],
      folders: [{ id: "f1", workspace_id: "w", name: "F", order: 1, pinned: false }, { id: "f2", workspace_id: "w", name: "G", order: 0, pinned: true }],
      tabs: [t("a", 0, false), t("b", 2, false), t("c", 1, true), t("in1", 1, true, "f1"), t("in0", 0, false, "f1")],
    } as never;
    const root = rootEntries(tree, "w");
    expect(root.pinned.map((e) => (e.kind === "tab" ? e.tab.id : e.folder.id))).toEqual(["f2", "c"]);
    expect(root.temporary.map((e) => (e.kind === "tab" ? e.tab.id : e.folder.id))).toEqual(["a", "f1", "b"]);
    expect(visualTabs(tree, "w").map((tab) => tab.id)).toEqual(["c", "a", "in0", "in1", "b"]);
  });
});
