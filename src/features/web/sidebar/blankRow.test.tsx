// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NasWebTree } from "../../../types/nas";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
class FakeObserver {
  observe() {}
  disconnect() {}
  unobserve() {}
}
(globalThis as { ResizeObserver?: unknown }).ResizeObserver = FakeObserver;

const held: { tree: NasWebTree } = { tree: { rev: 1, workspaces: [], folders: [], tabs: [] } };
vi.mock("../data/useWebTree", () => ({ isUnsupported: () => false, useWebTree: () => ({ query: { data: held.tree, refetch: vi.fn() }, state: { kind: "ready", data: held.tree, stale: null } }) }));
/** Every write the sidebar asks for, by name. */
const writes = vi.hoisted(() => [] as string[]);
vi.mock("../data/useWebActions", () => ({ useWebActions: () => new Proxy({}, { get: (_, name: string) => () => (writes.push(name), Promise.resolve({})) }), failureWords: (error: unknown) => String(error) }));
vi.mock("../../../shared/api", async (original) => ({ ...(await original<typeof import("../../../shared/api")>()), nas: { web: { faviconUrl: () => "" } }, isMeshOnline: () => true }));
// The list's animations are not under test, and happy-dom cancels them noisily on unmount.
vi.mock("motion/react", async (original) => {
  const real = await original<typeof import("motion/react")>();
  const { createElement, forwardRef } = await import("react");
  const made = new Map<string, unknown>();
  const plain = new Proxy({}, {
    get: (_, tag: string) => {
      if (!made.has(tag)) {
        made.set(tag, forwardRef(({ children, ...props }: Record<string, unknown>, ref) => createElement(tag, { ...Object.fromEntries(Object.entries(props).filter(([key]) => /^(role|aria-|data-|className|title|type|on[A-Z])/.test(key) && !/^on(Animation|Layout|Exit|Pan|Tap|Hover|Drag|Viewport|Update)/.test(key))), ref }, children as never)));
      }
      return made.get(tag);
    },
  });
  return { ...real, motion: plain, AnimatePresence: ({ children }: { children: React.ReactNode }) => children };
});
vi.mock("../../../contexts/toasts", () => ({ pushToast: vi.fn(), dismissToastKey: vi.fn() }));

import { fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";
import { shortcutLabel } from "../../../shared/interaction/shortcuts";
import { getBlankPage, getOpenTab, resetOpenTab, setOpenTab } from "../../../contexts/webTab";
import { runMenuAction } from "../../../shared/desktop/menu";
import { WebSidebar } from "./index";

const here = fixtureTab("t-here", "w", 0, false, "Here", "https://docs.fernway.example/");
const away = fixtureTab("t-away", "v", 0, true, "Away", "https://otterbank.example/");

let root: Root;
let host: HTMLElement;
beforeEach(async () => {
  writes.length = 0;
  localStorage.clear();
  held.tree = { rev: 1, workspaces: [fixtureWorkspace("w", "Desk", 0), fixtureWorkspace("v", "Side", 1)], folders: [], tabs: [here, away] };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <WebSidebar />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
});
afterEach(async () => {
  await act(async () => setOpenTab(null));
  act(() => root.unmount());
  host.remove();
});

const row = () => host.querySelector<HTMLButtonElement>("[data-blank-tab]")!;
const heading = () => host.querySelector("aside .web-section span")!.textContent;

describe("the sidebar's Blank tab row", () => {
  it("is named for the blank page and is not current while it is down", () => {
    expect(row().querySelector(".web-title")!.textContent).toBe("Blank tab");
    // The chord is spelled as the platform spells it (⌘T on a Mac, Ctrl+T elsewhere).
    expect(row().title).toBe(`Blank tab (${shortcutLabel("mod+t")})`);
    expect(row().getAttribute("aria-current")).toBeNull();
  });

  it("goes to the blank page and makes no tab, and is current while it is up", async () => {
    await act(async () => setOpenTab("t-here"));
    await act(async () => row().click());
    expect(getBlankPage()).toEqual({ id: expect.stringMatching(/^t-[0-9a-f]{8}$/), workspace: "w" });
    expect(getOpenTab()).toBeNull();
    expect(row().getAttribute("aria-current")).toBe("true");
    expect(row().hasAttribute("data-open")).toBe(true);
    expect(writes).toEqual([]);
    await act(async () => setOpenTab("t-here"));
    expect(row().getAttribute("aria-current")).toBeNull();
  });

  it("leaves the blank page when pressed while it is up: for nothing just after a start, with its own row unlit, and for the loaded tab that was on show before it", async () => {
    resetOpenTab();
    await act(async () => row().click());
    expect(getBlankPage()).not.toBeNull();
    await act(async () => row().click());
    expect(getBlankPage()).toBeNull();
    expect(getOpenTab()).toBeNull();
    expect(row().getAttribute("aria-current")).toBeNull();
    await act(async () => setOpenTab("t-here"));
    await act(async () => row().click());
    await act(async () => row().click());
    expect(getOpenTab()).toBe("t-here");
    expect(writes).toEqual([]);
  });

  it("answers Blank Tab while nothing is open", async () => {
    let answered = false;
    await act(async () => void (answered = runMenuAction("tab.new", undefined, 10_000)));
    expect(answered).toBe(true);
    expect(getBlankPage()?.workspace).toBe("w");
    expect(writes).toEqual([]);
  });

  it("has the blank page follow to another workspace he chooses", async () => {
    await act(async () => row().click());
    const id = getBlankPage()!.id;
    const other = [...host.querySelectorAll<HTMLElement>('[role="tree"][aria-label="Workspaces"] [data-nav]')].find((element) => element.textContent?.includes("Side"))!;
    await act(async () => other.click());
    expect(heading()).toBe("Side");
    expect(getBlankPage()).toEqual({ id, workspace: "v" });
  });

  it("goes with a tab of another workspace that is opened", async () => {
    expect(heading()).toBe("Desk");
    await act(async () => setOpenTab("t-away"));
    expect(heading()).toBe("Side");
  });
});
