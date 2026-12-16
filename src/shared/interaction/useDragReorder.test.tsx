// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDragReorder } from "./useDragReorder";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;
const drops: Array<[string, string, string]> = [];
let allow = true;
let api: ReturnType<typeof useDragReorder<string>>;

function Probe() {
  api = useDragReorder<string>({ parseTarget: (key) => (key.startsWith("slot:") ? key.slice(5) : null), canDrop: () => allow, onDrop: (id, target, edge) => drops.push([id, target, edge]) });
  return (
    <div>
      <div id="card" onPointerDown={(event) => api.onPointerDown(event, "c1", "Card")}>
        <button id="inner">x</button>
      </div>
      <div id="slot" data-drop="slot:one" />
    </div>
  );
}

const fire = (target: EventTarget, type: string, x: number, y: number) => act(() => void target.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 })));

beforeEach(() => {
  drops.length = 0;
  allow = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(<Probe />));
  const slot = host.querySelector("#slot")!;
  slot.getBoundingClientRect = () => ({ top: 100, height: 40, left: 0, width: 100, bottom: 140, right: 100, x: 0, y: 100, toJSON: () => ({}) });
  document.elementsFromPoint = (_x, y) => (y >= 100 && y <= 140 ? [slot] : []);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("useDragReorder", () => {
  it("leaves a press that never moves to the click", () => {
    fire(host.querySelector("#card")!, "pointerdown", 10, 10);
    fire(window, "pointermove", 12, 11);
    fire(window, "pointerup", 12, 11);
    expect(api.ghost).toBeNull();
    expect(api.wasDragged()).toBe(false);
    expect(drops).toEqual([]);
  });

  it("drags past the threshold, names the target and side, drops and swallows the click", () => {
    fire(host.querySelector("#card")!, "pointerdown", 10, 10);
    fire(window, "pointermove", 20, 105);
    expect(api.ghost).toMatchObject({ id: "c1", label: "Card", target: "one", edge: "before", over: "one" });
    fire(window, "pointermove", 20, 130);
    expect(api.ghost?.edge).toBe("after");
    fire(window, "pointerup", 20, 130);
    expect(drops).toEqual([["c1", "one", "after"]]);
    expect(api.wasDragged()).toBe(true);
    expect(api.ghost).toBeNull();
  });

  it("shows a refusing target without a hot state and does not drop on it", () => {
    allow = false;
    fire(host.querySelector("#card")!, "pointerdown", 10, 10);
    fire(window, "pointermove", 20, 120);
    expect(api.ghost).toMatchObject({ target: "one", over: null });
    fire(window, "pointerup", 20, 120);
    expect(drops).toEqual([]);
  });

  it("cancels on Escape and on pointercancel with no drop", () => {
    fire(host.querySelector("#card")!, "pointerdown", 10, 10);
    fire(window, "pointermove", 20, 120);
    act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(api.ghost).toBeNull();
    fire(window, "pointerup", 20, 120);
    expect(drops).toEqual([]);
    fire(host.querySelector("#card")!, "pointerdown", 10, 10);
    fire(window, "pointermove", 20, 120);
    fire(window, "pointercancel", 20, 120);
    expect(drops).toEqual([]);
  });

  it("ignores a press on a control inside the item", () => {
    fire(host.querySelector("#inner")!, "pointerdown", 10, 10);
    fire(window, "pointermove", 20, 120);
    expect(api.ghost).toBeNull();
    vi.restoreAllMocks();
  });
});
