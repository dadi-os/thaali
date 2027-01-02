import { describe, expect, it } from "vitest";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { fixtureAgentWorkspace, fixtureTab } from "../../../dev/fixtures/web";
import { applyPatchEvent, applyWebEvent, isWebEvent } from "./reducer";

const tab = (id: string): NasWebTab => fixtureTab(id, "w", 0, true, "A", "https://a.example");
const tree: NasWebTree = { rev: 5, workspaces: [], folders: [], tabs: [tab("t1"), tab("t2")] };

describe("applyWebEvent", () => {
  it("recognises only browsing events", () => {
    expect(isWebEvent({ type: "web_changed", rev: 1 })).toBe(true);
    expect(isWebEvent({ type: "tab_state" })).toBe(true);
    expect(isWebEvent({ type: "changed" })).toBe(false);
    expect(isWebEvent(null)).toBe(false);
  });

  it("refetches on web_changed only when its rev is ahead", () => {
    expect(applyWebEvent(tree, { type: "web_changed", rev: 6 }).refetch).toBe(true);
    expect(applyWebEvent(tree, { type: "web_changed", rev: 5 }).refetch).toBe(false);
    expect(applyWebEvent(tree, { type: "web_changed", rev: 4 }).refetch).toBe(false);
  });

  it("patches one tab in place on tab_state without moving the rev", () => {
    const result = applyWebEvent(tree, { type: "tab_state", tab: "t1", rev: 5, title: "B", loading: true, state: "frozen" });
    expect(result.refetch).toBe(false);
    expect(result.tree.rev).toBe(5);
    expect(result.tree.tabs[0]).toMatchObject({ id: "t1", title: "B", loading: true, state: "frozen", url: "https://a.example" });
    expect(result.tree.tabs[1]).toBe(tree.tabs[1]);
    expect(result.tree.tabs[0]).not.toHaveProperty("type");
  });

  it("leaves what is structural, such as an agent workspace turning live, to web_changed's refetch", () => {
    const live: NasWebTree = { ...tree, workspaces: [fixtureAgentWorkspace("x", "finance-specialist", 0, false)] };
    expect(applyWebEvent(live, { type: "web_changed", rev: 6 })).toEqual({ tree: live, refetch: true });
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

describe("patch events", () => {
  const base = { rev: 10, workspaces: [], folders: [], tabs: [{ id: "a", workspace_id: "w", kind: "web", order: 0, pinned: false, where: "box", state: "frozen", url: "", title: "", created_by: "user" }] } as unknown as NasWebTree;
  const upsert = (rev: number, part: number, parts: number, id: string) => ({ type: "tab_upsert", rev, part, parts, tab: { id, workspace_id: "w", kind: "web", order: 1, pinned: false, where: "box", state: "frozen", url: "", title: id, created_by: "user" } }) as never;
  const remove = (rev: number, part: number, parts: number, id: string) => ({ type: "tab_remove", rev, part, parts, id }) as never;

  it("applies the parts of the next commit in order and takes its revision after the last", () => {
    const one = applyPatchEvent(base, upsert(11, 1, 2, "b"), null);
    expect(one.refetch).toBe(false);
    expect(one.tree.rev).toBe(10);
    expect(one.progress).toEqual({ rev: 11, next: 2, parts: 2 });
    const two = applyPatchEvent(one.tree, remove(11, 2, 2, "a"), one.progress);
    expect(two.tree.rev).toBe(11);
    expect(two.tree.tabs.map((tab) => tab.id)).toEqual(["b"]);
    expect(two.progress).toBeNull();
  });

  it("reads the tree again when a part or a revision is missing", () => {
    expect(applyPatchEvent(base, upsert(12, 1, 1, "b"), null).refetch).toBe(true);
    expect(applyPatchEvent(base, upsert(11, 2, 2, "b"), null).refetch).toBe(true);
    const one = applyPatchEvent(base, upsert(11, 1, 3, "b"), null);
    expect(applyPatchEvent(one.tree, upsert(11, 3, 3, "c"), one.progress).refetch).toBe(true);
  });
});
