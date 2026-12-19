// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { overlaps, routeLayer } from "./layers";

const page = { x: 240, y: 90, width: 800, height: 600 };

describe("layer routing", () => {
  it("draws a layer over the page in an overlay view", () => {
    expect(routeLayer({ x: 700, y: 100, width: 340, height: 60 }, page, true)).toBe("overlay");
  });

  it("keeps a layer clear of the page in the DOM", () => {
    expect(routeLayer({ x: 20, y: 100, width: 200, height: 60 }, page, true)).toBe("dom");
    expect(routeLayer({ x: 300, y: 10, width: 200, height: 60 }, page, true)).toBe("dom");
  });

  it("keeps everything in the DOM while no page is shown or no overlay can be drawn", () => {
    expect(routeLayer({ x: 700, y: 100, width: 340, height: 60 }, null, true)).toBe("dom");
    expect(routeLayer({ x: 700, y: 100, width: 340, height: 60 }, page, false)).toBe("dom");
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
    setPageLayer(page);
    checkCovered();
    checkCovered();
    setPageLayer({ ...page });
    checkCovered();
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    setPageLayer(null);
  });
});
