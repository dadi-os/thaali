import { describe, expect, it } from "vitest";
import { fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { rootEntries, tabsOf, workspacesOf } from "../tree";
import type { OutboxOp } from "./outbox";
import { withOp } from "./withOp";

const tab = (id: string, pinned: boolean, order: number, extra: Partial<NasWebTab> = {}): NasWebTab => ({ ...fixtureTab(id, "w", order, pinned, id, `https://${id}.example/`), ...extra });
const read: NasWebTree = {
  rev: 7,
  workspaces: [fixtureWorkspace("w", "W", 0), fixtureWorkspace("v", "V", 1), fixtureWorkspace("u", "U", 2)],
  folders: [{ id: "f-1", workspace_id: "w", name: "Course", order: 1 }],
  tabs: [tab("p", true, 0), tab("q", true, 2), tab("in", true, 0, { folder_id: "f-1" }), tab("a", false, 0), tab("b", false, 1), tab("c", false, 2), tab("x", false, 0, { workspace_id: "v" })],
};
const fold = (ops: OutboxOp[], tree = read) => ops.reduce(withOp, tree);
const pinnedIds = (tree: NasWebTree, workspace = "w") => rootEntries(tree, workspace).pinned.map((entry) => (entry.kind === "tab" ? entry.tab.id : entry.folder.id));
const temporaryIds = (tree: NasWebTree, workspace = "w") => tabsOf(tree, workspace).temporary.map((held) => held.id);

describe("what a queued change does to a tree read before the box took it", () => {
  it("keeps a pin, a reorder and a filing where they were put", () => {
    const pinned = fold([{ kind: "patch", id: "b", body: { pinned: true, after: "p" } }]);
    expect(pinnedIds(pinned)).toEqual(["p", "b", "f-1", "q"]);
    expect(temporaryIds(pinned)).toEqual(["a", "c"]);
    expect(temporaryIds(fold([{ kind: "patch", id: "c", body: { pinned: false, after: "" } }]))).toEqual(["c", "a", "b"]);
    const filed = fold([{ kind: "patch", id: "a", body: { pinned: true, after: "in", folder_id: "f-1" } }]);
    expect(filed.tabs.find((held) => held.id === "a")).toMatchObject({ pinned: true, folder_id: "f-1", order: 1 });
    const out = fold([{ kind: "patch", id: "in", body: { pinned: true, after: "f-1", folder_id: "" } }]);
    expect(pinnedIds(out)).toEqual(["p", "f-1", "in", "q"]);
  });

  it("puts a tab that is unpinned with no place named first among the temporary tabs, as Nas does", () => {
    expect(temporaryIds(fold([{ kind: "patch", id: "q", body: { pinned: false } }]))).toEqual(["q", "a", "b", "c"]);
  });

  it("keeps a bookmark, a folder's name and place, and a workspace's name and place", () => {
    expect(fold([{ kind: "patch", id: "p", body: { pinned_url: "https://p.example/deep" } }]).tabs[0]!.pinned_url).toBe("https://p.example/deep");
    const folder = fold([{ kind: "folder", id: "f-1", body: { name: "Biology", after: "" } }]);
    expect(folder.folders[0]!.name).toBe("Biology");
    expect(pinnedIds(folder)).toEqual(["f-1", "p", "q"]);
    expect(pinnedIds(fold([{ kind: "folder", id: "f-1", body: { order: 2 } }]))).toEqual(["p", "q", "f-1"]);
    const workspaces = workspacesOf(fold([{ kind: "workspace", id: "u", body: { name: "Uni", order: 0 } }]));
    expect(workspaces.map((workspace) => workspace.name)).toEqual(["Uni", "W", "V"]);
  });

  it("keeps a pinned tab pinned in the workspace it moved to, out of its folder, last among the pinned and with its bookmark, and a temporary one temporary", () => {
    const tree = { ...read, tabs: [...read.tabs.map((held) => (held.id === "in" ? { ...held, url: "https://in.example/deep", pinned_url: "https://in.example/home" } : held)), tab("y", true, 0, { workspace_id: "v" })] };
    const moved = fold([{ kind: "move", id: "in", body: { workspace_id: "v", pinned: true } }], tree);
    expect(pinnedIds(moved, "v")).toEqual(["y", "in"]);
    expect(temporaryIds(moved, "v")).toEqual(["x"]);
    expect(moved.tabs.find((held) => held.id === "in")).toMatchObject({ workspace_id: "v", pinned: true, pinned_url: "https://in.example/home" });
    expect(moved.tabs.find((held) => held.id === "in")).not.toHaveProperty("folder_id");
    const temporary = fold([{ kind: "move", id: "a", body: { workspace_id: "v", pinned: false } }], tree);
    expect(temporaryIds(temporary, "v")).toEqual(["x", "a"]);
    expect(pinnedIds(temporary, "v")).toEqual(["y"]);
    expect(withOp(moved, { kind: "move", id: "in", body: { workspace_id: "v", pinned: true } })).toBe(moved);
  });

  it("unpins a moved tab when the move says so: out of its folder, without its bookmark, first when it was pinned and last when it was not", () => {
    const fromPinned = fold([{ kind: "move", id: "in", body: { workspace_id: "v", pinned: false } }]);
    expect(temporaryIds(fromPinned, "v")).toEqual(["in", "x"]);
    expect(fromPinned.tabs.find((held) => held.id === "in")).toMatchObject({ workspace_id: "v", pinned: false });
    expect(fromPinned.tabs.find((held) => held.id === "in")).not.toHaveProperty("folder_id");
    expect(temporaryIds(fold([{ kind: "move", id: "a", body: { workspace_id: "v", pinned: false } }]), "v")).toEqual(["x", "a"]);
    expect(temporaryIds(fold([{ kind: "move", id: "a", body: { workspace_id: "v", pinned: false } }]))).toEqual(["b", "c"]);
  });

  it("puts a tab moved back where its undo names: pinned, in its folder, after its neighbour, with its bookmark", () => {
    const back = fold([{ kind: "move", id: "x", body: { workspace_id: "w", pinned: true, folder_id: "f-1", after: "in", pinned_url: "https://x.example/home" } }]);
    expect(back.tabs.find((held) => held.id === "x")).toMatchObject({ workspace_id: "w", pinned: true, folder_id: "f-1", order: 1, pinned_url: "https://x.example/home" });
  });

  it("applies the changes of one tab in the order they were made, a place in the new workspace after the move", () => {
    const tree = fold([{ kind: "patch", id: "a", body: { pinned: true, after: "p" } }, { kind: "move", id: "a", body: { workspace_id: "v", pinned: false } }, { kind: "patch", id: "a", body: { pinned: false, after: "x" } }]);
    expect(temporaryIds(tree, "v")).toEqual(["x", "a"]);
    expect(pinnedIds(tree)).toEqual(["p", "f-1", "q"]);
  });

  it("takes a deleted folder away, and shows it again when its delete was undone behind it", () => {
    const folder = read.folders[0]!;
    const empty = { ...read, tabs: read.tabs.filter((held) => held.id !== "in") };
    expect(fold([{ kind: "deleteFolder", id: "f-1" }], empty).folders).toEqual([]);
    const undone = fold([{ kind: "deleteFolder", id: "f-1" }, { kind: "newFolder", id: "f-1", workspace: "w", body: { id: "f-1", name: "Course" }, folder }, { kind: "folder", id: "f-1", body: { order: 1 } }], empty);
    expect(pinnedIds(undone)).toEqual(["p", "f-1", "q"]);
  });

  it("skips a change whose tab, folder or workspace has gone from the tree, and gives back the tree it was given", () => {
    const gone: OutboxOp[] = [
      { kind: "patch", id: "nope", body: { pinned: true, after: "" } },
      { kind: "patch", id: "a", body: { pinned: true, after: "", folder_id: "f-gone" } },
      { kind: "move", id: "nope", body: { workspace_id: "v", pinned: false } },
      { kind: "move", id: "a", body: { workspace_id: "w-gone", pinned: false } },
      { kind: "folder", id: "f-gone", body: { name: "x" } },
      { kind: "deleteFolder", id: "f-gone" },
      { kind: "workspace", id: "w-gone", body: { name: "x" } },
      { kind: "delete", id: "nope" },
      { kind: "local", id: "nope", body: { url: "https://x.example/" } },
      { kind: "opened", id: "a" },
      { kind: "patch", id: "a", body: { view_state: {}, device: "d" } },
    ];
    expect(fold(gone)).toBe(read);
  });

  it("gives back the same tree when the tree already shows the change, so a change that has landed redraws nothing", () => {
    const ops: OutboxOp[] = [
      { kind: "patch", id: "b", body: { pinned: true, after: "p" } },
      { kind: "folder", id: "f-1", body: { name: "Biology", after: "" } },
      { kind: "workspace", id: "u", body: { name: "Uni", order: 0 } },
      { kind: "move", id: "a", body: { workspace_id: "v", pinned: false } },
      { kind: "patch", id: "p", body: { pinned_url: "https://p.example/deep" } },
      { kind: "local", id: "c", body: { url: "https://c.example/now", title: "Now" } },
    ];
    const once = fold(ops);
    expect(fold(ops, once)).toBe(once);
  });
});
