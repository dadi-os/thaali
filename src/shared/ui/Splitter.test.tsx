// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Splitter, useSplit } from "./Splitter";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const KEY = "test.split";
let host: HTMLElement;
let root: Root;

beforeEach(() => {
  localStorage.clear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function Pane({ side = "start" }: { side?: "start" | "end" }) {
  const split = useSplit({ storageKey: KEY, container: 1000, bounds: () => ({ min: 200, max: 400, fallback: 250 }), side });
  return (
    <div style={{ position: "relative", width: split.width }} data-width={split.width}>
      <Splitter split={split} label="Resize pane" />
    </div>
  );
}

const handle = () => host.querySelector<HTMLElement>("[role=separator]")!;
const width = () => Number(host.querySelector<HTMLElement>("[data-width]")!.dataset.width);
const press = (key: string, shiftKey = false) => act(() => void handle().dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true })));

describe("Splitter", () => {
  it("is a vertical separator with its range and value", () => {
    act(() => root.render(<Pane />));
    expect(handle().getAttribute("aria-orientation")).toBe("vertical");
    expect(handle().getAttribute("aria-valuemin")).toBe("200");
    expect(handle().getAttribute("aria-valuemax")).toBe("400");
    expect(handle().getAttribute("aria-valuenow")).toBe("250");
  });

  it("moves with the arrow keys, further with Shift, held between its bounds, and saves", () => {
    act(() => root.render(<Pane />));
    press("ArrowRight");
    expect(width()).toBe(266);
    press("ArrowRight", true);
    expect(width()).toBe(330);
    press("End");
    expect(width()).toBe(400);
    press("ArrowRight", true);
    expect(width()).toBe(400);
    press("Home");
    expect(width()).toBe(200);
    expect(localStorage.getItem(KEY)).toBe("200");
  });

  it("mirrors its arrows on a pane at the right", () => {
    act(() => root.render(<Pane side="end" />));
    press("ArrowLeft");
    expect(width()).toBe(266);
  });

  it("starts from the saved width and resets to the default on a double click", () => {
    localStorage.setItem(KEY, "380");
    act(() => root.render(<Pane />));
    expect(width()).toBe(380);
    act(() => void handle().dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    expect(width()).toBe(250);
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});
