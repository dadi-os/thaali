// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const open = vi.fn(async () => undefined);
const close = vi.fn(async () => undefined);
vi.mock("../../../features/web/local/useOverlay", () => ({ useOverlay: () => ({ open, close }) }));
vi.mock("../../desktop/overlay", () => ({ overlaysAvailable: () => true }));

import { dismissToastKey, pushToast, resetToasts } from "../../../contexts/toasts";
import { setPageLayer } from "../../desktop/layers";
import { Toaster } from "./Toaster";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let roots: ReturnType<typeof createRoot>[] = [];
const mount = () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(<MemoryRouter><Toaster /></MemoryRouter>));
  return host;
};

describe("toast layer", () => {
  beforeEach(() => {
    act(() => roots.forEach((root) => root.unmount()));
    roots = [];
    resetToasts();
    setPageLayer("t-page", null);
    open.mockClear();
    close.mockClear();
  });

  it("keeps the stack's box mounted while it is empty, so the first toast has an entrance and the last an exit", () => {
    const host = mount();
    const region = host.querySelector('[aria-label="Notifications"]');
    expect(region).not.toBeNull();
    expect(region?.children.length).toBe(0);
    act(() => pushToast({ key: "a", tone: "info", title: "Hello" }));
    expect(host.querySelector('[aria-label="Notifications"]')).toBe(region);
    const entering = host.querySelector<HTMLElement>("[data-toast]");
    // It starts see-through and low: the rise and fade of the shared toast preset, not a pop.
    expect(entering?.style.opacity).toBe("0");
    expect(entering?.style.transform).toContain("translateY(12px)");
  });

  it("lets the last toast leave in the overlay before the view is put away", () => {
    vi.useFakeTimers();
    try {
      mount();
      act(() => setPageLayer("t-page", { x: 240, y: 90, width: 800, height: 600 }));
      act(() => pushToast({ key: "a", tone: "info", title: "Hello" }));
      expect(open).toHaveBeenCalledTimes(1);
      act(() => dismissToastKey("a"));
      // The view is not closed with the toast: it is told the stack is empty, and closed when the toast has gone.
      expect(close).not.toHaveBeenCalled();
      expect(open).toHaveBeenCalledTimes(2);
      const [surface, , handlers] = open.mock.calls[1] as unknown as [{ kind: string; toasts: unknown[] }, null, { idle: () => void }];
      expect(surface).toEqual({ kind: "toasts", toasts: [] });
      act(() => handlers.idle());
      expect(close).toHaveBeenCalledTimes(1);
      // A view that never says the toast has gone is put away all the same.
      act(() => pushToast({ key: "b", tone: "info", title: "Again" }));
      act(() => dismissToastKey("b"));
      expect(close).toHaveBeenCalledTimes(1);
      act(() => vi.advanceTimersByTime(800));
      expect(close).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("draws in the DOM while no page is shown, and in one overlay while one is", () => {
    const host = mount();
    act(() => pushToast({ key: "a", tone: "info", title: "Hello" }));
    expect(host.querySelector('[aria-label="Notifications"]')).not.toBeNull();
    act(() => setPageLayer("t-page", { x: 240, y: 90, width: 800, height: 600 }));
    expect(host.querySelector('[aria-label="Notifications"]')).toBeNull();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("does not open the overlay again for a repeat that changes nothing it draws, or for the same page rect", () => {
    mount();
    act(() => setPageLayer("t-page", { x: 240, y: 90, width: 800, height: 600 }));
    act(() => pushToast({ key: "a", tone: "info", title: "Hello", visibleMs: 5000 }));
    expect(open).toHaveBeenCalledTimes(1);
    act(() => setPageLayer("t-page", { x: 240, y: 90, width: 800, height: 600 }));
    expect(open).toHaveBeenCalledTimes(1);
    act(() => pushToast({ key: "b", tone: "info", title: "Other" }));
    expect(open).toHaveBeenCalledTimes(2);
  });
});
