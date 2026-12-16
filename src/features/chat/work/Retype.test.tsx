// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useRetyped } from "./Retype";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Probe({ text, from, reduced }: { text: string; from?: string; reduced: boolean }) {
  return <span>{useRetyped(text, from, reduced)}</span>;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("useRetyped", () => {
  it("shows the text at once with nothing to rub out, or with reduced motion", () => {
    const host = document.createElement("div");
    const root = createRoot(host);
    act(() => root.render(<Probe text="Worked for 2 min" reduced={false} />));
    expect(host.textContent).toBe("Worked for 2 min");
    act(() => root.render(<Probe text="Worked for 3 min" from="working" reduced />));
    expect(host.textContent).toBe("Worked for 3 min");
    act(() => root.unmount());
  });

  it("rubs the old words out from the end, then types the new ones in", () => {
    const host = document.createElement("div");
    const root = createRoot(host);
    act(() => root.render(<Probe text="Worked" from="working" reduced={false} />));
    expect(host.textContent).toBe("working");
    act(() => void vi.advanceTimersByTime(140 + 16 * 3));
    expect(host.textContent!.length).toBeLessThan(7);
    expect("working".startsWith(host.textContent!)).toBe(true);
    act(() => void vi.advanceTimersByTime(16 * 8));
    expect(host.textContent!.length).toBeLessThan(6);
    act(() => void vi.advanceTimersByTime(2000));
    expect(host.textContent).toBe("Worked");
    act(() => root.unmount());
  });
});
