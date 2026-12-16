import { describe, expect, it } from "vitest";
import type { Action } from "../../shared/interaction/actions";
import { webTree } from "../../dev/fixtures/web";
import { groupActions, tabActions, workspaceActions, type WebActionHandlers } from "./actions";

const noop = () => undefined;
const handlers = { newTab: noop, newWorkspace: noop, rename: noop, remove: noop, moveWorkspace: noop, moveTab: noop, closeTab: noop, placeGroup: noop, placeWorkspace: noop, placeTab: noop, toggleGroup: noop } satisfies WebActionHandlers;
const find = (list: ReturnType<typeof tabActions>, id: string) => list.find((a): a is Action => a !== "separator" && a.id === id)!;

describe("action lists", () => {
  const tree = webTree("normal");
  it("gives every tab drag a menu path, with a reason where it cannot run", () => {
    const first = tree.tabs.find((t) => t.id === "t3")!;
    const list = tabActions(tree, first, handlers);
    expect(find(list, "pin").run).toBeDefined();
    expect(find(list, "move-up").disabledReason).toBe("Already first");
    expect(find(list, "move-down").disabledReason).toBeUndefined();
    expect(find(list, "move-workspace").detail).toContain("signed out");
    expect(find(tabActions(tree, tree.tabs.find((t) => t.id === "t1")!, handlers), "unpin")).toBeDefined();
  });
  it("marks delete destructive on workspaces and groups, and moves need somewhere to go", () => {
    expect(find(workspaceActions(tree, tree.workspaces[0]!, handlers), "delete").destructive).toBe(true);
    expect(find(groupActions(tree, tree.groups[2]!, false, handlers), "move-down").disabledReason).toBe("Already last");
    const lone = { ...tree, groups: tree.groups.slice(0, 1) };
    expect(find(workspaceActions(lone, tree.workspaces[0]!, handlers), "move-group").disabledReason).toBe("There is no other group");
  });
});
