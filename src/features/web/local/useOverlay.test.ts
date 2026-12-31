import { describe, expect, it, vi } from "vitest";
import { describeActions } from "./useOverlay";
import { placeSurface } from "../../../overlay/Overlay";

describe("describeActions", () => {
  it("strips run, tidies separators and runs a row by id", () => {
    const run = vi.fn();
    const { rows, run: choose } = describeActions(["separator", { id: "a", label: "A", icon: "pencil", run }, "separator", "separator", { id: "b", label: "B", icon: "pencil", run: vi.fn() }]);
    expect(rows).toEqual([{ id: "a", label: "A", icon: "pencil" }, "separator", { id: "b", label: "B", icon: "pencil" }]);
    choose("a");
    expect(run).toHaveBeenCalledOnce();
  });
});

describe("placeSurface", () => {
  const win = { width: 1000, height: 700 };
  it("opens under the anchor, flush left", () => {
    expect(placeSurface({ anchor: { top: 10, bottom: 40, left: 300 }, win }, { width: 220, height: 200 })).toEqual({ x: 300, y: 46, width: 220, height: 200 });
  });
  it("flips above when there is no room and stays inside the window", () => {
    expect(placeSurface({ anchor: { top: 640, bottom: 660, left: 900 }, win }, { width: 220, height: 200 })).toEqual({ x: 772, y: 434, width: 220, height: 200 });
  });
  it("hangs exactly where it is put, as the command bar's sheet is", () => {
    expect(placeSurface({ anchor: null, at: { left: 426, top: 83 }, win }, { width: 464, height: 372 })).toEqual({ x: 426, y: 83, width: 464, height: 372 });
  });
  it("opens at a point as a context menu does, down and to the right of the pointer", () => {
    expect(placeSurface({ anchor: null, point: { x: 400, y: 300 }, win }, { width: 220, height: 200 })).toEqual({ x: 400, y: 300, width: 220, height: 200 });
  });
  it("flips a surface opened at a point to the other side of it at the right and bottom edges", () => {
    expect(placeSurface({ anchor: null, point: { x: 950, y: 650 }, win }, { width: 220, height: 200 })).toEqual({ x: 730, y: 450, width: 220, height: 200 });
    expect(placeSurface({ anchor: null, point: { x: 950, y: 100 }, win }, { width: 220, height: 200 })).toEqual({ x: 730, y: 100, width: 220, height: 200 });
  });
  it("keeps a surface opened at a point inside the window when it is taller than the room on either side", () => {
    expect(placeSurface({ anchor: null, point: { x: 100, y: 150 }, win: { width: 1000, height: 300 } }, { width: 220, height: 200 })).toEqual({ x: 100, y: 8, width: 220, height: 200 });
  });
  it("centres without an anchor", () => {
    expect(placeSurface({ anchor: null, win }, { width: 400, height: 200 })).toEqual({ x: 300, y: 250, width: 400, height: 200 });
  });
});
