import { describe, expect, it } from "vitest";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { placeFileTab } from "./open";

const tab = (id: string, workspace: string, path: string) => ({ id, workspace_id: workspace, kind: "file", path, pinned: false, order: 0 }) as unknown as NasWebTab;
const tree = {
  rev: 1,
  workspaces: [{ id: "w-1", name: "A", order: 0 }],
  folders: [
    { id: "f-00000001", workspace_id: "w-1", name: "dadi", order: 0, path: "file:///var/home/dadi/projects" },
    { id: "f-00000002", workspace_id: "w-1", name: "thaali", order: 1, path: "/var/home/dadi/projects/thaali" },
  ],
  tabs: [tab("t-1", "w-1", "file:///var/home/dadi/a.md"), tab("t-2", "w-2", "file:///var/home/dadi/b.md")],
} as unknown as NasWebTree;

describe("placeFileTab", () => {
  it("focuses the tab of this workspace that already shows the path", () => {
    expect(placeFileTab(tree, "w-1", { path: "/var/home/dadi/a.md", folder: false })).toMatchObject({ tab: { id: "t-1" } });
  });
  it("does not reuse another workspace's tab or a file tab for a folder of the same path", () => {
    expect(placeFileTab(tree, "w-1", { path: "/var/home/dadi/b.md", folder: false })).toEqual({ tab: null, folder: null });
    expect(placeFileTab(tree, "w-1", { path: "/var/home/dadi/a.md", folder: true })).toEqual({ tab: null, folder: null });
  });
  it("makes the new tab in the deepest folder bound to a containing path", () => {
    expect(placeFileTab(tree, "w-1", { path: "/var/home/dadi/projects/thaali/src/x.ts", folder: false })).toEqual({ tab: null, folder: "f-00000002" });
    expect(placeFileTab(tree, "w-1", { path: "/var/home/dadi/projects/other.md", folder: false })).toEqual({ tab: null, folder: "f-00000001" });
  });
});
