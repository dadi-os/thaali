// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MotionGlobalConfig } from "motion/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newestShows, ThreadFloat } from "./ThreadFloat";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
MotionGlobalConfig.skipAnimations = true;
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    disconnect() {}
    unobserve() {}
  },
);
const client = new QueryClient();

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const newest = () => host.querySelector<HTMLButtonElement>("button[aria-label='Scroll to newest message']");

describe("newestShows", () => {
  it("shows only after the reader scrolled, more than a screen above the newest, and leaves under 0.9 of one", () => {
    expect(newestShows(false, 2000, 800, false)).toBe(false);
    expect(newestShows(false, 790, 800, true)).toBe(false);
    expect(newestShows(false, 810, 800, true)).toBe(true);
    expect(newestShows(true, 760, 800, true)).toBe(true);
    expect(newestShows(true, 700, 800, true)).toBe(false);
  });
});

describe("ThreadFloat", () => {
  it("draws the Newest button beside the chip only when asked, and it scrolls to the newest", () => {
    const onNewest = vi.fn();
    act(() => root.render(<QueryClientProvider client={client}><ThreadFloat state="working" agentId="a" block={null} showsNewest={false} onNewest={onNewest} /></QueryClientProvider>));
    expect(newest()).toBeNull();
    expect(host.querySelector("[role=status]")?.getAttribute("aria-label")).toBe("working");
    act(() => root.render(<QueryClientProvider client={client}><ThreadFloat state="working" agentId="a" block={null} showsNewest onNewest={onNewest} /></QueryClientProvider>));
    expect(newest()?.closest("[data-tip-id]")).not.toBeNull();
    act(() => newest()!.click());
    expect(onNewest).toHaveBeenCalledOnce();
  });
});
