// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import type { Carried } from "../../../shared/interaction/drag";
import { TAB_SCHEME } from "../../../shared/lib/content/tabLink";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { fixtureAgentWorkspace, fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";
import { carriedFile } from "../file/fileDrag";
import { FULL_WORDS, ROOM_WORDS, viewDrop } from "./drop";
import type { Layout } from "./layout";
import { BED } from "./view";

const row = (...ids: string[]): Layout => ({ split: "row", sizes: ids.map(() => 1 / ids.length), children: ids.map((pane) => ({ pane })) });
const tab = (id: string, extra: Partial<NasWebTab> = {}) => fixtureTab(id, "w", 0, false, id, `https://${id}.example/`, extra);
const host = tab("h");
const view = tab("x", { kind: "composed", layout: row("a", "b") });
const tree: NasWebTree = {
  rev: 1,
  workspaces: [fixtureWorkspace("w", "W", 0), fixtureWorkspace("o", "O", 1), fixtureAgentWorkspace("g", "research-specialist", 0, true)],
  folders: [],
  tabs: [host, view, tab("a", { composed_in: "x" }), tab("b", { composed_in: "x" }), tab("t"), tab("n", { kind: "session" }), tab("far", { workspace_id: "o" }), tab("agent", { workspace_id: "g" })],
};
const box = { x: 0, y: 0, width: 1200, height: 800 };
const carried = (id: string): Carried => ({ kind: "tab", id, label: id });
const over = (what: Carried, on: NasWebTab, layout: Layout, x: number, y = 400, narrow = false) => viewDrop(tree, on, layout, box, what, x, y, narrow);
const single: Layout = { pane: "h" };

describe("viewDrop", () => {
  it("joins a tab on the side of the pane the pointer is on", () => {
    expect(over(carried("t"), host, single, 200)).toMatchObject({ kind: "join", incoming: "t", spot: { kind: "beside", at: "h", side: "left" }, layout: row("t", "h") });
    expect(over(carried("t"), host, single, 1000)).toMatchObject({ kind: "join", layout: row("h", "t") });
    expect(over(carried("t"), host, single, 600, 700)).toMatchObject({ kind: "join", spot: { side: "down" } });
  });

  it("gives the whole side at the outer edge of a view of several panes", () => {
    expect(over(carried("t"), view, row("a", "b"), 5)).toMatchObject({ kind: "join", spot: { kind: "edge", side: "left" } });
  });

  it("joins a tab carried as a link to it", () => {
    const link: Carried = { kind: "link", id: "l", label: "t", link: { label: "t", markdown: `[t](${TAB_SCHEME}t)` } };
    expect(over(link, host, single, 200)).toMatchObject({ kind: "join", incoming: "t" });
  });

  it("makes a file tab for a file, standing in the bed until it is there", () => {
    expect(over(carriedFile("/var/home/u/notes.md", false), host, single, 1000)).toMatchObject({ kind: "join", incoming: BED, joining: { make: { kind: "file", title: "notes.md" } } });
  });

  it("refuses a fifth pane in words", () => {
    const full = row("a", "b", "c", "d");
    expect(over(carried("t"), { ...view, layout: full }, full, 200)).toEqual({ kind: "refuse", words: FULL_WORDS });
  });

  it("rearranges a pane of the view that is carried within it", () => {
    expect(over(carried("a"), view, row("a", "b"), 1000)).toMatchObject({ kind: "arrange", pane: "a", layout: row("b", "a") });
  });

  it("says nothing would change for a pane let go over itself", () => {
    expect(over(carried("a"), view, row("a", "b"), 200)).toEqual({ kind: "stay" });
  });

  it("refuses a tab that cannot be a pane", () => {
    for (const id of ["n", "x", "h", "far", "agent"]) {
      expect(over(carried(id), host, single, 200)).toEqual({ kind: "refuse" });
    }
  });

  it("refuses when the window or the panes are too small", () => {
    expect(over(carried("t"), host, single, 200, 400, true)).toEqual({ kind: "refuse", words: ROOM_WORDS });
    expect(viewDrop(tree, host, single, { x: 0, y: 0, width: 400, height: 200 }, carried("t"), 50, 100, false)).toEqual({ kind: "refuse", words: ROOM_WORDS });
  });

  it("is none of the view's business for something that is no tab or file, or a point outside it", () => {
    expect(over({ kind: "folder", id: "f1", label: "f" }, host, single, 200)).toBeNull();
    expect(over(carried("unknown"), host, single, 200)).toBeNull();
    expect(over(carried("t"), host, single, 2000)).toBeNull();
  });
});
