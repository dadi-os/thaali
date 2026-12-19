// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const open = vi.fn(async () => undefined);
const close = vi.fn(async () => undefined);
vi.mock("../../../features/web/local/useOverlay", () => ({ useOverlay: () => ({ open, close }) }));
vi.mock("../../desktop/overlay", () => ({ overlaysAvailable: () => true }));

import { pushToast, resetToasts } from "../../../contexts/toasts";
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
    setPageLayer(null);
    open.mockClear();
    close.mockClear();
  });

  it("mounts no container while there is no toast", () => {
    expect(mount().innerHTML).toBe("");
  });

  it("draws in the DOM while no page is shown, and in one overlay while one is", () => {
    const host = mount();
    act(() => pushToast({ key: "a", tone: "info", title: "Hello" }));
    expect(host.querySelector('[aria-label="Notifications"]')).not.toBeNull();
    act(() => setPageLayer({ x: 240, y: 90, width: 800, height: 600 }));
    expect(host.querySelector('[aria-label="Notifications"]')).toBeNull();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("does not open the overlay again for a repeat that changes nothing it draws, or for the same page rect", () => {
    mount();
    act(() => setPageLayer({ x: 240, y: 90, width: 800, height: 600 }));
    act(() => pushToast({ key: "a", tone: "info", title: "Hello", visibleMs: 5000 }));
    expect(open).toHaveBeenCalledTimes(1);
    act(() => setPageLayer({ x: 240, y: 90, width: 800, height: 600 }));
    expect(open).toHaveBeenCalledTimes(1);
    act(() => pushToast({ key: "b", tone: "info", title: "Other" }));
    expect(open).toHaveBeenCalledTimes(2);
  });
});
