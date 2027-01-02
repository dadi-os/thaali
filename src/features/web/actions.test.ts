import { describe, expect, it } from "vitest";
import type { Action } from "../../shared/interaction/actions";
import { webTree } from "../../dev/fixtures/web";
import { isSystemOwned, workspacesOf } from "./tree";
import { folderActions, nudgeFolder, nudgeTab, nudgeWorkspace, tabActions, workspaceActions, type NudgeWay, type WebActionHandlers } from "./actions";

const noop = () => undefined;
const handlers = { rename: noop, remove: noop, closeTab: noop, deleteTab: noop, updatePinned: noop, placeWorkspace: noop, placeTab: noop, moveTab: noop, returnHome: noop, renameFolder: noop, deleteFolder: noop, placeFolder: noop } satisfies WebActionHandlers;
const find = (list: ReturnType<typeof tabActions>, id: string) => list.find((a): a is Action => a !== "separator" && a.id === id)!;
const has = (list: ReturnType<typeof tabActions>, id: string) => list.some((a) => a !== "separator" && a.id === id);

const ids = (list: ReturnType<typeof tabActions>) => list.filter((a): a is Action => a !== "separator").map((a) => a.id);

describe("action lists", () => {
  const tree = webTree("normal");
  it("offers nothing a drag does: no pin, unpin, reorder, folder or workspace move", () => {
    for (const id of ["t1", "t3"]) {
      const list = tabActions(tree, tree.tabs.find((t) => t.id === id)!, handlers);
      for (const gone of ["pin", "unpin", "move-up", "move-down", "move-root", "move-workspace"]) {
        expect(has(list, gone)).toBe(false);
      }
      expect(list.some((a) => a !== "separator" && a.id.startsWith("move-folder"))).toBe(false);
    }
  });
  it("offers Return to the pinned site for a pinned tab away from its bookmark, named by its host, and runs the double-click's handler", () => {
    const pinned = { ...tree.tabs.find((t) => t.id === "t1")!, pinned_url: "https://www.canvas.example.edu/courses/201" };
    expect(has(tabActions(tree, { ...pinned, url: pinned.pinned_url }, handlers), "return-home")).toBe(false);
    const went: unknown[] = [];
    const away = tabActions(tree, pinned, { ...handlers, returnHome: (t) => void went.push(t.id) });
    expect(find(away, "return-home").label).toBe("Return to canvas.example.edu");
    void find(away, "return-home").run();
    expect(went).toEqual(["t1"]);
    expect(has(tabActions(tree, tree.tabs.find((t) => t.id === "t3")!, handlers), "return-home")).toBe(false);
  });
  it("names a pinned file tab's Return to by its folder, and leaves it out at home", () => {
    const file = { ...tree.tabs.find((t) => t.id === "t1")!, kind: "file" as const, url: "", pinned_path: "file:///var/home/ankur/Projects/thaali/", path: "file:///var/home/ankur/Projects/thaali/" };
    expect(has(tabActions(tree, file, handlers, { file: "file:///var/home/ankur/Projects/thaali/" }), "return-home")).toBe(false);
    expect(find(tabActions(tree, file, handlers, { file: "file:///var/home/ankur/Projects/thaali/src/" }), "return-home").label).toBe("Return to thaali");
  });
  it("has no favorite action: pinning is the only tier above temporary", () => {
    const list = tabActions(tree, tree.tabs.find((t) => t.id === "t2")!, handlers);
    expect(has(list, "favorite")).toBe(false);
    expect(has(list, "unfavorite")).toBe(false);
  });
  it("marks delete destructive on a workspace, and leaves reordering to drag and Alt-arrows", () => {
    expect(find(workspaceActions(tree, tree.workspaces[0]!, handlers), "delete").destructive).toBe(true);
    expect(ids(workspaceActions(tree, tree.workspaces[1]!, handlers))).toEqual(["rename", "delete"]);
    expect(workspaceActions(tree, tree.workspaces[0]!, handlers).some((a) => a !== "separator" && a.id.includes("group"))).toBe(false);
  });
  it("asks once in the row before what cannot be taken back: a workspace's tabs and sign-ins, a shell that runs something", () => {
    const workspace = tree.workspaces[0]!;
    const count = tree.tabs.filter((t) => t.workspace_id === workspace.id).length;
    expect(find(workspaceActions(tree, workspace, handlers), "delete")).toMatchObject({ confirm: "Press again to delete", detail: `Erases ${count} tabs and sign-ins` });
    const shell = { ...tree.tabs.find((t) => t.id === "t3")!, kind: "terminal" as const, url: "" };
    expect(find(tabActions(tree, shell, handlers), "delete").confirm).toBeUndefined();
    expect(find(tabActions(tree, { ...shell, terminal: { busy: true } } as typeof shell, handlers), "delete").confirm).toBe("Press again to delete");
    expect(find(tabActions(tree, tree.tabs.find((t) => t.id === "t3")!, handlers), "delete").confirm).toBeUndefined();
  });
  it("never leaves a separator at an end of a menu or doubled", () => {
    const list = tabActions(tree, tree.tabs.find((t) => t.id === "t3")!, handlers);
    expect(list[0]).not.toBe("separator");
    expect(list[list.length - 1]).not.toBe("separator");
    expect(list.some((entry, at) => entry === "separator" && list[at + 1] === "separator")).toBe(false);
  });
  it("offers an agent's tab only its address (a click opens it): nothing Nas would refuse as workspace_system_owned", () => {
    const agentTab = tree.tabs.find((t) => t.id === "t8")!;
    expect(ids(tabActions(tree, agentTab, handlers))).toEqual(["copy-url"]);
  });
  it("offers a helper's shell End shell, which Nas allows, and nothing it refuses", () => {
    const shell = { ...tree.tabs.find((t) => t.id === "t8")!, kind: "terminal" as const, url: "" };
    const list = tabActions(tree, shell, handlers);
    expect(ids(list)).toEqual(["end-shell"]);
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
    it("offers a terminal its own actions, and the page-only actions to pages only", () => {
      const terminal = tabActions(withKinds, withKinds.tabs.find((t) => t.id === "k1")!, handlers);
      expect(ids(terminal)).toEqual(["update-pinned", "close", "delete"]);
      expect(find(terminal, "close")).toMatchObject({ label: "Unload tab", quick: true });
      // Rows say the keyword and its key, never what it does.
      expect([find(terminal, "close"), find(terminal, "delete")].map((row) => row?.detail)).toEqual([undefined, undefined]);
      // One that is running something asks first: closing cancels it.
      const running = tabActions(withKinds, { ...withKinds.tabs.find((t) => t.id === "k1")!, terminal: { alive: true, busy: true, cwd: "/var/home/ankur", command: "npm run dev" } }, handlers, {}, true);
      expect(find(running, "close")).toMatchObject({ confirm: "Press again to unload", quick: false, shortcut: "mod+shift+w" });
      expect(find(running, "delete")).toMatchObject({ confirm: "Press again to delete", shortcut: "mod+alt+w" });
      expect(find(terminal, "delete")?.shortcut).toBeUndefined();
      expect(find(terminal, "delete")).toMatchObject({ label: "Delete tab", destructive: true });
      expect(ids(tabActions(withKinds, withKinds.tabs.find((t) => t.id === "t3")!, handlers))).toEqual(["copy-url", "close", "delete"]);
    });
    it("lists a folder's own actions, with delete destructive", () => {
      const list = folderActions(folders[0]!, handlers);
      expect(ids(list)).toEqual(["rename", "delete"]);
      expect(find(list, "delete").destructive).toBe(true);
      for (const id of ["new-tab", "new-terminal", "new-folder", "new-file"]) {
        expect(has(workspaceActions(withKinds, withKinds.workspaces[0]!, handlers), id)).toBe(false);
      }
    });

    describe("Alt-arrows do what a drag does", () => {
      const placed: unknown[][] = [];
      const record: WebActionHandlers = { ...handlers, placeTab: (...args) => void placed.push(args), placeFolder: (...args) => void placed.push(["folder", ...args]), placeWorkspace: (...args) => void placed.push(["workspace", ...args]) };
      const nudge = (id: string, way: NudgeWay) => {
        placed.length = 0;
        nudgeTab(withKinds, withKinds.tabs.find((t) => t.id === id)!, record, way);
        return placed[0];
      };
      it("moves within a list, and crosses the divider at its ends: up pins, down unpins", () => {
        expect(nudge("t4", "up")).toEqual(["t4", "temporary", 0]);
        expect(nudge("t3", "up")).toEqual(["t3", "pinned", 5, null]);
        expect(nudge("t12", "down")).toEqual(["t12", "pinned", 3]);
        expect(nudge("t1", "down")).toEqual(["t1", "pinned", 1]);
      });
      it("unpins the last pinned root tab to the top of the temporary", () => {
        const flat = { ...base, folders: [] };
        placed.length = 0;
        nudgeTab(flat, flat.tabs.find((t) => t.id === "t12")!, record, "down");
        expect(placed[0]).toEqual(["t12", "temporary", 0]);
      });
      it("files a pinned root tab into the folder above it, and takes a tab out to just after its folder", () => {
        expect(nudge("t12", "in")).toBeUndefined();
        const below = { ...withKinds, tabs: withKinds.tabs.map((t) => (t.id === "t12" ? { ...t, order: 9 } : t)) };
        placed.length = 0;
        nudgeTab(below, below.tabs.find((t) => t.id === "t12")!, record, "in");
        expect(placed[0]).toEqual(["t12", "pinned", 0, "f-00000002"]);
        expect(nudge("k1", "out")).toEqual(["k1", "pinned", 4, null]);
        expect(nudge("s1", "out")).toBeUndefined();
        expect(nudge("k1", "up")).toBeUndefined();
        expect(nudge("k1", "down")).toEqual(["k1", "pinned", 1]);
      });
      it("moves a page tab to the neighbouring workspace with Shift, never into an agent's", () => {
        const order = workspacesOf(withKinds).filter((w) => !isSystemOwned(withKinds, w.id)).map((w) => w.id);
        const moved: string[][] = [];
        const tab = withKinds.tabs.find((t) => t.id === "t3")!;
        nudgeTab(withKinds, tab, { ...record, moveTab: (id, to) => void moved.push([id, to]) }, "workspace-down");
        nudgeTab(withKinds, tab, { ...record, moveTab: (id, to) => void moved.push([id, to]) }, "workspace-up");
        expect(moved).toEqual([["t3", order[order.indexOf("w-bio") + 1]!], ...(order.indexOf("w-bio") > 0 ? [["t3", order[order.indexOf("w-bio") - 1]!]] : [])]);
      });
      it("reorders folders and workspaces, nothing past an end", () => {
        placed.length = 0;
        nudgeFolder(withKinds, folders[0]!, record, "down");
        nudgeFolder(withKinds, folders[1]!, record, "down");
        nudgeWorkspace(withKinds, withKinds.workspaces[0]!, record, "up");
        nudgeWorkspace(withKinds, withKinds.workspaces[0]!, record, "down");
        expect(placed).toEqual([["folder", "f-00000001", 4], ["workspace", withKinds.workspaces[0]!.id, 1]]);
      });
    });
  });
});
