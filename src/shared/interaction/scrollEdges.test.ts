// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { installScrollEdges } from "./scrollEdges";

function size(el: HTMLElement, box: { scrollHeight: number; clientHeight: number; scrollTop?: number }) {
  Object.defineProperty(el, "scrollHeight", { configurable: true, value: box.scrollHeight });
  Object.defineProperty(el, "clientHeight", { configurable: true, value: box.clientHeight });
  el.scrollTop = box.scrollTop ?? 0;
}

describe("installScrollEdges", () => {
  let stop = () => {};
  afterEach(() => {
    stop();
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  it("marks the scroller only: a child that overflows its own box never takes the fade", () => {
    let notify: (targets: Element[]) => void = () => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: (entries: Array<{ target: Element }>) => void) {
          notify = (targets) => callback(targets.map((target) => ({ target })));
        }
        observe() {}
        disconnect() {}
      },
    );
    document.body.innerHTML = '<div class="scroll"><div class="list"></div></div>';
    const scroller = document.querySelector<HTMLElement>(".scroll")!;
    const list = document.querySelector<HTMLElement>(".list")!;
    size(scroller, { scrollHeight: 600, clientHeight: 400, scrollTop: 200 });
    size(list, { scrollHeight: 120, clientHeight: 60 });
    stop = installScrollEdges();
    notify([list, scroller]);
    expect(list.hasAttribute("data-edge-bottom")).toBe(false);
    expect(list.hasAttribute("data-edge-top")).toBe(false);
    expect(scroller.hasAttribute("data-edge-bottom")).toBe(false);
    expect(scroller.hasAttribute("data-edge-top")).toBe(true);
  });
});
