import { describe, expect, it } from "vitest";

import {
  EDGE_PX,
  MAX_PANES,
  MIN_PANE,
  MIN_SHARE,
  SEAM,
  defaultSide,
  dividersOf,
  fits,
  hasLeaf,
  layoutFor,
  layoutProblem,
  leavesOf,
  moveLeaf,
  neighbour,
  normalize,
  plannedDrop,
  rectsOf,
  removeLeaf,
  replaceLeaf,
  resized,
  resizedWithin,
  sameLayout,
  sharesAt,
  snapped,
  splitLeaf,
  splitRoot,
  spotAt,
  swapLeaves,
  type Layout,
} from "./layout";

const p = (pane: string): Layout => ({ pane });
const row = (sizes: number[], ...children: Layout[]): Layout => ({ split: "row", sizes, children });
const column = (sizes: number[], ...children: Layout[]): Layout => ({ split: "column", sizes, children });
const same = (actual: Layout | null, expected: Layout) => {
  expect(actual).not.toBeNull();
  expect(sameLayout(actual!, expected, 1e-4), JSON.stringify(actual)).toBe(true);
};

const example = row([0.58, 0.42], p("file"), column([0.5, 0.5], p("docs"), p("term")));
const box = { x: 0, y: 0, width: 1000, height: 600 };

describe("constants", () => {
  it("holds the shared limits", () => {
    expect([MAX_PANES, MIN_SHARE, SEAM, EDGE_PX]).toEqual([4, 0.08, 6, 30]);
    expect(MIN_PANE).toEqual({ width: 280, height: 160 });
  });
});

describe("leaves", () => {
  it("reads depth-first", () => {
    expect(leavesOf(example)).toEqual(["file", "docs", "term"]);
    expect(hasLeaf(example, "term")).toBe(true);
    expect(hasLeaf(example, "nope")).toBe(false);
  });
});

describe("normalize", () => {
  it("merges same-direction nests, drops one-child splits and sums to exactly 1, without mutating", () => {
    const raw = row([0.5, 0.5], row([0.4, 0.6], p("a"), p("b")), column([1], p("c")));
    const before = JSON.stringify(raw);
    const out = normalize(raw);
    same(out, row([0.2, 0.3, 0.5], p("a"), p("b"), p("c")));
    expect("split" in out && out.sizes.reduce((s, v) => s + v, 0)).toBe(1);
    expect(JSON.stringify(raw)).toBe(before);
    expect(normalize(out)).toEqual(out);
  });
});

describe("layoutProblem", () => {
  it("accepts the contract example", () => {
    expect(layoutProblem(example)).toBeNull();
    expect(layoutProblem(example, ["term", "file", "docs"])).toBeNull();
  });

  it("names what is wrong", () => {
    expect(layoutProblem(p("a"))).toBe("a layout has two to four panes");
    expect(layoutProblem(row([0.2, 0.2, 0.2, 0.2, 0.2], p("a"), p("b"), p("c"), p("d"), p("e")))).toBe("a layout has two to four panes");
    expect(layoutProblem(row([0.5, 0.5], p("a"), p("a")))).toBe("a pane is in the layout twice");
    expect(layoutProblem(row([1], p("a"), p("b")))).toBe("a split has one size for each child");
    expect(layoutProblem(row([1], p("a")))).toBe("a split has at least two children");
    expect(layoutProblem(row([0.95, 0.05], p("a"), p("b")))).toBe("no pane takes less than 0.08 of its split");
    expect(layoutProblem(row([0.5, 0.4], p("a"), p("b")))).toBe("the sizes of a split sum to 1");
    expect(layoutProblem(row([1, 0], p("a"), p("b")))).toBe("sizes are fractions above 0");
    expect(layoutProblem(row([0.5, 0.5], p("a"), p("")))).toBe("a pane has no tab id");
    expect(layoutProblem(example, ["file", "docs"])).toBe("the layout's panes are not the composed tab's panes");
  });

  it("checks shares after merging nests and takes a sum within the slack", () => {
    expect(layoutProblem(row([0.1, 0.9], row([0.5, 0.5], p("a"), p("b")), p("c")))).toBe("no pane takes less than 0.08 of its split");
    expect(layoutProblem(row([0.5, 0.5005], p("a"), p("b")))).toBeNull();
  });
});

describe("splitLeaf and splitRoot", () => {
  it("builds the contract example from one tab", () => {
    const two = splitLeaf(p("file"), "file", "docs", "right");
    same(two, row([0.5, 0.5], p("file"), p("docs")));
    same(splitLeaf(two, "docs", "term", "down"), row([0.5, 0.5], p("file"), column([0.5, 0.5], p("docs"), p("term"))));
  });

  it("gives a joining pane an equal share and keeps the others' proportions", () => {
    const two = row([0.6, 0.4], p("a"), p("b"));
    same(splitLeaf(two, "b", "c", "right"), row([0.4, 0.2667, 0.3333], p("a"), p("b"), p("c")));
    same(splitLeaf(two, "b", "c", "left"), row([0.4, 0.3333, 0.2667], p("a"), p("c"), p("b")));
    same(splitRoot(two, "c", "left"), row([0.3333, 0.4, 0.2667], p("c"), p("a"), p("b")));
  });

  it("splits the whole view in halves across the root's direction", () => {
    same(splitRoot(example, "x", "down"), column([0.5, 0.5], example, p("x")));
    same(splitLeaf(example, "nope", "x", "up"), column([0.5, 0.5], p("x"), example));
    same(splitLeaf(p("a"), "a", "b", "up"), column([0.5, 0.5], p("b"), p("a")));
  });

  it("never leaves a share under the least, as the box does", () => {
    const out = splitLeaf(row([0.9, 0.1], p("a"), p("b")), "b", "c", "right");
    expect(layoutProblem(out)).toBeNull();
    expect("split" in out && out.sizes[1]).toBeCloseTo(MIN_SHARE);
  });
});

describe("removeLeaf", () => {
  it("gives the share to the siblings in proportion", () => {
    same(removeLeaf(row([0.5, 0.3, 0.2], p("a"), p("b"), p("c")), "a"), row([0.6, 0.4], p("b"), p("c")));
  });

  it("collapses a split of one and flattens into a grandparent of the same direction", () => {
    const tree = row([0.5, 0.5], p("a"), column([0.5, 0.5], row([0.4, 0.6], p("b"), p("c")), p("d")));
    same(removeLeaf(tree, "d"), row([0.5, 0.2, 0.3], p("a"), p("b"), p("c")));
    same(removeLeaf(example, "term"), row([0.58, 0.42], p("file"), p("docs")));
  });

  it("is null for the only leaf and the same layout for an absent one", () => {
    expect(removeLeaf(p("a"), "a")).toBeNull();
    expect(removeLeaf(example, "nope")).toBe(example);
  });
});

describe("swap, move and replace", () => {
  it("swaps places and keeps sizes", () => {
    same(swapLeaves(example, "file", "term"), row([0.58, 0.42], p("term"), column([0.5, 0.5], p("docs"), p("file"))));
    expect(swapLeaves(example, "file", "nope")).toBe(example);
  });

  it("moves beside a pane or the whole view", () => {
    same(moveLeaf(example, "term", "file", "left"), row([0.333333, 0.386667, 0.28], p("term"), p("file"), p("docs")));
    same(moveLeaf(example, "file", null, "down"), column([0.333333, 0.333333, 0.333334], p("docs"), p("term"), p("file")));
    expect(moveLeaf(example, "nope", "file", "left")).toBe(example);
    expect(moveLeaf(example, "file", "file", "left")).toBe(example);
    const alone = p("a");
    expect(moveLeaf(alone, "a", null, "left")).toBe(alone);
  });

  it("replaces a leaf", () => {
    expect(leavesOf(replaceLeaf(example, "docs", "mail"))).toEqual(["file", "mail", "term"]);
    expect(replaceLeaf(example, "nope", "mail")).toBe(example);
  });
});

describe("sameLayout", () => {
  it("allows sizes within the tolerance only", () => {
    const a = row([0.5, 0.5], p("a"), p("b"));
    expect(sameLayout(a, row([0.504, 0.496], p("a"), p("b")))).toBe(true);
    expect(sameLayout(a, row([0.51, 0.49], p("a"), p("b")))).toBe(false);
    expect(sameLayout(a, row([0.51, 0.49], p("a"), p("b")), 0.02)).toBe(true);
    expect(sameLayout(a, column([0.5, 0.5], p("a"), p("b")))).toBe(false);
    expect(sameLayout(a, p("a"))).toBe(false);
  });
});

describe("geometry", () => {
  it("takes the seams out before the shares and fills the box exactly", () => {
    const rects = rectsOf(example, box);
    const file = rects.get("file")!;
    const docs = rects.get("docs")!;
    const term = rects.get("term")!;
    expect(file.width).toBeCloseTo((1000 - SEAM) * 0.58);
    expect(file.width + SEAM + docs.width).toBe(1000);
    expect(docs.height + SEAM + term.height).toBe(600);
    expect(term.y + term.height).toBe(600);
  });

  it("describes each divider", () => {
    const [outer, inner] = dividersOf(example, box).sort((a, b) => a.path.length - b.path.length);
    expect(outer).toMatchObject({ path: [], index: 0, direction: "row", span: 1000 - SEAM, from: 0 });
    expect(outer!.rect).toEqual({ x: (1000 - SEAM) * 0.58, y: 0, width: SEAM, height: 600 });
    expect(inner).toMatchObject({ path: [1], index: 0, direction: "column", span: 600 - SEAM, from: 0 });
    expect(inner!.rect.y).toBeCloseTo((600 - SEAM) / 2);
  });

  it("knows whether every pane gets its least size", () => {
    expect(fits(example, box)).toBe(true);
    expect(fits(example, { ...box, height: 300 })).toBe(false);
    expect(fits(example, { ...box, height: 300 }, SEAM, { width: 100, height: 100 })).toBe(true);
  });

  it("picks the default side from the pane's shape", () => {
    expect(defaultSide(p("a"), "a", box)).toBe("right");
    expect(defaultSide(example, "file", box)).toBe("down");
    expect(defaultSide(example, "docs", box)).toBe("right");
  });
});

describe("resized and sharesAt", () => {
  const three = row([0.5, 0.3, 0.2], p("a"), p("b"), p("c"));

  it("moves one divider, keeping the pair's sum", () => {
    same(resized(three, [], 1, 0.35), row([0.5, 0.35, 0.15], p("a"), p("b"), p("c")));
    const inner = resized(example, [1], 0, 0.7);
    expect(sharesAt(inner, [1], 0).share).toBeCloseTo(0.7);
    expect(sharesAt(inner, [1], 0).pair).toBeCloseTo(1);
    expect(sharesAt(inner, [], 0).share).toBe(0.58);
  });

  it("holds both children to the least", () => {
    expect(sharesAt(resized(three, [], 1, 0.9), [], 1).share).toBeCloseTo(0.42);
    expect(sharesAt(resized(three, [], 1, 0), [], 1).share).toBeCloseTo(MIN_SHARE);
    expect(sharesAt(resized(three, [], 1, 0, 0.2), [], 1).share).toBeCloseTo(0.2);
    expect(sharesAt(resized(three, [], 1, 0, 0.4), [], 1).share).toBeCloseTo(0.25);
  });

  it("ignores a divider that is not there", () => {
    expect(resized(three, [0], 0, 0.5)).toBe(three);
    expect(resized(three, [], 2, 0.5)).toBe(three);
    expect(sharesAt(three, [4], 0)).toEqual({ share: 0, pair: 0 });
  });
});

describe("neighbour", () => {
  const uneven = row([0.5, 0.5], p("file"), column([0.3, 0.7], p("docs"), p("term")));

  it("goes to the pane sharing the most edge", () => {
    expect(neighbour(uneven, "term", "left")).toBe("file");
    expect(neighbour(uneven, "file", "right")).toBe("term");
    expect(neighbour(uneven, "docs", "down")).toBe("term");
    expect(neighbour(uneven, "term", "up")).toBe("docs");
  });

  it("breaks an even tie by reading order and is null off the edge", () => {
    expect(neighbour(example, "file", "right")).toBe("docs");
    expect(neighbour(example, "file", "left")).toBeNull();
    expect(neighbour(example, "nope", "left")).toBeNull();
  });

  it("prefers the nearest of equal edges", () => {
    expect(neighbour(row([0.4, 0.3, 0.3], p("a"), p("b"), p("c")), "a", "right")).toBe("b");
  });
});

describe("drops", () => {
  const two = row([0.5, 0.5], p("a"), p("b"));

  it("reads quarters, halves, seams and the outer edge", () => {
    expect(spotAt(two, box, 100, 300)).toEqual({ kind: "beside", at: "a", side: "left" });
    expect(spotAt(two, box, 400, 300)).toEqual({ kind: "beside", at: "a", side: "right" });
    expect(spotAt(two, box, 700, 100)).toEqual({ kind: "beside", at: "b", side: "up" });
    expect(spotAt(two, box, 700, 500)).toEqual({ kind: "beside", at: "b", side: "down" });
    expect(spotAt(two, box, 497, 300)).toEqual({ kind: "beside", at: "a", side: "right" });
    expect(spotAt(two, box, 10, 300)).toEqual({ kind: "edge", side: "left" });
    expect(spotAt(two, box, 500, 590)).toEqual({ kind: "edge", side: "down" });
    expect(spotAt(two, box, 1001, 300)).toBeNull();
    expect(spotAt(p("a"), box, 10, 300)).toEqual({ kind: "beside", at: "a", side: "left" });
  });

  it("places the incoming pane, moving it when it is already there", () => {
    same(layoutFor(two, "c", { kind: "beside", at: "b", side: "down" }), row([0.5, 0.5], p("a"), column([0.5, 0.5], p("b"), p("c"))));
    same(layoutFor(two, "b", { kind: "beside", at: "a", side: "left" }), row([0.5, 0.5], p("b"), p("a")));
    same(layoutFor(two, "c", { kind: "edge", side: "right" }), row([0.333333, 0.333333, 0.333334], p("a"), p("b"), p("c")));
    expect(layoutFor(two, "a", { kind: "beside", at: "a", side: "up" })).toBe(two);
  });

  it("refuses a fifth pane but moves one of four", () => {
    const four = row([0.25, 0.25, 0.25, 0.25], p("a"), p("b"), p("c"), p("d"));
    expect(layoutFor(four, "e", { kind: "edge", side: "left" })).toBeNull();
    expect(leavesOf(layoutFor(four, "d", { kind: "edge", side: "left" })!)).toEqual(["d", "a", "b", "c"]);
  });

  it("falls back from a stack that does not fit to the side", () => {
    const short = { ...box, height: 300 };
    const spot = { kind: "beside", at: "a", side: "down" } as const;
    const planned = plannedDrop(p("a"), "b", spot, short, "left");
    expect(planned?.spot).toEqual({ kind: "beside", at: "a", side: "left" });
    same(planned!.layout, row([0.5, 0.5], p("b"), p("a")));
    expect(plannedDrop(p("a"), "b", spot, box, "left")?.spot).toBe(spot);
    expect(plannedDrop(p("a"), "b", spot, { ...short, width: 400 }, "left")).toBeNull();
    expect(plannedDrop(p("a"), "b", { kind: "edge", side: "down" }, short, "left")).toBeNull();
    expect(plannedDrop(p("a"), "b", spot, short, "left", SEAM, { width: 100, height: 100 })?.spot).toBe(spot);
  });
});

describe("snapped", () => {
  it("catches halves and thirds of the pair and the pinned share within reach", () => {
    expect(snapped(0.405, 0.8, 1000)).toEqual({ share: 0.4, snapped: true });
    expect(snapped(0.27, 0.8, 1000)).toEqual({ share: 0.8 / 3, snapped: true });
    expect(snapped(0.53, 0.8, 1000)).toEqual({ share: 1.6 / 3, snapped: true });
    expect(snapped(0.615, 1, 1000, 0.62)).toEqual({ share: 0.62, snapped: true });
    expect(snapped(0.45, 1, 1000)).toEqual({ share: 0.45, snapped: false });
    expect(snapped(0.45, 1, 1000, undefined, 60)).toEqual({ share: 0.5, snapped: true });
  });
});

describe("resizedWithin", () => {
  const pair = row([0.5, 0.5], p("a"), p("b"));
  const box = { x: 0, y: 0, width: 729, height: 600 };

  it("stops a divider where a pane would go under the least width", () => {
    const layout = resizedWithin(pair, [], 0, 0.1, box);
    const a = rectsOf(layout, box).get("a");
    expect(fits(layout, box)).toBe(true);
    expect(a?.width).toBeGreaterThanOrEqual(MIN_PANE.width);
    expect(a?.width).toBeLessThan(MIN_PANE.width + 2);
  });

  it("moves freely where the panes keep their room", () => {
    expect(sharesAt(resizedWithin(pair, [], 0, 0.45, box), [], 0).share).toBeCloseTo(0.45);
  });
});
