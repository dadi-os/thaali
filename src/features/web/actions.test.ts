import { describe, expect, it } from "vitest";
import type { Action } from "../../shared/interaction/actions";
import { webTree } from "../../dev/fixtures/web";
import { folderActions, tabActions, workspaceActions, type WebActionHandlers } from "./actions";

const noop = () => undefined;
const handlers = { rename: noop, remove: noop, moveTab: noop, closeTab: noop, deleteTab: noop, updatePinned: noop, placeWorkspace: noop, placeTab: noop, openTab: noop, renameTab: noop, renameFolder: noop, deleteFolder: noop, placeFolder: noop } satisfies WebActionHandlers;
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
  it("has no favorite action: pinning is the only tier above temporary", () => {
    const list = tabActions(tree, tree.tabs.find((t) => t.id === "t2")!, handlers);
    expect(has(list, "favorite")).toBe(false);
    expect(has(list, "unfavorite")).toBe(false);
  });
  it("marks delete destructive on a workspace, and a move needs somewhere to go", () => {
    expect(find(workspaceActions(tree, tree.workspaces[0]!, handlers), "delete").destructive).toBe(true);
    expect(has(workspaceActions(tree, tree.workspaces[4]!, handlers), "move-down")).toBe(false);
    expect(has(workspaceActions(tree, tree.workspaces[0]!, handlers), "move-up")).toBe(false);
    expect(workspaceActions(tree, tree.workspaces[0]!, handlers).some((a) => a !== "separator" && a.id.includes("group"))).toBe(false);
    const lone = { ...tree, workspaces: tree.workspaces.filter((w) => w.owner !== undefined || w.id === "w-bio") };
    expect(has(tabActions(lone, lone.tabs.find((t) => t.id === "t3")!, handlers), "move-workspace")).toBe(false);
  });
  it("asks once in the row before what cannot be taken back: a workspace's tabs and sign-ins, a shell that runs something", () => {
    const workspace = tree.workspaces[0]!;
    const count = tree.tabs.filter((t) => t.workspace_id === workspace.id).length;
    expect(find(workspaceActions(tree, workspace, handlers), "delete")).toMatchObject({ confirm: "Press again to delete", detail: `Erases ${count} tabs and sign-ins` });
    const shell = { ...tree.tabs.find((t) => t.id === "t3")!, kind: "terminal" as const, url: "" };
    expect(find(tabActions(tree, shell, handlers), "delete").confirm).toBeUndefined();
    expect(find(tabActions(tree, { ...shell, terminal: { busy: true } } as typeof shell, handlers), "delete").confirm).toBe("Press again to end it");
    expect(find(tabActions(tree, tree.tabs.find((t) => t.id === "t3")!, handlers), "delete").confirm).toBeUndefined();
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
  it("offers a helper's shell Open and End shell, which Nas allows, and nothing it refuses", () => {
    const shell = { ...tree.tabs.find((t) => t.id === "t8")!, kind: "terminal" as const, url: "" };
    const list = tabActions(tree, shell, handlers);
    expect(list.filter((a): a is Action => a !== "separator").map((a) => a.id)).toEqual(["open", "end-shell"]);
    expect(find(list, "end-shell").destructive).toBe(true);
  });

  describe("folders and other kinds of tab", () => {
    const base = webTree("normal");
    const folders = [{ id: "f-00000001", workspace_id: "w-bio", name: "Course", order: 3 }, { id: "f-00000002", workspace_id: "w-bio", name: "Notes", order: 4 }];
    const withKinds = {
      ...base,
      folders,
      tabs: [
        ...base.tabs,
        { ...base.tabs.find((t) => t.id === "t3")!, id: "k1", kind: "terminal" as const, where: "box" as const, url: "", folder_id: "f-00000001", order: 0, pinned: true },
        { ...base.tabs.find((t) => t.id === "t3")!, id: "s1", kind: "session" as const, where: "box" as const, url: "", folder_id: "f-00000001", order: 1, pinned: true },
      ],
    };
    const ids = (list: ReturnType<typeof tabActions>) => list.filter((a): a is Action => a !== "separator").map((a) => a.id);
    it("offers moving a tab into each other folder and out of its own, and the page-only actions to pages only", () => {
      const terminal = tabActions(withKinds, withKinds.tabs.find((t) => t.id === "k1")!, handlers);
      expect(ids(terminal)).toEqual(["rename", "update-pinned", "move-down", "move-folder:f-00000002", "move-root", "close", "delete"]);
      expect(find(terminal, "close")).toMatchObject({ label: "Close tab", detail: "Hides it here; the shell keeps running" });
      expect(find(terminal, "delete")).toMatchObject({ label: "Delete tab", detail: "Ends its shell", destructive: true });
      const page = tabActions(withKinds, withKinds.tabs.find((t) => t.id === "t3")!, handlers);
      expect(ids(page)).toEqual(expect.arrayContaining(["move-folder:f-00000001", "move-folder:f-00000002", "move-workspace", "copy-url"]));
      expect(has(page, "move-root")).toBe(false);
    });
    it("offers no Unpin for a tab in a folder, and Pin for a temporary root tab pins it at the end of the pinned tier", () => {
      expect(has(tabActions(withKinds, withKinds.tabs.find((t) => t.id === "k1")!, handlers), "unpin")).toBe(false);
      expect(has(tabActions(withKinds, withKinds.tabs.find((t) => t.id === "t3")!, handlers), "pin")).toBe(true);
    });
    it("offers no pin or unpin for a folder", () => {
      const list = folderActions(withKinds, folders[0]!, handlers);
      expect(has(list, "pin") || has(list, "unpin")).toBe(false);
    });
    it("keeps a helper session in a folder", () => {
      expect(has(tabActions(withKinds, withKinds.tabs.find((t) => t.id === "s1")!, handlers), "move-root")).toBe(false);
    });
    it("lists a folder's own actions, with delete destructive", () => {
      const list = folderActions(withKinds, folders[0]!, handlers);
      expect(ids(list)).toEqual(["rename", "move-up", "move-down", "delete"]);
      expect(find(list, "delete").destructive).toBe(true);
      for (const id of ["new-tab", "new-terminal", "new-folder", "new-file"]) {
        expect(has(workspaceActions(withKinds, withKinds.workspaces[0]!, handlers), id)).toBe(false);
        expect(has(folderActions(withKinds, folders[0]!, handlers), id)).toBe(false);
      }
    });
  });
});
