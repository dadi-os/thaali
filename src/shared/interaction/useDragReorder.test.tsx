// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dragProps, installDrag, resetDrag, SPRING_MS, type Carried, type DropAt, type Verdict } from "./drag";
import { useDragReorder, type DragState } from "./useDragReorder";
import { getTooltip, installTooltips, TOOLTIP_DELAY_MS } from "./tooltip";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;
const drops: Array<[string, string, string]> = [];
const clicks: string[] = [];
let answer: (carried: Carried, slot: string, at: DropAt) => Verdict | "stay" | null;
let state: DragState | null;
let uninstall: () => void;

function Probe() {
  state = useDragReorder<string>({
    parseTarget: (key) => (key.startsWith("slot:") ? key.slice(5) : null),
    plan: (carried, slot, at) => answer(carried, slot, at),
    onDrop: (carried, slot, verdict) => void drops.push([carried.id, slot, verdict.type === "insert" ? verdict.edge : "into"]),
  });
  return (
    <div>
      <div id="card" {...dragProps({ kind: "card", id: "c1", label: "Card", link: { label: "Card", markdown: "[Card](tab://c1)" } })} onClick={() => clicks.push("card")}>
        <button id="inner">x</button>
      </div>
      <div id="outer" data-drop="slot:outer">
        <div id="slot" data-drop="slot:one" />
      </div>
    </div>
  );
}

const box = (top: number, height: number) => () => ({ top, height, left: 0, width: 100, bottom: top + height, right: 100, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
const fire = (target: EventTarget, type: string, x: number, y: number) => act(() => void target.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 })));
/** Lets the engine's next frame (and any timer due within `ms`) run. */
const pass = (ms = 20) => act(() => void vi.advanceTimersByTime(ms));
const lift = () => {
  fire(host.querySelector("#card")!, "pointerdown", 10, 10);
  fire(window, "pointermove", 10, 30);
};

beforeEach(() => {
  vi.useFakeTimers();
  drops.length = 0;
  clicks.length = 0;
  answer = (_carried, _slot, at) => ({ type: "insert", edge: at.edge });
  uninstall = installDrag();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(<Probe />));
  const slot = host.querySelector<HTMLElement>("#slot")!;
  const outer = host.querySelector<HTMLElement>("#outer")!;
  slot.getBoundingClientRect = box(100, 40);
  outer.getBoundingClientRect = box(100, 100);
  document.elementsFromPoint = (_x, y) => (y >= 100 && y <= 140 ? [slot, outer] : y > 140 && y <= 200 ? [outer] : []);
});
afterEach(() => {
  act(() => resetDrag());
  uninstall();
  act(() => root.unmount());
  host.remove();
  document.querySelectorAll(".drag-carry, .drag-layer, .drag-shield").forEach((node) => node.remove());
  vi.useRealTimers();
});

describe("tooltips around a drag", () => {
  it("say nothing during a drag or on the row it ended over, and speak again on another target", () => {
    const stop = installTooltips();
    const tip = (id: string) => {
      const el = document.createElement("div");
      el.id = id;
      el.setAttribute("data-tip", id);
      host.append(el);
      return el;
    };
    const landed = tip("landed");
    const other = tip("other");
    const over = (el: Element, type: string, buttons = 0) => act(() => void el.dispatchEvent(new PointerEvent(type, { bubbles: true, buttons })));
    lift();
    over(landed, "pointerover", 1);
    pass(TOOLTIP_DELAY_MS + 50);
    expect(getTooltip().target).toBeNull();
    fire(window, "pointerup", 10, 30);
    pass(400);
    over(landed, "pointerover");
    over(landed, "pointermove");
    pass(TOOLTIP_DELAY_MS + 50);
    expect(getTooltip().target).toBeNull();
    over(other, "pointermove");
    pass(TOOLTIP_DELAY_MS + 50);
    expect(getTooltip().target).toBe(other);
    stop();
  });
});

describe("the drag engine", () => {
  it("leaves a press that never moves to the click", () => {
    fire(host.querySelector("#card")!, "pointerdown", 10, 10);
    fire(window, "pointermove", 12, 11);
    expect(state).toBeNull();
    fire(window, "pointerup", 12, 11);
    act(() => host.querySelector<HTMLElement>("#card")!.click());
    expect(clicks).toEqual(["card"]);
    expect(drops).toEqual([]);
  });

  it("leaves a press on a control inside the item to the control", () => {
    fire(host.querySelector("#inner")!, "pointerdown", 10, 10);
    fire(window, "pointermove", 10, 60);
    expect(state).toBeNull();
  });

  it("carries the words beside the pointer, fades the source, and says what it is over", () => {
    lift();
    expect(state).toMatchObject({ carried: { kind: "card", id: "c1" }, over: null, verdict: null });
    expect(document.querySelector(".drag-carry")?.textContent).toContain("Card");
    expect(host.querySelector("#card")!.hasAttribute("data-lifted")).toBe(true);
    expect(document.body.hasAttribute("data-dragging")).toBe(true);
    fire(window, "pointermove", 10, 105);
    pass();
    expect(state).toMatchObject({ over: "slot:one", verdict: "insert" });
    expect(host.querySelector("#slot")!.getAttribute("data-drop-gap")).toBe("before");
    expect(document.querySelector(".drag-marker")).not.toBeNull();
  });

  it("drops on the edge of the target the pointer is nearer, and swallows the click that ends the drag", () => {
    lift();
    fire(window, "pointermove", 10, 135);
    fire(window, "pointerup", 10, 135);
    expect(drops).toEqual([["c1", "one", "after"]]);
    expect(state).toBeNull();
    act(() => host.querySelector<HTMLElement>("#card")!.click());
    expect(clicks).toEqual([]);
    pass(0);
    act(() => host.querySelector<HTMLElement>("#card")!.click());
    expect(clicks).toEqual(["card"]);
  });

  it("asks the target outside when the inner one is not this drag's business, and nobody once one says the thing would stay", () => {
    answer = (_carried, slot) => (slot === "one" ? null : { type: "into" });
    lift();
    fire(window, "pointermove", 10, 110);
    pass();
    expect(state).toMatchObject({ over: "slot:outer", verdict: "into" });
    expect(host.querySelector("#outer")!.hasAttribute("data-drop-hot")).toBe(true);
    answer = (_carried, slot) => (slot === "one" ? "stay" : { type: "into" });
    pass();
    expect(state).toMatchObject({ over: null });
    fire(window, "pointerup", 10, 110);
    expect(drops).toEqual([]);
  });

  it("shows a refusal and drops nothing on it", () => {
    answer = () => ({ type: "refuse" });
    lift();
    fire(window, "pointermove", 10, 110);
    pass();
    expect(state).toMatchObject({ over: "slot:one", verdict: "refuse" });
    expect(document.querySelector(".drag-carry")!.getAttribute("data-state")).toBe("refuse");
    fire(window, "pointerup", 10, 110);
    expect(drops).toEqual([]);
    expect(state).toBeNull();
  });

  it("springs a target open once the thing has rested on it, and not when it has moved on", () => {
    const spring = vi.fn();
    answer = (_carried, slot) => (slot === "one" ? { type: "into", spring } : null);
    lift();
    fire(window, "pointermove", 10, 110);
    pass();
    pass(SPRING_MS - 100);
    expect(spring).not.toHaveBeenCalled();
    pass(200);
    expect(spring).toHaveBeenCalledTimes(1);
    fire(window, "pointermove", 10, 300);
    pass();
    fire(window, "pointermove", 10, 110);
    pass(SPRING_MS + 100);
    expect(spring).toHaveBeenCalledTimes(1);
    act(() => resetDrag());
    const again = vi.fn();
    answer = (_carried, slot) => (slot === "one" ? { type: "into", spring: again } : null);
    lift();
    fire(window, "pointermove", 10, 110);
    pass();
    fire(window, "pointermove", 10, 300);
    pass(SPRING_MS + 100);
    expect(again).not.toHaveBeenCalled();
  });

  it("gives the thing up on Escape: nothing drops and the source comes back", () => {
    lift();
    fire(window, "pointermove", 10, 110);
    pass();
    act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(state).toBeNull();
    fire(window, "pointerup", 10, 110);
    expect(drops).toEqual([]);
    expect(host.querySelector("#card")!.hasAttribute("data-lifted")).toBe(false);
    expect(document.body.hasAttribute("data-dragging")).toBe(false);
  });

  it("takes files dragged in from the system: the target answers and the drop carries them", () => {
    answer = (carried) => (carried.kind === "files" ? { type: "into" } : null);
    const file = new File(["x"], "notes.txt");
    const native = (type: string, y: number) => {
      const event = new Event(type, { bubbles: true, cancelable: true }) as Event & { clientX: number; clientY: number; dataTransfer: unknown };
      Object.assign(event, { clientX: 10, clientY: y, dataTransfer: { types: ["Files"], files: [file], dropEffect: "none" } });
      act(() => void host.querySelector("#slot")!.dispatchEvent(event));
      return event;
    };
    expect(native("dragover", 110).defaultPrevented).toBe(true);
    expect(state).toMatchObject({ carried: { kind: "files" }, over: "slot:one" });
    expect(document.querySelector(".drag-carry")).toBeNull();
    native("drop", 110);
    expect(drops).toEqual([["os", "one", "into"]]);
    expect(state).toBeNull();
  });
});
