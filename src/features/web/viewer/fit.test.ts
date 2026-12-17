import { describe, expect, it } from "vitest";
import { FITTED, PAGE_SIZE, ZOOM_MAX, clampView, fitScale, panBy, pictureRect, pointOnPage, routeWheel, stepZoom, zoomTo } from "./fit";

const region = { width: 960, height: 700 };

describe("fit", () => {
  it("fits the page to the region's width and leaves black bars above and below", () => {
    expect(fitScale(region, PAGE_SIZE)).toBe(0.5);
    expect(pictureRect(region, PAGE_SIZE, FITTED)).toEqual({ x: 0, y: 80, width: 960, height: 540, scale: 0.5 });
  });

  it("fits the height instead when the region is wider than the page's shape, so nothing is cut", () => {
    const wide = { width: 1600, height: 500 };
    const rect = pictureRect(wide, PAGE_SIZE, FITTED);
    expect(rect.height).toBe(500);
    expect(rect.x).toBeCloseTo((1600 - rect.width) / 2);
  });

  it("zooms about the point under the pointer and keeps it there", () => {
    const anchor = { x: 720, y: 300 };
    const before = pictureRect(region, PAGE_SIZE, FITTED);
    const u = (anchor.x - before.x) / before.width;
    const v = (anchor.y - before.y) / before.height;
    const view = zoomTo(region, PAGE_SIZE, FITTED, 2, anchor);
    const after = pictureRect(region, PAGE_SIZE, view);
    expect(after.width).toBe(1920);
    expect(after.x + u * after.width).toBeCloseTo(anchor.x);
    expect(after.y + v * after.height).toBeCloseTo(anchor.y);
  });

  it("never zooms past its range, and never leaves a gap beside a zoomed picture", () => {
    expect(zoomTo(region, PAGE_SIZE, FITTED, 99, { x: 0, y: 0 }).zoom).toBe(ZOOM_MAX);
    expect(zoomTo(region, PAGE_SIZE, FITTED, 0.2, { x: 0, y: 0 }).zoom).toBe(1);
    const view = clampView(region, PAGE_SIZE, { zoom: 2, x: 5000, y: -5000 });
    const rect = pictureRect(region, PAGE_SIZE, view);
    expect(rect.x).toBe(0);
    expect(rect.y + rect.height).toBe(region.height);
  });

  it("steps through the zoom levels and stops at either end", () => {
    expect(stepZoom(1, 1)).toBe(1.25);
    expect(stepZoom(1.25, 1)).toBe(1.5);
    expect(stepZoom(4, 1)).toBe(4);
    expect(stepZoom(1.5, -1)).toBe(1.25);
    expect(stepZoom(1, -1)).toBe(1);
  });

  it("pans a zoomed picture only as far as it reaches", () => {
    const zoomed = zoomTo(region, PAGE_SIZE, FITTED, 2, { x: 480, y: 350 });
    const moved = panBy(region, PAGE_SIZE, zoomed, -10_000, -10_000);
    const rect = pictureRect(region, PAGE_SIZE, moved);
    expect(rect.x).toBe(region.width - rect.width);
    expect(rect.y).toBe(region.height - rect.height);
  });
});

describe("wheel", () => {
  it("sends the whole turn to the page, in the page's px, while the picture is fitted", () => {
    const routed = routeWheel(region, PAGE_SIZE, FITTED, { x: 0, y: 50 });
    expect(routed.view).toEqual(FITTED);
    expect(routed.page).toEqual({ x: 0, y: 100 });
  });

  it("moves a zoomed picture first and scrolls the page with what is left over", () => {
    const zoomed = zoomTo(region, PAGE_SIZE, FITTED, 2, { x: 480, y: 0 });
    const rect = pictureRect(region, PAGE_SIZE, zoomed);
    const room = rect.height - region.height + rect.y;
    expect(room).toBeGreaterThan(0);
    const routed = routeWheel(region, PAGE_SIZE, zoomed, { x: 0, y: room + 40 });
    expect(pictureRect(region, PAGE_SIZE, routed.view).y).toBe(region.height - rect.height);
    expect(routed.page.y).toBeCloseTo(40 / rect.scale);
  });
});

describe("pointer", () => {
  it("maps a point to fractions of the page, and none for a point on a bar unless it is clamped", () => {
    const rect = pictureRect(region, PAGE_SIZE, FITTED);
    expect(pointOnPage(rect, { x: 480, y: 350 }, false)).toEqual({ x: 0.5, y: 0.5 });
    expect(pointOnPage(rect, { x: 480, y: 10 }, false)).toBeNull();
    expect(pointOnPage(rect, { x: 480, y: 10 }, true)).toEqual({ x: 0.5, y: 0 });
  });
});
