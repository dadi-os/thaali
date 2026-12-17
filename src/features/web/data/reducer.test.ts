import { describe, expect, it } from "vitest";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { fixtureAgentWorkspace, fixtureTab } from "../../../dev/fixtures/web";
import { applyWebEvent, isWebEvent } from "./reducer";

const tab = (id: string): NasWebTab => fixtureTab(id, "w", 0, true, "A", "https://a.example");
const tree: NasWebTree = { rev: 5, workspaces: [], tabs: [tab("t1"), tab("t2")], favorites: [] };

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
});
