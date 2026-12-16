import { describe, expect, it } from "vitest";
import type { NasWebTab, NasWebTree } from "../../types/nas";
import { fixtureTab, fixtureWorkspace } from "../../dev/fixtures/web";
import { afterOf, expiryOf, insertIndex, leftWords, placed, tabsOf, withGroupAt, withTabAt, withWorkspaceAt, workspacesOf } from "./tree";

const tab = (id: string, workspace: string, pinned: boolean, order: number, expires?: string): NasWebTab => ({ ...fixtureTab(id, workspace, order, pinned, id, "https://a.example"), ...(expires === undefined ? {} : { expires_at: expires }) });
const tree: NasWebTree = {
  rev: 1,
  groups: [{ id: "g1", name: "One", order: 0 }, { id: "g2", name: "Two", order: 1 }],
  workspaces: [fixtureWorkspace("a", "g1", "A", 0), fixtureWorkspace("b", "g1", "B", 1), fixtureWorkspace("c", "g2", "C", 0)],
  tabs: [tab("p1", "a", true, 0), tab("p2", "a", true, 1), tab("t1", "a", false, 0), tab("t2", "a", false, 1), tab("t3", "a", false, 2)],
};
const ids = (list: Array<{ id: string }>) => list.map((x) => x.id);

describe("ordering", () => {
  it("places an id before or after a target once it is out of the list", () => {
    expect(insertIndex(["x", "y", "z"], "x", "z", "after")).toBe(2);
    expect(insertIndex(["x", "y", "z"], "z", "x", "before")).toBe(0);
    expect(placed(["x", "y", "z"], "x", 2)).toEqual(["y", "z", "x"]);
  });

  it("reorders groups and workspaces, moving a workspace between groups renumbers both", () => {
    expect(ids([...withGroupAt(tree, "g2", 0).groups].sort((a, b) => a.order - b.order))).toEqual(["g2", "g1"]);
    const moved = withWorkspaceAt(tree, "a", "g2", 0);
    expect(ids(workspacesOf(moved, "g2"))).toEqual(["a", "c"]);
    expect(ids(workspacesOf(moved, "g1"))).toEqual(["b"]);
    expect(workspacesOf(moved, "g1")[0]!.order).toBe(0);
  });

  it("pins, unpins and reorders tabs within a workspace", () => {
    const pinned = tabsOf(withTabAt(tree, "t2", true, 1), "a");
    expect(ids(pinned.pinned)).toEqual(["p1", "t2", "p2"]);
    expect(ids(pinned.temporary)).toEqual(["t1", "t3"]);
    expect(pinned.temporary.map((t) => t.order)).toEqual([0, 1]);
    const unpinned = tabsOf(withTabAt(tree, "p1", false, 0), "a");
    expect(ids(unpinned.pinned)).toEqual(["p2"]);
    expect(ids(unpinned.temporary)).toEqual(["p1", "t1", "t2", "t3"]);
    expect(ids(tabsOf(withTabAt(tree, "t1", false, 2), "a").temporary)).toEqual(["t2", "t3", "t1"]);
  });

  it("names the tab to sit after for Nas", () => {
    expect(afterOf(["t1", "t2", "t3"], "t3", 0)).toBeNull();
    expect(afterOf(["t1", "t2", "t3"], "t3", 1)).toBe("t1");
  });
});

describe("expiry", () => {
  const now = Date.parse("2026-12-16T12:00:00Z");
  it("is silent for pinned and far-off tabs, speaks inside the hour and past due", () => {
    expect(expiryOf(tab("p", "a", true, 0), now)).toEqual({ kind: "none" });
    expect(expiryOf(tab("t", "a", false, 0, "2026-12-17T12:00:00Z"), now)).toEqual({ kind: "none" });
    expect(expiryOf(tab("t", "a", false, 0, "2026-12-16T12:40:00Z"), now)).toEqual({ kind: "soon", msLeft: 2_400_000 });
    expect(expiryOf(tab("t", "a", false, 0, "2026-12-16T11:59:00Z"), now)).toEqual({ kind: "due" });
  });
  it("words the time left", () => {
    expect(leftWords(40 * 60_000)).toBe("40 min");
    expect(leftWords(190 * 60_000)).toBe("3 h 10 min");
    expect(leftWords(72 * 3_600_000)).toBe("3 days");
  });
});
