import { describe, expect, it } from "vitest";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { placeFileTab } from "./open";

const tab = (id: string, workspace: string, path: string, folder?: string) => ({ id, workspace_id: workspace, kind: "file", path, pinned: false, order: 0, folder_id: folder }) as unknown as NasWebTab;
const tree = {
  rev: 1,
  workspaces: [{ id: "w-1", name: "A", order: 0 }],
  folders: [{ id: "f-00000001", workspace_id: "w-1", name: "dadi", order: 0 }],
  tabs: [tab("t-1", "w-1", "file:///var/home/ankur/a.md"), tab("t-2", "w-2", "file:///var/home/ankur/b.md"), tab("t-3", "w-1", "file:///var/home/ankur/c.md", "f-00000001")],
} as unknown as NasWebTree;

describe("placeFileTab", () => {
  it("focuses the tab of this workspace that already shows the path", () => {
    expect(placeFileTab(tree, "w-1", { path: "/var/home/ankur/a.md", folder: false }, null)).toMatchObject({ tab: { id: "t-1" } });
  });
  it("does not reuse another workspace's tab or a file tab for a folder of the same path", () => {
    expect(placeFileTab(tree, "w-1", { path: "/var/home/ankur/b.md", folder: false }, null)).toEqual({ tab: null, folder: null });
    expect(placeFileTab(tree, "w-1", { path: "/var/home/ankur/a.md", folder: true }, null)).toEqual({ tab: null, folder: null });
  });
  it("makes the new tab beside the tab it was opened from: in its folder, or at the root", () => {
    expect(placeFileTab(tree, "w-1", { path: "/var/home/ankur/x.ts", folder: false }, "t-3")).toEqual({ tab: null, folder: "f-00000001" });
    expect(placeFileTab(tree, "w-1", { path: "/var/home/ankur/x.ts", folder: false }, "t-1")).toEqual({ tab: null, folder: null });
    expect(placeFileTab(tree, "w-1", { path: "/var/home/ankur/x.ts", folder: false }, "t-2")).toEqual({ tab: null, folder: null });
  });
});
