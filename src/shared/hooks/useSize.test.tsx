// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { useSize } from "./useSize";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => vi.restoreAllMocks());

it("measures an element that appears after its component, as a list does behind a loading state", () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 300, height: 600 } as DOMRect);
  let height = -1;
  const List = ({ ready }: { ready: boolean }) => {
    const [ref, size] = useSize<HTMLDivElement>();
    height = size.height;
    return ready ? <div ref={ref} /> : <p>Loading</p>;
  };
  const root = createRoot(document.createElement("div"));
  act(() => root.render(<List ready={false} />));
  expect(height).toBe(0);
  act(() => root.render(<List ready />));
  expect(height).toBe(600);
  act(() => root.unmount());
});
