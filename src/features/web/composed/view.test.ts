import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";
import { fits, type Layout } from "./layout";
import { BED, focusedPane, getView, hostOf, layoutOf, resetView, setFilled, setFocusedPane, setPending, setPreview, setRenaming, splitPlan, spotOf, subscribeView } from "./view";

const row = (...ids: string[]): Layout => ({ split: "row", sizes: ids.map(() => 1 / ids.length), children: ids.map((pane) => ({ pane })) });
const tab = (id: string, extra: Partial<NasWebTab> = {}) => fixtureTab(id, "w", 0, false, id, `https://${id}.example/`, extra);
const composed = (layout: Layout) => tab("x", { kind: "composed", layout });
const wide = { x: 0, y: 0, width: 1200, height: 800 };
const tall = { x: 0, y: 0, width: 700, height: 900 };
const always = () => true;

beforeEach(resetView);

describe("focused pane", () => {
  it("is the first pane until another is set, and falls back when the set one is gone", () => {
    const view = composed(row("a", "b"));
    expect(focusedPane(view)).toBe("a");
    setFocusedPane("x", "b");
    expect(focusedPane(view)).toBe("b");
    expect(focusedPane(composed(row("a", "c")))).toBe("a");
    expect(focusedPane(tab("plain"))).toBeNull();
  });

  it("tells subscribers only when it changes", () => {
    const heard = vi.fn();
    const stop = subscribeView(heard);
    setFocusedPane("x", "b");
    setFocusedPane("x", "b");
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    setFocusedPane("x", "a");
    expect(heard).toHaveBeenCalledTimes(1);
  });
});

describe("view state setters", () => {
  it("notify subscribers, stay quiet when nothing was held, and are all cleared by a reset", () => {
    const heard = vi.fn();
    const stop = subscribeView(heard);
    setPending(null);
    setPreview(null);
    setRenaming(null);
    expect(heard).not.toHaveBeenCalled();
    setPending({ host: "x", beside: "a", side: "right" });
    setPreview({ host: "x", layout: null, refuse: "no" });
    setFilled("x", "a");
    setRenaming("x");
    expect(heard).toHaveBeenCalledTimes(4);
    expect(getView().filled.get("x")).toBe("a");
    expect(getView().renaming).toBe("x");
    resetView();
    expect(getView()).toMatchObject({ pending: null, preview: null, renaming: null });
    expect(getView().filled.size + getView().focused.size).toBe(0);
    stop();
  });

  it("gives the view back to every pane when the filled one is cleared", () => {
    setFilled("x", "a");
    setFilled("x", null);
    expect(getView().filled.has("x")).toBe(false);
  });
});

describe("splitPlan", () => {
  it("opens to the right of a pane at least as wide as tall and below a taller one", () => {
    expect(splitPlan(tab("a"), "a", null, wide, always)).toEqual({ host: "a", beside: "a", side: "right" });
    expect(splitPlan(tab("a"), "a", null, { ...wide, width: 800 }, always)).toMatchObject({ side: "right" });
    expect(splitPlan(tab("a"), "a", null, tall, always)).toMatchObject({ side: "down" });
  });

  it("tries the other direction when no side was named and the first does not fit", () => {
    const onlyStacked = (layout: Layout) => "split" in layout && layout.split === "column";
    expect(splitPlan(tab("a"), "a", null, wide, onlyStacked)).toMatchObject({ side: "down" });
    expect(splitPlan(tab("a"), "a", "right", wide, onlyStacked)).toBe("No room for another pane here");
  });

  it("refuses a view of four panes and one with no room", () => {
    expect(splitPlan(composed(row("a", "b", "c", "d")), "a", null, wide, always)).toBe("Four panes is the most");
    const small = { x: 0, y: 0, width: 500, height: 250 };
    expect(splitPlan(tab("a"), "a", null, small, (layout) => fits(layout, small))).toBe("No room for another pane here");
  });

  it("starts from the first pane when the one named is not in the view", () => {
    expect(splitPlan(composed(row("a", "b")), "gone", "left", wide, always)).toEqual({ host: "x", beside: "a", side: "left" });
    expect(BED).not.toBe("a");
  });

  it("turns a pending pane into the spot beside its pane", () => {
    expect(spotOf({ host: "x", beside: "a", side: "up" })).toEqual({ kind: "beside", at: "a", side: "up" });
  });
});

describe("hostOf and layoutOf", () => {
  const view = composed(row("a", "b"));
  const pane = tab("a", { composed_in: "x" });
  const held: NasWebTree = { rev: 1, workspaces: [fixtureWorkspace("w", "W", 0)], folders: [], tabs: [view, pane, tab("z")] };

  it("shows a pane in its composed tab and any other tab in itself", () => {
    expect(hostOf(held, pane)).toBe(view);
    expect(hostOf(held, held.tabs[2]!).id).toBe("z");
    expect(hostOf(held, tab("orphan", { composed_in: "nowhere" })).id).toBe("orphan");
  });

  it("is a composed tab's own arrangement and one pane for any other tab", () => {
    expect(layoutOf(view)).toEqual(row("a", "b"));
    expect(layoutOf(tab("z"))).toEqual({ pane: "z" });
  });
});
