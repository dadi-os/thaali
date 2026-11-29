// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CALM_DWELL_MS, useDwelled } from "./CalmLine";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let shown: string | null = null;

function Probe({ text }: { text: string | null }) {
  shown = useDwelled(text, CALM_DWELL_MS);
  return null;
}

const show = (text: string | null) => act(() => root.render(<Probe text={text} />));

beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement("div");
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

describe("useDwelled", () => {
  it("shows a line that follows quiet at once, and holds it for the dwell before the next replaces it", () => {
    show("Thinking");
    expect(shown).toBe("Thinking");
    show("Reading piazza.com");
    expect(shown).toBe("Thinking");
    act(() => vi.advanceTimersByTime(CALM_DWELL_MS - 1));
    expect(shown).toBe("Thinking");
    act(() => vi.advanceTimersByTime(1));
    expect(shown).toBe("Reading piazza.com");
  });

  it("lets the newest of several lines win, and clears at once when the line goes", () => {
    show("one");
    show("two");
    show("three");
    act(() => vi.advanceTimersByTime(CALM_DWELL_MS));
    expect(shown).toBe("three");
    show(null);
    expect(shown).toBeNull();
  });
});
