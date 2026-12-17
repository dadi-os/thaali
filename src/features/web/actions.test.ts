import { describe, expect, it } from "vitest";
import type { Action } from "../../shared/interaction/actions";
import { webTree } from "../../dev/fixtures/web";
import { tabActions, workspaceActions, type WebActionHandlers } from "./actions";

const noop = () => undefined;
const handlers = { newTab: noop, rename: noop, remove: noop, moveTab: noop, closeTab: noop, placeWorkspace: noop, placeTab: noop, openTab: noop } satisfies WebActionHandlers;
const find = (list: ReturnType<typeof tabActions>, id: string) => list.find((a): a is Action => a !== "separator" && a.id === id)!;
const has = (list: ReturnType<typeof tabActions>, id: string) => list.some((a) => a !== "separator" && a.id === id);

describe("action lists", () => {
  const tree = webTree("normal");
  it("gives every tab drag a menu path, and leaves out what cannot run now", () => {
    const first = tree.tabs.find((t) => t.id === "t3")!;
    const list = tabActions(tree, first, handlers);
    expect(find(list, "pin").run).toBeDefined();
    expect(has(list, "move-up")).toBe(false);
    expect(find(list, "move-down").run).toBeDefined();
    expect(find(list, "move-workspace").detail).toContain("signed out");
    expect(find(tabActions(tree, tree.tabs.find((t) => t.id === "t1")!, handlers), "unpin")).toBeDefined();
  });
  it("favorites and unfavorites with the same paths a drag has, and moves a favorite along the shared row", () => {
    const placed: unknown[][] = [];
    const record = { ...handlers, placeTab: (...args: unknown[]) => placed.push(args) };
    const t1 = tree.tabs.find((t) => t.id === "t1")!;
    const unfav = find(tabActions(tree, t1, record), "unfavorite");
    expect(unfav.label).toBe("Remove from favorites");
    void unfav.run();
    expect(placed[placed.length - 1]).toEqual(["t1", "pinned", 2]);
    const t2 = tree.tabs.find((t) => t.id === "t2")!;
    void find(tabActions(tree, t2, record), "favorite").run();
    expect(placed[placed.length - 1]).toEqual(["t2", "favorites", 3]);
    expect(has(tabActions(tree, t1, record), "move-up")).toBe(false);
    const later = find(tabActions(tree, t1, record), "move-down");
    expect(later.label).toBe("Move later");
    void later.run();
    expect(placed[placed.length - 1]).toEqual(["t1", "favorites", 1]);
  });
  it("marks delete destructive on a workspace, and a move needs somewhere to go", () => {
    expect(find(workspaceActions(tree, tree.workspaces[0]!, handlers), "delete").destructive).toBe(true);
    expect(has(workspaceActions(tree, tree.workspaces[4]!, handlers), "move-down")).toBe(false);
    expect(has(workspaceActions(tree, tree.workspaces[0]!, handlers), "move-up")).toBe(false);
    expect(workspaceActions(tree, tree.workspaces[0]!, handlers).some((a) => a !== "separator" && a.id.includes("group"))).toBe(false);
    const lone = { ...tree, workspaces: tree.workspaces.filter((w) => w.owner !== undefined || w.id === "w-bio") };
    expect(has(tabActions(lone, lone.tabs.find((t) => t.id === "t3")!, handlers), "move-workspace")).toBe(false);
  });
  it("never leaves a separator at an end of a menu or doubled", () => {
    const list = tabActions(tree, tree.tabs.find((t) => t.id === "t3")!, handlers);
    expect(list[0]).not.toBe("separator");
    expect(list[list.length - 1]).not.toBe("separator");
    expect(list.some((entry, at) => entry === "separator" && list[at + 1] === "separator")).toBe(false);
  });
  it("offers an agent's tab only opening and its address: nothing Nas would refuse as workspace_system_owned", () => {
    const watched: unknown[] = [];
    const record = { ...handlers, openTab: (t: unknown) => watched.push(t) };
    const agentTab = tree.tabs.find((t) => t.id === "t8")!;
    const list = tabActions(tree, agentTab, record);
    expect(list.filter((a): a is Action => a !== "separator").map((a) => a.id)).toEqual(["open", "copy-url"]);
    void find(list, "open").run();
    expect(watched).toEqual([agentTab]);
  });
});
