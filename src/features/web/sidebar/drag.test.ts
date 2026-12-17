import { describe, expect, it } from "vitest";
import type { NasWebTree } from "../../../types/nas";
import { fixtureAgentWorkspace, fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";

const t = (id: string, workspace: string, pinned: boolean, order: number) => fixtureTab(id, workspace, order, pinned, "t", "https://site.example/x");
import { isDroppable, markOf, parseDrop, planDrop } from "./drag";

const tree: NasWebTree = {
  rev: 1,
  workspaces: [fixtureWorkspace("a", "A", 0), fixtureWorkspace("b", "B", 1), fixtureWorkspace("c", "C", 2), fixtureAgentWorkspace("x", "finance-specialist", 0, true)],
  tabs: [t("g1", "x", false, 0), t("p1", "a", true, 0), t("t1", "a", false, 0), t("t2", "a", false, 1), { ...t("f1", "a", true, 1), favorite: true }, { ...t("f2", "b", true, 0), favorite: true }],
  favorites: ["f1", "f2"],
};

describe("planDrop", () => {
  it("reorders a tab by edge and pins or unpins it across the divider", () => {
    expect(planDrop(tree, "tab:t2", { kind: "tab", id: "t1" }, "before", "a")).toMatchObject({ kind: "tab-place", tier: "temporary", index: 0 });
    expect(planDrop(tree, "tab:t2", { kind: "tab", id: "p1" }, "after", "a")).toMatchObject({ kind: "tab-place", tier: "pinned", index: 1 });
    expect(planDrop(tree, "tab:p1", { kind: "zone", id: "temporary" }, "after", "a")).toMatchObject({ kind: "tab-place", tier: "temporary", index: 2 });
    expect(planDrop(tree, "tab:t1", { kind: "tab", id: "t1" }, "after", "a")).toBeNull();
  });

  it("crosses tiers both ways by landing on a tile, in the row or on a list", () => {
    expect(planDrop(tree, "tab:t1", { kind: "tab", id: "f1" }, "before", "a")).toMatchObject({ kind: "tab-place", tier: "favorites", index: 0 });
    expect(planDrop(tree, "tab:p1", { kind: "zone", id: "favorites" }, "after", "a")).toMatchObject({ kind: "tab-place", tier: "favorites", index: 2 });
    expect(planDrop(tree, "tab:f1", { kind: "zone", id: "pinned" }, "after", "a")).toMatchObject({ kind: "tab-place", tier: "pinned", index: 1 });
    expect(planDrop(tree, "tab:f1", { kind: "tab", id: "t2" }, "after", "a")).toMatchObject({ kind: "tab-place", tier: "temporary", index: 2 });
    expect(planDrop(tree, "tab:f1", { kind: "tab", id: "f2" }, "after", "a")).toMatchObject({ kind: "tab-place", tier: "favorites", index: 1 });
  });

  it("lets a tab join the row beside another workspace's favorite, and keeps that favorite in the row", () => {
    expect(planDrop(tree, "tab:t1", { kind: "tab", id: "f2" }, "before", "a")).toMatchObject({ kind: "tab-place", tier: "favorites", index: 1 });
    const out = planDrop(tree, "tab:f2", { kind: "zone", id: "pinned" }, "after", "a");
    expect(out).toMatchObject({ kind: "blocked" });
    expect(out?.hint).toContain("belongs to B");
    expect(planDrop(tree, "tab:f2", { kind: "tab", id: "t1" }, "after", "a")).toMatchObject({ kind: "blocked" });
  });

  it("moves a tab onto another workspace, saying it reopens signed out, and refuses its own", () => {
    const move = planDrop(tree, "tab:t1", { kind: "workspace", id: "b" }, "after", "a");
    expect(move).toMatchObject({ kind: "tab-move", workspace: "b" });
    expect(move?.hint).toContain("signed out of site.example");
    expect(planDrop(tree, "tab:t1", { kind: "workspace", id: "a" }, "after", "a")).toMatchObject({ kind: "blocked" });
    expect(parseDrop("group:g1")).toBeNull();
  });

  it("places workspaces among the user's others, and refuses everything that touches an agent's workspace", () => {
    expect(planDrop(tree, "workspace:a", { kind: "workspace", id: "c" }, "before", "a")).toMatchObject({ kind: "workspace-place", index: 1 });
    expect(planDrop(tree, "workspace:c", { kind: "workspace", id: "a" }, "before", "a")).toMatchObject({ kind: "workspace-place", index: 0 });
    expect(planDrop(tree, "workspace:x", { kind: "workspace", id: "a" }, "before", "a")).toBeNull();
    expect(planDrop(tree, "workspace:a", { kind: "workspace", id: "x" }, "after", "a")).toBeNull();
    const intoAgent = planDrop(tree, "tab:t1", { kind: "workspace", id: "x" }, "after", "a");
    expect(intoAgent).toMatchObject({ kind: "blocked" });
    expect(isDroppable(intoAgent)).toBe(false);
    const fromAgent = planDrop(tree, "tab:g1", { kind: "zone", id: "pinned" }, "after", "x");
    expect(fromAgent).toMatchObject({ kind: "blocked" });
    expect(fromAgent?.hint).toContain("agent");
  });

  it("parses drop keys and marks rows by what release would do", () => {
    expect(parseDrop("zone:pinned")).toEqual({ kind: "zone", id: "pinned" });
    expect(parseDrop("day:2026-01-01")).toBeNull();
    const reorder = planDrop(tree, "tab:t2", { kind: "tab", id: "t1" }, "before", "a");
    expect(markOf({ kind: "tab", id: "t1" }, "before", reorder, "tab", "t1")).toEqual({ edge: "before" });
    const into = planDrop(tree, "tab:t1", { kind: "workspace", id: "b" }, "after", "a");
    expect(markOf({ kind: "workspace", id: "b" }, "after", into, "workspace", "b")).toEqual({ hot: true });
    expect(markOf({ kind: "workspace", id: "b" }, "after", into, "workspace", "c")).toEqual({});
  });
});
