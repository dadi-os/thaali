import { describe, expect, it } from "vitest";
import type { NasWebTree } from "../../../types/nas";
import { fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";

const t = (id: string, workspace: string, pinned: boolean, order: number) => fixtureTab(id, workspace, order, pinned, "t", "https://site.example/x");
import { isDroppable, markOf, parseDrop, planDrop } from "./drag";

const tree: NasWebTree = {
  rev: 1,
  groups: [{ id: "g1", name: "One", order: 0 }, { id: "g2", name: "Two", order: 1 }],
  workspaces: [fixtureWorkspace("a", "g1", "A", 0), fixtureWorkspace("b", "g1", "B", 1), fixtureWorkspace("c", "g2", "C", 0)],
  tabs: [t("p1", "a", true, 0), t("t1", "a", false, 0), t("t2", "a", false, 1)],
};

describe("planDrop", () => {
  it("reorders a tab by edge and pins or unpins it across the divider", () => {
    expect(planDrop(tree, "tab:t2", { kind: "tab", id: "t1" }, "before")).toMatchObject({ kind: "tab-place", pinned: false, index: 0 });
    expect(planDrop(tree, "tab:t2", { kind: "tab", id: "p1" }, "after")).toMatchObject({ kind: "tab-place", pinned: true, index: 1 });
    expect(planDrop(tree, "tab:p1", { kind: "zone", id: "temporary" }, "after")).toMatchObject({ kind: "tab-place", pinned: false, index: 2 });
    expect(planDrop(tree, "tab:t1", { kind: "tab", id: "t1" }, "after")).toBeNull();
  });

  it("moves a tab onto another workspace, saying it reopens signed out, and refuses its own", () => {
    const move = planDrop(tree, "tab:t1", { kind: "workspace", id: "b" }, "after");
    expect(move).toMatchObject({ kind: "tab-move", workspace: "b" });
    expect(move?.hint).toContain("signed out of site.example");
    expect(planDrop(tree, "tab:t1", { kind: "workspace", id: "a" }, "after")).toMatchObject({ kind: "blocked" });
    expect(isDroppable(planDrop(tree, "tab:t1", { kind: "group", id: "g1" }, "after"))).toBe(false);
  });

  it("places workspaces among others and onto a group, and groups among groups", () => {
    expect(planDrop(tree, "workspace:a", { kind: "workspace", id: "c" }, "before")).toMatchObject({ kind: "workspace-place", group: "g2", index: 0 });
    expect(planDrop(tree, "workspace:a", { kind: "group", id: "g2" }, "after")).toMatchObject({ kind: "workspace-place", group: "g2", index: 1 });
    expect(planDrop(tree, "group:g1", { kind: "group", id: "g2" }, "after")).toMatchObject({ kind: "group-place", index: 1 });
    expect(planDrop(tree, "group:g1", { kind: "workspace", id: "c" }, "after")).toBeNull();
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
});
