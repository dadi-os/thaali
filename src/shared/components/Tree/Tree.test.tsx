// @vitest-environment happy-dom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Tree, guidesOf, treeKey, treeRows, type TreeNode, type TreeRowData } from ".";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const nodes: TreeNode[] = [
  { id: "a", label: "alpha", trailing: "3", children: [{ id: "a/x", label: "x", children: [{ id: "a/x/1", label: "deep" }] }, { id: "a/y", label: "y" }] },
  { id: "b", label: "beta" },
];

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function Open({ onActivate = () => undefined, extra = [] as TreeRowData[] }) {
  const [open, setOpen] = useState<string[]>(["a"]);
  return <Tree label="T" rows={[...treeRows(nodes, (id) => open.includes(id)), ...extra]} onActivate={onActivate} onToggle={(id, on) => setOpen((now) => (on ? [...now, id] : now.filter((p) => p !== id)))} />;
}
const press = (el: Element, key: string) => act(() => void el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));
const items = () => [...host.querySelectorAll<HTMLElement>("[role=treeitem]")];

describe("treeRows and guidesOf", () => {
  it("lists open nodes' children only and marks the last sibling at each level", () => {
    const rows = treeRows(nodes, (id) => id === "a" || id === "a/x");
    expect(rows.map((r) => `${r.depth}${r.id}`)).toEqual(["0a", "1a/x", "2a/x/1", "1a/y", "0b"]);
    const guides = guidesOf(rows);
    expect(guides[2]!.ends).toEqual([false, false, true]);
    expect(guides[3]!.ends).toEqual([false, true]);
    expect(guides[0]!.parent).toBe(true);
    expect(guides[4]!.ends).toEqual([true]);
  });
});

describe("treeKey", () => {
  const rows = treeRows(nodes, (id) => id === "a");
  it("moves, opens, closes, steps in and out, activates, types ahead", () => {
    expect(treeKey(rows, 0, "ArrowDown")).toEqual({ index: 1 });
    expect(treeKey(rows, 0, "ArrowLeft")).toEqual({ index: 0, toggle: { id: "a", open: false } });
    expect(treeKey(rows, 0, "ArrowRight")).toEqual({ index: 1 });
    expect(treeKey(rows, 2, "ArrowLeft")).toEqual({ index: 0 });
    expect(treeKey(rows, 1, "ArrowRight")).toEqual({ index: 1, toggle: { id: "a/x", open: true } });
    expect(treeKey(rows, 1, "Enter")).toEqual({ index: 1, activate: true });
    expect(treeKey(rows, 0, "End")).toEqual({ index: 3 });
    expect(treeKey(rows, 0, "b", "b")).toEqual({ index: 3 });
    expect(treeKey([], 0, "ArrowDown")).toBeNull();
  });
});

describe("Tree", () => {
  it("has tree roles, levels, expanded state and a trailing slot", async () => {
    await act(async () => root.render(<Open />));
    const tree = host.querySelector("[role=tree]")!;
    expect(tree.getAttribute("aria-label")).toBe("T");
    expect(items().map((el) => el.getAttribute("aria-level"))).toEqual(["1", "2", "2", "1"]);
    expect(items()[0]!.getAttribute("aria-expanded")).toBe("true");
    expect(items()[3]!.getAttribute("aria-expanded")).toBeNull();
    expect(items()[0]!.textContent).toContain("3");
  });

  it("draws an elbow into each nested row and a guide through siblings that continue", async () => {
    await act(async () => root.render(<Open />));
    expect(items()[1]!.querySelectorAll(".tree-elbow").length).toBe(1);
    expect(items()[1]!.querySelectorAll(".tree-guide").length).toBe(1); // continues to y
    expect(items()[2]!.querySelectorAll(".tree-guide").length).toBe(0); // the last child
    expect(items()[3]!.querySelectorAll(".tree-elbow").length).toBe(0);
  });

  it("opens and closes with the keys, and activates with Enter", async () => {
    const onActivate = vi.fn();
    await act(async () => root.render(<Open onActivate={onActivate} />));
    const tree = host.querySelector<HTMLElement>("[role=tree]")!;
    await press(tree, "ArrowLeft");
    expect(items().length).toBe(2);
    await press(tree, "ArrowRight");
    expect(items().length).toBe(4);
    await press(tree, "ArrowDown");
    await press(tree, "Enter");
    expect(onActivate.mock.calls[0]![0]).toBe("a/x");
    expect(tree.getAttribute("aria-activedescendant")).toBe(items()[1]!.id);
  });

  it("clicking the chevron toggles without activating", async () => {
    const onActivate = vi.fn();
    await act(async () => root.render(<Open onActivate={onActivate} />));
    await act(async () => void items()[0]!.querySelector<HTMLElement>("[aria-hidden]")!.click());
    expect(items().length).toBe(2);
    expect(onActivate).not.toHaveBeenCalled();
  });

  it("shows loading, empty and error rows nested, and retries", async () => {
    const retry = vi.fn();
    const extra: TreeRowData[] = [{ id: "l", depth: 1, kind: "loading" }, { id: "e", depth: 1, kind: "empty" }, { id: "r", depth: 1, kind: "error", onRetry: retry }];
    await act(async () => root.render(<Open extra={extra} />));
    expect(host.textContent).toContain("Listing…");
    expect(host.textContent).toContain("Empty");
    await act(async () => void [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Retry"))!.click());
    expect(retry).toHaveBeenCalled();
  });

  it("renders lazily loaded children as they arrive", async () => {
    const lazy = (children?: TreeNode[]): TreeNode[] => [{ id: "f", label: "folder", children }];
    await act(async () => root.render(<Tree label="L" rows={treeRows(lazy(), () => true)} />));
    expect(items().length).toBe(1);
    await act(async () => root.render(<Tree label="L" rows={treeRows(lazy([{ id: "f/c", label: "child" }]), () => true)} />));
    expect(items().map((el) => el.textContent)).toEqual(["folder", "child"]);
  });
});

describe("Tree inside a list that owns the keyboard", () => {
  it("draws listitem stops, toggles on Left and Right, and indents a caller's own rows under their parent", async () => {
    const onToggle = vi.fn();
    const rows: TreeRowData[] = [
      { id: "f", depth: 0, label: "folder", expandable: true, open: true },
      { id: "t", depth: 1, kind: "row", body: <button>tab</button> },
    ];
    await act(async () => root.render(<Tree label="R" semantics="rows" chevrons={false} rows={rows} onToggle={onToggle} />));
    expect(host.querySelector("[role=tree]")).toBeNull();
    const row = host.querySelector<HTMLElement>("[role=listitem]")!;
    expect(row.getAttribute("data-nav")).toBe("");
    expect(host.querySelectorAll(".tree-elbow").length).toBe(1);
    await press(row, "ArrowLeft");
    expect(onToggle).toHaveBeenCalledWith("f", false);
  });
});
