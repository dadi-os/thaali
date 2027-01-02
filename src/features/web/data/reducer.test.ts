import { describe, expect, it } from "vitest";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { fixtureAgentWorkspace, fixtureTab } from "../../../dev/fixtures/web";
import { applyCommit, applyWebEvent } from "./reducer";

const tab = (id: string): NasWebTab => fixtureTab(id, "w", 0, true, "A", "https://a.example");
const tree: NasWebTree = { rev: 5, workspaces: [], folders: [], tabs: [tab("t1"), tab("t2")] };

describe("applyWebEvent", () => {
  it("patches one tab in place on tab_state without moving the rev", () => {
    const result = applyWebEvent(tree, { type: "tab_state", tab: "t1", rev: 5, title: "B", loading: true, state: "frozen" });
    expect(result.refetch).toBe(false);
    expect(result.tree.rev).toBe(5);
    expect(result.tree.tabs[0]).toMatchObject({ id: "t1", title: "B", loading: true, state: "frozen", url: "https://a.example" });
    expect(result.tree.tabs[1]).toBe(tree.tabs[1]);
    expect(result.tree.tabs[0]).not.toHaveProperty("type");
  });

  it("leaves what is structural, such as an agent workspace turning live, to the commit that carries it", () => {
    const live: NasWebTree = { ...tree, workspaces: [fixtureAgentWorkspace("x", "finance-specialist", 0, false)] };
    expect(applyWebEvent(live, { type: "tab_state", tab: "t1", rev: 5, url: "https://b.example" }).tree.workspaces).toBe(live.workspaces);
  });

  it("drops a patch from before the held tree", () => {
    const result = applyWebEvent(tree, { type: "tab_state", tab: "t1", rev: 4, title: "old" });
    expect(result).toEqual({ tree, refetch: false });
  });

  it("refetches when the patch is from a rev the tree has not reached or the tab is unknown", () => {
    expect(applyWebEvent(tree, { type: "tab_state", tab: "t1", rev: 6, title: "x" }).refetch).toBe(true);
    expect(applyWebEvent(tree, { type: "tab_state", tab: "nope", rev: 5, title: "x" }).refetch).toBe(true);
  });

  it("sets driving from a tab_state that carries it and clears it when a later one does not", () => {
    const driving = { task: "task/browser/9d41c7a2", since: "2026-12-16T13:58:30Z", instruction: "Fill in step 2" };
    const on = applyWebEvent(tree, { type: "tab_state", tab: "t1", rev: 5, driving });
    expect(on.tree.tabs[0]!.driving).toEqual(driving);
    const off = applyWebEvent(on.tree, { type: "tab_state", tab: "t1", rev: 5, title: "Done" });
    expect(off.tree.tabs[0]).not.toHaveProperty("driving");
    expect(off.tree.tabs[0]!.title).toBe("Done");
  });

  it("drops a file tab's view state when a tab_state carries none: it went home to its text", () => {
    const on = applyWebEvent(tree, { type: "tab_state", tab: "t1", rev: 5, view_state: { mode: "view", scroll: { x: 0, y: 40 } } });
    expect(on.tree.tabs[0]!.view_state).toEqual({ mode: "view", scroll: { x: 0, y: 40 } });
    const home = applyWebEvent(on.tree, { type: "tab_state", tab: "t1", rev: 5, by: "khisso-1" });
    expect(home.tree.tabs[0]).not.toHaveProperty("view_state");
  });

  it("leaves the tree as it is for events that say what a tab already is, however many arrive", () => {
    const held = { ...tree, tabs: [{ ...tab("t1"), title: "Same", loading: false }, tab("t2")] } as NasWebTree;
    let current = held;
    for (let n = 0; n < 100; n += 1) {
      const result = applyWebEvent(current, { type: "tab_state", tab: "t1", rev: 5, title: "Same", loading: false } as never);
      expect(result.refetch).toBe(false);
      current = result.tree;
    }
    expect(current).toBe(held);
    expect(applyWebEvent(held, { type: "tab_state", tab: "t1", rev: 5, title: "New" } as never).tree).not.toBe(held);
  });
});

describe("commits", () => {
  const base = { rev: 10, workspaces: [], folders: [], tabs: [{ id: "a", workspace_id: "w", kind: "web", order: 0, pinned: false, where: "box", state: "frozen", url: "", title: "", created_by: "user" }] } as unknown as NasWebTree;
  const upsert = (id: string) => ({ type: "tab_upsert" as const, tab: { id, workspace_id: "w", kind: "web", order: 1, pinned: false, where: "box", state: "frozen", url: "", title: "", created_by: "user" } });

  it("applies the changes of the next commit in order and takes its revision", () => {
    const next = applyCommit(base, 11, [upsert("b"), { type: "tab_remove", id: "a" }, { type: "folder_upsert", folder: { id: "f", workspace_id: "w", name: "F", order: 0 } }, { type: "workspace_upsert", workspace: { id: "w", name: "W", order: 0 } }])!;
    expect(next.rev).toBe(11);
    expect(next.tabs.map((tab) => tab.id)).toEqual(["b"]);
    expect(next.folders.map((folder) => folder.id)).toEqual(["f"]);
    expect(next.workspaces.map((workspace) => workspace.id)).toEqual(["w"]);
    expect(applyCommit(next, 12, [{ type: "folder_remove", id: "f" }, { type: "workspace_remove", id: "w" }])).toMatchObject({ rev: 12, folders: [], workspaces: [] });
  });

  it("drops a commit the tree already holds, and cannot follow one that skips a revision or cannot be read", () => {
    expect(applyCommit(base, 10, [upsert("b")])).toBe(base);
    expect(applyCommit(base, 12, [upsert("b")])).toBeNull();
    expect(applyCommit(base, 11, [{ type: "tab_upsert", tab: { id: "b" } }])).toBeNull();
    expect(applyCommit(base, 11, [{ type: "something_new" } as never])).toBeNull();
  });
});
