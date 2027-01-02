import { describe, expect, it } from "vitest";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { loadedTabs, type LoadedHere } from "./loaded";

const tab = (id: string, fields: Partial<NasWebTab>): NasWebTab => ({ id, workspace_id: "w", kind: "web", where: "box", state: "live", ...fields }) as NasWebTab;
const tree = {
  rev: 1,
  workspaces: [],
  folders: [],
  tabs: [
    tab("box-open", {}),
    tab("box-other", {}),
    tab("local-lit", { where: "local" }),
    tab("local-dim", { where: "local" }),
    tab("file-open", { kind: "file", where: "local" }),
    tab("file-hidden", { kind: "file", where: "local" }),
    tab("file-elsewhere", { kind: "file", where: "local" }),
    tab("term-running", { kind: "terminal" }),
    tab("term-hidden", { kind: "terminal" }),
    tab("term-gone", { kind: "terminal", state: "gone" }),
  ],
} as unknown as NasWebTree;
const here = (open: string | null): LoadedHere => ({
  open: () => open,
  lit: (id) => id === "local-lit",
  placed: (id) => id === "file-open" || id === "file-hidden",
  hidden: (id) => id === "file-hidden" || id === "term-hidden",
});

describe("the tabs this device has loaded", () => {
  it("are the one on screen, the pages running here, the files open here and the running terminals, less what is hidden here", () => {
    expect(loadedTabs(tree, here("box-open"))).toEqual(["box-open", "file-open", "local-lit", "term-running"]);
  });

  it("do not count a box page that is not on screen, and count the tab on screen before the box has listed it", () => {
    expect(loadedTabs(tree, here(null))).toEqual(["file-open", "local-lit", "term-running"]);
    expect(loadedTabs(tree, here("t-new"))).toContain("t-new");
    expect(loadedTabs(null, here("t-new"))).toEqual(["t-new"]);
  });

  it("count every pane of the composed tab on screen, and a pane of one that is not only as its own kind", () => {
    const composed = { ...tree, tabs: [...tree.tabs, tab("c-1", { kind: "composed" as never }), tab("pane-box", { composed_in: "c-1" }), tab("pane-term", { kind: "terminal", composed_in: "c-1" })] } as NasWebTree;
    expect(loadedTabs(composed, here("c-1"))).toEqual(["c-1", "file-open", "local-lit", "pane-box", "pane-term", "term-running"]);
    expect(loadedTabs(composed, here(null))).toEqual(["file-open", "local-lit", "pane-term", "term-running"]);
  });
});
