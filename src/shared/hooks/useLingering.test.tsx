// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLingering } from "./useLingering";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

/** Prints what the hook returns for `value`. */
function Probe({ value, scope = null }: { value: string | null; scope?: string | null }) {
  return <span>{useLingering(value, 1000, scope) ?? "none"}</span>;
}

describe("useLingering across scopes", () => {
  it("drops the old scope's value in the same render the scope changes", () => {
    act(() => root.render(<Probe value="pin" scope="helper-a" />));
    act(() => root.render(<Probe value={null} scope="helper-b" />));
    expect(host.textContent).toBe("none");
  });

  it("still lingers within the new scope", () => {
    act(() => root.render(<Probe value="pin-b" scope="helper-b" />));
    act(() => root.render(<Probe value={null} scope="helper-b" />));
    expect(host.textContent).toBe("pin-b");
    act(() => vi.advanceTimersByTime(1000));
    expect(host.textContent).toBe("none");
  });
});

describe("useLingering", () => {
  it("keeps the last value through a short blink off and drops it after the delay", () => {
    act(() => root.render(<Probe value="pin" />));
    act(() => root.render(<Probe value={null} />));
    expect(host.textContent).toBe("pin");
    act(() => vi.advanceTimersByTime(500));
    act(() => root.render(<Probe value="pin" />));
    act(() => vi.advanceTimersByTime(900));
    expect(host.textContent).toBe("pin");
    act(() => root.render(<Probe value={null} />));
    act(() => vi.advanceTimersByTime(1100));
    expect(host.textContent).toBe("none");
  });
});

let renders = 0;
/** Builds a new object every render, as the thread's helper pin does. */
function Fresh() {
  renders++;
  const held = useLingering({ task: "task/browser/3f2a91" }, 1000);
  return <span>{held?.task}</span>;
}

describe("useLingering with a new object each render", () => {
  it("settles after one render instead of setting state in a loop", () => {
    renders = 0;
    act(() => root.render(<Fresh />));
    expect(renders).toBeLessThanOrEqual(2);
    expect(host.textContent).toBe("task/browser/3f2a91");
  });
});
