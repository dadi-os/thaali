import { describe, expect, it } from "vitest";
import type { NasWebTree } from "../../../types/nas";
import { fixtureAgentWorkspace, fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";

const t = (id: string, workspace: string, pinned: boolean, order: number) => fixtureTab(id, workspace, order, pinned, "t", "https://site.example/x");
import { isDroppable, markOf, parseDrop, planDrop } from "./drag";

const tree: NasWebTree = {
  rev: 1,
  folders: [{ id: "f1", workspace_id: "a", name: "Course", order: 1 }, { id: "f2", workspace_id: "a", name: "Notes", order: 2 }, { id: "fb", workspace_id: "b", name: "Other", order: 0 }],
  workspaces: [fixtureWorkspace("a", "A", 0), fixtureWorkspace("b", "B", 1), fixtureWorkspace("c", "C", 2), fixtureAgentWorkspace("x", "finance-specialist", 0, true)],
  tabs: [t("g1", "x", false, 0), t("p1", "a", true, 0), t("t1", "a", false, 0), t("t2", "a", false, 1), { ...t("c1", "a", true, 0), folder_id: "f1" }, { ...t("c2", "a", true, 1), folder_id: "f1" }, { ...t("s1", "a", true, 2), kind: "session" as const, folder_id: "f1" }, { ...t("k1", "a", true, 5), kind: "terminal" as const, folder_id: "f2" }],
};

describe("planDrop", () => {
  it("reorders a tab by edge and pins or unpins it across the divider", () => {
    expect(planDrop(tree, "tab:t2", { kind: "tab", id: "t1" }, "before")).toMatchObject({ kind: "tab-place", tier: "temporary", index: 0 });
    expect(planDrop(tree, "tab:t2", { kind: "tab", id: "p1" }, "after")).toMatchObject({ kind: "tab-place", tier: "pinned", index: 1 });
    expect(planDrop(tree, "tab:p1", { kind: "zone", id: "temporary" }, "after")).toMatchObject({ kind: "tab-place", tier: "temporary", index: 2 });
    expect(planDrop(tree, "tab:t1", { kind: "tab", id: "t1" }, "after")).toBeNull();
  });

  it("moves a tab onto another workspace, saying it reopens signed out, and refuses its own", () => {
    const move = planDrop(tree, "tab:t1", { kind: "workspace", id: "b" }, "after");
    expect(move).toMatchObject({ kind: "tab-move", workspace: "b" });
    expect(move?.hint).toContain("signed out of site.example");
    expect(planDrop(tree, "tab:t1", { kind: "workspace", id: "a" }, "after")).toMatchObject({ kind: "blocked" });
    expect(parseDrop("group:g1")).toBeNull();
  });

  it("places workspaces among the user's others, and refuses everything that touches an agent's workspace", () => {
    expect(planDrop(tree, "workspace:a", { kind: "workspace", id: "c" }, "before")).toMatchObject({ kind: "workspace-place", index: 1 });
    expect(planDrop(tree, "workspace:c", { kind: "workspace", id: "a" }, "before")).toMatchObject({ kind: "workspace-place", index: 0 });
    expect(planDrop(tree, "workspace:x", { kind: "workspace", id: "a" }, "before")).toBeNull();
    expect(planDrop(tree, "workspace:a", { kind: "workspace", id: "x" }, "after")).toBeNull();
    const intoAgent = planDrop(tree, "tab:t1", { kind: "workspace", id: "x" }, "after");
    expect(intoAgent).toMatchObject({ kind: "blocked" });
    expect(isDroppable(intoAgent)).toBe(false);
    const fromAgent = planDrop(tree, "tab:g1", { kind: "zone", id: "pinned" }, "after");
    expect(fromAgent).toMatchObject({ kind: "blocked" });
    expect(fromAgent?.hint).toContain("agent");
  });

  it("parses drop keys and marks rows by what release would do", () => {
    expect(parseDrop("zone:pinned")).toEqual({ kind: "zone", id: "pinned" });
    expect(parseDrop("day:2026-01-01")).toBeNull();
    const reorder = planDrop(tree, "tab:t2", { kind: "tab", id: "t1" }, "before");
    expect(markOf({ kind: "tab", id: "t1" }, "before", reorder, "tab", "t1")).toEqual({ edge: "before" });
    const into = planDrop(tree, "tab:t1", { kind: "workspace", id: "b" }, "after");
    expect(markOf({ kind: "workspace", id: "b" }, "after", into, "workspace", "b")).toEqual({ hot: true });
    expect(markOf({ kind: "workspace", id: "b" }, "after", into, "workspace", "c")).toEqual({});
  });

  it("puts a tab into the folder and tier of the tab it lands on, or at the end of the folder it lands on", () => {
    expect(planDrop(tree, "tab:t1", { kind: "tab", id: "c2" }, "before")).toMatchObject({ kind: "tab-place", folder: "f1", tier: "pinned", index: 1, hint: expect.stringContaining("Put it in Course and pin it") });
    expect(planDrop(tree, "tab:t1", { kind: "folder", id: "f1" }, "after")).toMatchObject({ kind: "tab-place", folder: "f1", tier: "pinned", index: 3 });
    expect(planDrop(tree, "tab:p1", { kind: "folder", id: "f2" }, "after")).toMatchObject({ folder: "f2", tier: "pinned", index: 1, hint: "Put it in Notes" });
    expect(planDrop(tree, "tab:c1", { kind: "zone", id: "pinned" }, "after")).toMatchObject({ kind: "tab-place", folder: null, tier: "pinned", hint: "Take it out of its folder" });
    expect(planDrop(tree, "tab:c1", { kind: "zone", id: "temporary" }, "after")).toMatchObject({ kind: "tab-place", folder: null, tier: "pinned" });
    expect(planDrop(tree, "tab:c1", { kind: "tab", id: "t1" }, "after")).toMatchObject({ kind: "tab-place", folder: null, tier: "pinned", index: 3 });
    expect(planDrop(tree, "tab:c2", { kind: "tab", id: "c1" }, "before")).toMatchObject({ folder: "f1", index: 0, hint: "Keep it pinned" });
  });

  it("keeps a tab to its own workspace's folders and a helper session out of the root", () => {
    expect(planDrop(tree, "tab:t1", { kind: "folder", id: "fb" }, "after")).toMatchObject({ kind: "blocked" });
    expect(planDrop(tree, "tab:s1", { kind: "zone", id: "pinned" }, "after")).toMatchObject({ kind: "blocked", hint: "A helper session stays in a folder" });
    expect(planDrop(tree, "tab:s1", { kind: "tab", id: "c1" }, "before")).toMatchObject({ kind: "tab-place", folder: "f1" });
    expect(planDrop(tree, "tab:k1", { kind: "workspace", id: "b" }, "after")).toMatchObject({ kind: "blocked", hint: "Only a page can move to another workspace" });
  });

  it("reorders folders among their workspace's, and takes a folder nowhere else", () => {
    expect(planDrop(tree, "folder:f2", { kind: "folder", id: "f1" }, "before")).toMatchObject({ kind: "folder-place", folder: "f2", index: 1 });
    expect(planDrop(tree, "folder:f1", { kind: "folder", id: "f2" }, "after")).toMatchObject({ kind: "folder-place", index: 2 });
    expect(planDrop(tree, "folder:f1", { kind: "folder", id: "fb" }, "after")).toBeNull();
    expect(planDrop(tree, "folder:f1", { kind: "workspace", id: "b" }, "after")).toBeNull();
    expect(planDrop(tree, "folder:f1", { kind: "zone", id: "pinned" }, "after")).toMatchObject({ kind: "folder-place", folder: "f1" });
    expect(planDrop(tree, "folder:f1", { kind: "zone", id: "temporary" }, "after")).toMatchObject({ kind: "blocked" });
    expect(planDrop(tree, "folder:f1", { kind: "tab", id: "t1" }, "before")).toMatchObject({ kind: "blocked" });
    const reorder = planDrop(tree, "folder:f2", { kind: "folder", id: "f1" }, "before");
    expect(markOf({ kind: "folder", id: "f1" }, "before", reorder, "folder", "f1")).toEqual({ edge: "before" });
    const into = planDrop(tree, "tab:t1", { kind: "folder", id: "f2" }, "after");
    expect(markOf({ kind: "folder", id: "f2" }, "after", into, "folder", "f2")).toEqual({ hot: true });
  });
});
