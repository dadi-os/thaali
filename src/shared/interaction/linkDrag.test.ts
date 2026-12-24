// @vitest-environment happy-dom
import type { PointerEvent as ReactPointerEvent } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LINK_DROP_ATTR, onLinkDrop, pressLink } from "./linkDrag";

const move = (x: number, y: number) => window.dispatchEvent(new MouseEvent("pointermove", { clientX: x, clientY: y }));
const release = (x: number, y: number) => window.dispatchEvent(new MouseEvent("pointerup", { clientX: x, clientY: y }));

describe("pressLink", () => {
  let surface: HTMLElement;
  let row: HTMLElement;
  const dropped = vi.fn();
  let off: () => void;

  beforeEach(() => {
    surface = document.body.appendChild(document.createElement("div"));
    surface.setAttribute(LINK_DROP_ATTR, "");
    row = document.body.appendChild(document.createElement("div"));
    document.elementsFromPoint = (x: number) => (x >= 100 ? [surface] : [row]);
    dropped.mockReset();
    off = onLinkDrop(dropped);
    pressLink({ button: 0, clientX: 0, clientY: 0, target: row, currentTarget: row } as unknown as ReactPointerEvent<HTMLElement>, { label: "App.tsx", markdown: "[App.tsx](file:///a)" });
  });
  afterEach(() => {
    off();
    document.body.innerHTML = "";
  });

  it("delivers the link when released over the composer", () => {
    move(50, 0);
    move(120, 0);
    release(120, 0);
    expect(dropped).toHaveBeenCalledWith("[App.tsx](file:///a)");
  });

  it("drops nothing when released elsewhere", () => {
    move(50, 0);
    release(60, 0);
    expect(dropped).not.toHaveBeenCalled();
  });

  it("drops nothing after Escape, even if the pointer is released over the composer", () => {
    move(120, 0);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    release(120, 0);
    expect(dropped).not.toHaveBeenCalled();
  });

  it("treats a press that barely moves as a click", () => {
    move(2, 0);
    release(120, 0);
    expect(dropped).not.toHaveBeenCalled();
  });
});
