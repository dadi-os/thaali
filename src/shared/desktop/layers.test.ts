// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { overlaps, routeLayer } from "./layers";

const page = { x: 240, y: 90, width: 800, height: 600 };

describe("layer routing", () => {
  it("draws a layer over the page in an overlay view", () => {
    expect(routeLayer({ x: 700, y: 100, width: 340, height: 60 }, [page], true)).toBe("overlay");
  });

  it("keeps a layer clear of the page in the DOM", () => {
    expect(routeLayer({ x: 20, y: 100, width: 200, height: 60 }, [page], true)).toBe("dom");
    expect(routeLayer({ x: 300, y: 10, width: 200, height: 60 }, [page], true)).toBe("dom");
  });

  it("keeps everything in the DOM while no page is shown or no overlay can be drawn", () => {
    expect(routeLayer({ x: 700, y: 100, width: 340, height: 60 }, [], true)).toBe("dom");
    expect(routeLayer({ x: 700, y: 100, width: 340, height: 60 }, [page], false)).toBe("dom");
  });

  it("treats touching edges as not overlapping", () => {
    expect(overlaps({ x: 0, y: 0, width: 10, height: 10 }, { x: 10, y: 0, width: 10, height: 10 })).toBe(false);
  });
});

import { coversPage } from "./layers";

describe("what covers the page", () => {
  const fake = (rect: { left: number; top: number; width: number; height: number }) => {
    const el = document.createElement("div");
    el.getBoundingClientRect = () => ({ ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height, x: rect.left, y: rect.top, toJSON: () => ({}) });
    return el;
  };

  it("finds a portal in the body over the page, whatever drew it", () => {
    document.body.innerHTML = '<div id="root"></div>';
    document.body.append(fake({ left: 300, top: 120, width: 220, height: 80 }));
    expect(coversPage(document, document.body, page)).toBe(true);
  });

  it("finds a marked layer inside the app, and ignores one clear of the page", () => {
    document.body.innerHTML = '<div id="root"></div>';
    const root = document.getElementById("root")!;
    const near = fake({ left: 10, top: 10, width: 100, height: 100 });
    near.setAttribute("role", "menu");
    root.append(near);
    expect(coversPage(document, document.body, page)).toBe(false);
    const over = fake({ left: 500, top: 200, width: 100, height: 100 });
    over.setAttribute("role", "dialog");
    root.append(over);
    expect(coversPage(document, document.body, page)).toBe(true);
  });

  it("ignores what the pointer passes through, unless it is marked as drawn over the page", () => {
    document.body.innerHTML = '<div id="root"></div>';
    const carry = fake({ left: 300, top: 120, width: 220, height: 30 });
    carry.style.pointerEvents = "none";
    document.body.append(carry);
    expect(coversPage(document, document.body, page)).toBe(false);
    carry.setAttribute("data-page-cover", "");
    expect(coversPage(document, document.body, page)).toBe(true);
  });

  it("is never covered while no page is shown", () => {
    document.body.innerHTML = "";
    document.body.append(fake({ left: 300, top: 120, width: 220, height: 80 }));
    expect(coversPage(document, document.body, null)).toBe(false);
  });
});

import { checkCovered, setPageLayer, subscribeCovered } from "./layers";

describe("a steady page does not flip", () => {
  it("tells listeners once for a change and never again while nothing changes", () => {
    document.body.innerHTML = '<div id="root"></div>';
    const layer = document.createElement("div");
    layer.setAttribute("role", "dialog");
    layer.getBoundingClientRect = () => ({ left: 300, top: 120, width: 100, height: 100, right: 400, bottom: 220, x: 300, y: 120, toJSON: () => ({}) });
    document.getElementById("root")!.append(layer);
    const heard = vi.fn();
    const stop = subscribeCovered(heard);
    setPageLayer("t-one", page);
    checkCovered();
    checkCovered();
    setPageLayer("t-one", { ...page });
    checkCovered();
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    setPageLayer("t-one", null);
    checkCovered();
  });
});

import { coversPages, getPageLayer, getPageLayers, isPageCovered, subscribePageLayer } from "./layers";

describe("several pages on screen", () => {
  // Four panes of a composed view: two columns, two rows, 9 px of the app between them.
  const panes = {
    "t-nw": { x: 240, y: 90, width: 400, height: 300 },
    "t-ne": { x: 649, y: 90, width: 400, height: 300 },
    "t-sw": { x: 240, y: 399, width: 400, height: 300 },
    "t-se": { x: 649, y: 399, width: 400, height: 300 },
  };
  const layer = (rect: { left: number; top: number; width: number; height: number }, role = "menu") => {
    const el = document.createElement("div");
    el.setAttribute("role", role);
    el.getBoundingClientRect = () => ({ ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height, x: rect.left, y: rect.top, toJSON: () => ({}) });
    document.getElementById("root")!.append(el);
    return el;
  };
  const place = () => Object.entries(panes).forEach(([tab, rect]) => setPageLayer(tab, rect));
  const clear = () => {
    Object.keys(panes).forEach((tab) => setPageLayer(tab, null));
    checkCovered();
  };

  it("holds one layer a page, and the room they take together", () => {
    document.body.innerHTML = '<div id="root"></div>';
    const heard = vi.fn();
    const stop = subscribePageLayer(heard);
    place();
    expect(getPageLayers().map((held) => held.tab)).toEqual(["t-nw", "t-ne", "t-sw", "t-se"]);
    expect(getPageLayer()).toEqual({ x: 240, y: 90, width: 809, height: 609 });
    expect(heard).toHaveBeenCalledTimes(4);
    const before = getPageLayers();
    setPageLayer("t-ne", { ...panes["t-ne"] });
    expect(getPageLayers()).toBe(before);
    expect(heard).toHaveBeenCalledTimes(4);
    // A divider moved: the two panes beside it report, the others are as they were.
    setPageLayer("t-nw", { ...panes["t-nw"], width: 300 });
    setPageLayer("t-ne", { ...panes["t-ne"], x: 549, width: 500 });
    expect(getPageLayers().find((held) => held.tab === "t-ne")).toEqual({ tab: "t-ne", x: 549, y: 90, width: 500, height: 300 });
    expect(getPageLayers().find((held) => held.tab === "t-sw")).toEqual({ tab: "t-sw", ...panes["t-sw"] });
    setPageLayer("t-se", null);
    expect(getPageLayers().map((held) => held.tab)).toEqual(["t-sw", "t-nw", "t-ne"]);
    stop();
    clear();
    expect(getPageLayer()).toBeNull();
  });

  it("covers only the page a layer is over", () => {
    document.body.innerHTML = '<div id="root"></div>';
    place();
    const heard = vi.fn();
    const stop = subscribeCovered(heard);
    const menu = layer({ left: 260, top: 110, width: 200, height: 160 });
    checkCovered();
    expect(Object.keys(panes).filter((tab) => isPageCovered(tab))).toEqual(["t-nw"]);
    expect(isPageCovered()).toBe(true);
    expect(heard).toHaveBeenCalledTimes(1);
    // The menu grows across the seam into the pane beside it: that one is covered too, and the first is not told again by a change of its own.
    menu.getBoundingClientRect = () => ({ left: 560, top: 110, width: 200, height: 160, right: 760, bottom: 270, x: 560, y: 110, toJSON: () => ({}) });
    checkCovered();
    expect(Object.keys(panes).filter((tab) => isPageCovered(tab))).toEqual(["t-nw", "t-ne"]);
    menu.remove();
    checkCovered();
    expect(isPageCovered()).toBe(false);
    expect(heard).toHaveBeenCalledTimes(3);
    stop();
    clear();
  });

  it("covers every page under a modal, and none under a layer in the seam between them", () => {
    document.body.innerHTML = '<div id="root"></div>';
    place();
    const seam = layer({ left: 640, top: 90, width: 9, height: 609 }, "tooltip");
    checkCovered();
    expect(isPageCovered()).toBe(false);
    seam.remove();
    const scrim = layer({ left: 0, top: 0, width: 1400, height: 900 }, "dialog");
    checkCovered();
    expect(Object.keys(panes).filter((tab) => isPageCovered(tab))).toEqual(Object.keys(panes));
    scrim.remove();
    clear();
  });

  it("answers for each rectangle in one walk of the document", () => {
    document.body.innerHTML = '<div id="root"></div>';
    layer({ left: 700, top: 450, width: 100, height: 100 });
    expect(coversPages(document, document.body, Object.values(panes))).toEqual([false, false, false, true]);
    expect(coversPages(document, document.body, [])).toEqual([]);
  });

  it("routes a layer over any of the pages to the overlay view", () => {
    const rects = Object.values(panes);
    expect(routeLayer({ x: 900, y: 600, width: 300, height: 80 }, rects, true)).toBe("overlay");
    expect(routeLayer({ x: 640, y: 90, width: 9, height: 609 }, rects, true)).toBe("dom");
    expect(routeLayer({ x: 20, y: 100, width: 200, height: 60 }, rects, true)).toBe("dom");
  });
});

import { alphaOf, regionsFrom, type LayerCandidate } from "./layers";

describe("regions of the layered page", () => {
  const slot = { x: 200, y: 50, width: 800, height: 600 };
  const box = (x: number, y: number, width: number, height: number, extra: Partial<LayerCandidate> = {}): LayerCandidate => ({ rect: { x, y, width, height }, radius: 8, painted: true, scrim: null, ...extra });

  it("reports the slot and nothing else while no layer is open", () => {
    expect(regionsFrom([], slot)).toEqual({ slot: { ...slot, radius: 0 }, shapes: [], scrim: null });
  });

  it("has no slot while no page is shown", () => {
    expect(regionsFrom([box(0, 0, 10, 10)], null)).toEqual({ slot: null, shapes: [], scrim: null });
  });

  it("keeps a painted layer that meets the slot, and drops what is outside it, unpainted or inside another", () => {
    const menu = box(300, 100, 200, 160);
    const regions = regionsFrom([box(10, 10, 100, 100), menu, box(310, 110, 50, 20), box(320, 120, 40, 40, { painted: false })], slot);
    expect(regions.shapes).toEqual([{ ...menu.rect, radius: 8 }]);
  });

  it("turns a modal scrim into a dim and keeps its card as the only shape", () => {
    const card = box(400, 200, 400, 300, { radius: 16 });
    const regions = regionsFrom([box(0, 0, 1400, 900, { scrim: 0.4 }), card], slot);
    expect(regions.scrim).toBe(0.4);
    expect(regions.shapes).toEqual([{ ...card.rect, radius: 16 }]);
  });

  it("reads the alpha of computed colours", () => {
    expect(alphaOf("rgba(0, 0, 0, 0.4)")).toBe(0.4);
    expect(alphaOf("rgb(0, 0, 0)")).toBe(1);
    expect(alphaOf("color(srgb 0 0 0 / 0.35)")).toBe(0.35);
    expect(alphaOf("color(srgb 0 0 0 / 40%)")).toBe(0.4);
    expect(alphaOf("transparent")).toBe(0);
    expect(alphaOf("rgba(0, 0, 0, 0)")).toBe(0);
  });
});
