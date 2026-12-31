// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NasWebTab, NasWebTree } from "../../../types/nas";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
class FakeObserver {
  observe() {}
  disconnect() {}
  unobserve() {}
}
(globalThis as { ResizeObserver?: unknown }).ResizeObserver = FakeObserver;

const held: { tree: NasWebTree } = { tree: { rev: 1, workspaces: [], folders: [], tabs: [] } };
vi.mock("../data/useWebTree", () => ({ useWebTree: () => ({ query: { data: held.tree }, state: { kind: "ready" } }) }));
vi.mock("../../../shared/components/Files", () => ({ useFoundFiles: () => ({ entries: [], status: "ready", settled: true, looking: false, indexing: false, error: null, loadMore: () => undefined }) }));
vi.mock("../../../shared/hooks/useConnection", () => ({ useConnection: () => ({ state: {} }) }));
vi.mock("./useLocalEngine", () => ({ useLocalEngine: () => undefined }));
vi.mock("../../../shared/api", () => ({ nas: { web: { faviconUrl: () => "" } }, isMeshOnline: () => true }));
const overlays = vi.hoisted(() => ({ open: vi.fn(async () => true) }));
vi.mock("../../../shared/desktop/overlay", () => ({
  overlaysAvailable: () => true,
  onOverlayEvent: async () => () => undefined,
  openOverlay: overlays.open,
  closeOverlay: vi.fn(async () => undefined),
  sendOverlayReply: vi.fn(async () => undefined),
}));
vi.mock("motion/react", async (original) => {
  const real = await original<typeof import("motion/react")>();
  const { createElement } = await import("react");
  const made = new Map<string, unknown>();
  const plain = new Proxy({}, {
    get: (_, tag: string) => {
      if (!made.has(tag)) {
        made.set(tag, ({ children, ...props }: Record<string, unknown>) => createElement(tag, Object.fromEntries(Object.entries(props).filter(([key]) => /^(role|aria-|data-|className)/.test(key))), children as never));
      }
      return made.get(tag);
    },
  });
  return { ...real, motion: plain, AnimatePresence: ({ children }: { children: React.ReactNode }) => children };
});
vi.mock("../../../shared/desktop/browser", async (original) => ({ ...(await original<typeof import("../../../shared/desktop/browser")>()), defaultBrowserStatus: async () => true, snapshotCache: { put: async () => undefined, get: async () => null, clear: async () => undefined } }));

import { fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";
import { openBlankPage, setOpenTab } from "../../../contexts/webTab";
import { getToasts, pushToast, resetToasts } from "../../../contexts/toasts";
import { getPrompts, resetPrompts } from "../../../contexts/prompts";
import { setBrowserEngine, type BrowserEngine, type PageRect } from "../../../shared/desktop/browser";
import { runMenuAction } from "../../../shared/desktop/menu";
import { flashCounts, resetFlashCounts } from "../../../shared/diagnostics/flash";
import { PageRegion } from "../viewer";
import { DWELL_MS, EDGE_PX, getFullscreen, HINT_MS, LINGER_MS, resetFullscreen, sendFullscreen } from "./fullscreen";
import { applyBrowserEvent, markLit, resetLocal } from "./store";

const calls: string[] = [];
const rects: PageRect[] = [];
const evaluated: string[] = [];
const engine: BrowserEngine = {
  open: async (tab) => void calls.push(`open ${tab}`),
  show: async (tab, focus, rect) => void calls.push(`show ${tab} focus=${String(focus)} rect=${rect === undefined ? "none" : "given"}`),
  hideAll: async () => void calls.push("hideAll"),
  setRect: async (rect) => void (calls.push("rect"), rects.push(rect)),
  lit: async () => [],
  warm: async () => [],
  control: async () => undefined,
  close: async () => undefined,
  discard: async () => undefined,
  setPermission: async () => undefined,
  permissions: async () => [],
  saveLogin: async () => undefined,
  loginMatches: async () => null,
  setMuted: async () => undefined,
  answerDisplay: async () => undefined,
  answerPageMenu: async () => undefined,
  dropLogin: async () => undefined,
  answerPasskey: async () => undefined,
  makePasskey: async () => undefined,
  evaluate: async (tab, script) => (evaluated.push(`${tab} ${script}`), "false"),
  snapshot: async () => "data:image/jpeg;base64,AAAA",
  subscribe: async () => () => undefined,
};

const local = (id: string, order: number, url: string) => ({ ...fixtureTab(id, "w", order, false, id, url), where: "local", state: "frozen" }) as NasWebTab;
const a = local("t-a", 0, "https://a.example/");
const b = local("t-b", 1, "https://b.example/");

let root: Root;
let host: HTMLElement;
/** Runs timers forward inside act, then a frame more: what a timer changed is rendered as the act ends, and the page's placement is sent on the frame after. */
const pass = async (ms: number) => {
  await act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  await act(async () => void (await vi.advanceTimersByTimeAsync(20)));
};
const open = (id: string | null) => act(async () => setOpenTab(id));
const toggle = () => act(async () => sendFullscreen({ type: "toggle" }));
const region = () => host.querySelector<HTMLElement>("[data-region=page]");
const bar = () => host.querySelector<HTMLElement>(".web-bar")!;
const lastRect = () => rects[rects.length - 1];

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame", "performance", "Date"] });
  calls.length = 0;
  resetPrompts();
  rects.length = 0;
  evaluated.length = 0;
  overlays.open.mockClear();
  resetLocal();
  resetToasts();
  resetFullscreen();
  setBrowserEngine(engine);
  held.tree = { rev: 1, workspaces: [fixtureWorkspace("w", "W", 0)], folders: [], tabs: [a, b] };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <PageRegion />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  markLit("t-a", a.url);
  markLit("t-b", b.url);
  await open("t-a");
  await pass(50);
  resetFlashCounts();
  calls.length = 0;
  rects.length = 0;
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  setOpenTab(null);
  vi.useRealTimers();
});

describe("a tab in full screen", () => {
  it("fills the window with the same region, never asks the system for full screen, and hides, opens or remounts nothing", async () => {
    await toggle();
    await pass(50);
    expect(region()?.getAttribute("data-fullscreen")).toBe("tab");
    expect(calls.filter((call) => call !== "rect")).toEqual([]);
    expect(Object.keys(flashCounts()).filter((cause) => cause.startsWith("unmount:") || cause.startsWith("mount:"))).toEqual([]);
    expect(bar().querySelector("[aria-label='Exit full screen']")).not.toBeNull();
    expect(bar().querySelector("[aria-label='Back to Dadi']")).toBeNull();
  });

  it("shows the bar on entering, then moves the page over it, and brings it back when the pointer rests on the edge", async () => {
    await toggle();
    await pass(50);
    expect(bar().hasAttribute("data-shown")).toBe(true);
    await pass(HINT_MS + 50);
    expect(bar().hasAttribute("data-shown")).toBe(false);
    expect(lastRect()?.y).toBe(EDGE_PX);
    // The keyboard goes back to the page as the bar tucks.
    expect(calls).toContain("show t-a focus=true rect=none");
    const before = rects.length;
    await act(async () => bar().dispatchEvent(new MouseEvent("pointerenter")));
    await pass(DWELL_MS - 60);
    expect(bar().hasAttribute("data-shown")).toBe(false);
    await pass(100);
    expect(bar().hasAttribute("data-shown")).toBe(true);
    expect(rects.length).toBe(before + 1);
    expect(lastRect()?.y).toBe(0);
    // Every placement is the same size: the page is moved, never resized.
    expect(new Set(rects.map((rect) => `${rect.width}x${rect.height}`)).size).toBe(1);
    // The pointer going from the header's ground onto one of its buttons has not left the header: the buttons are the page's, drawn into it.
    const button = bar().querySelector<HTMLElement>("[aria-label='Exit full screen']")!;
    await act(async () => {
      bar().dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: button }));
      button.dispatchEvent(new MouseEvent("pointerover", { bubbles: true, relatedTarget: bar() }));
    });
    await pass(LINGER_MS + 50);
    expect(bar().hasAttribute("data-shown")).toBe(true);
    await act(async () => bar().dispatchEvent(new MouseEvent("pointerleave")));
    await pass(LINGER_MS + 50);
    expect(bar().hasAttribute("data-shown")).toBe(false);
    expect(lastRect()?.y).toBe(EDGE_PX);
  });

  it("Escape on one of the header's buttons puts the bar away", async () => {
    await toggle();
    await pass(50);
    expect(bar().hasAttribute("data-shown")).toBe(true);
    await act(async () => bar().querySelector<HTMLElement>("[aria-label='Exit full screen']")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    await pass(20);
    expect(bar().hasAttribute("data-shown")).toBe(false);
    expect(getFullscreen().user).toBe(true);
  });

  it("puts the bar away at once on a press in the page, and Escape never leaves full screen", async () => {
    await toggle();
    await pass(50);
    expect(bar().hasAttribute("data-shown")).toBe(true);
    await act(async () => applyBrowserEvent({ kind: "page_down", tab: "t-a" }));
    await pass(20);
    expect(bar().hasAttribute("data-shown")).toBe(false);
    await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    await act(async () => bar().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(getFullscreen().user).toBe(true);
  });

  it("hands the keyboard back to the page when the address is left, in a window too", async () => {
    await act(async () => void runMenuAction("tab.openLocation", undefined, -100_000));
    await pass(50);
    const field = bar().querySelector<HTMLInputElement>("input[aria-label=Address]")!;
    expect(document.activeElement).toBe(field);
    calls.length = 0;
    await act(async () => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    await pass(50);
    expect(document.activeElement).not.toBe(field);
    expect(calls).toContain("show t-a focus=true rect=none");
  });

  it("keeps the bar up while an address is being typed (Open Location), and stays on through a tab switch", async () => {
    await toggle();
    await pass(HINT_MS + 50);
    expect(bar().hasAttribute("data-shown")).toBe(false);
    await act(async () => void runMenuAction("tab.openLocation", undefined, 1));
    await pass(50);
    expect(bar().querySelector("input[aria-label=Address]")).not.toBeNull();
    expect(bar().hasAttribute("data-shown")).toBe(true);
    await pass(HINT_MS + LINGER_MS);
    expect(bar().hasAttribute("data-shown")).toBe(true);
    await open("t-b");
    await pass(50);
    expect(getFullscreen().user).toBe(true);
    expect(region()?.hasAttribute("data-fullscreen")).toBe(true);
  });

  it("leaves by the bar's button, the menu item or the chord's action", async () => {
    await toggle();
    await pass(50);
    await act(async () => bar().querySelector<HTMLElement>("[aria-label='Exit full screen']")!.click());
    await pass(50);
    expect(getFullscreen().user).toBe(false);
    expect(region()?.hasAttribute("data-fullscreen")).toBe(false);
    expect(bar().querySelector("[aria-label='Back to Dadi']")).not.toBeNull();
    await act(async () => void runMenuAction("tab.fullscreen", undefined, 10_000));
    expect(getFullscreen().user).toBe(true);
    await act(async () => void runMenuAction("tab.fullscreen", undefined, 20_000));
    expect(getFullscreen().user).toBe(false);
  });

  it("is not changed by the system's full screen (the window resizing), and ends when no local page is left to show", async () => {
    await toggle();
    await act(async () => void (window.innerHeight = 1117, window.dispatchEvent(new Event("resize"))));
    await pass(50);
    expect(getFullscreen().user).toBe(true);
    await open(null);
    await pass(50);
    expect(getFullscreen().user).toBe(false);
  });

  it("brings the bar when the pointer rests in the title bar, which stays", async () => {
    const titlebar = document.createElement("div");
    titlebar.className = "titlebar";
    document.body.append(titlebar);
    await toggle();
    await pass(HINT_MS + 50);
    expect(bar().hasAttribute("data-shown")).toBe(false);
    await act(async () => titlebar.dispatchEvent(new MouseEvent("pointerenter")));
    await pass(DWELL_MS + 50);
    expect(bar().hasAttribute("data-shown")).toBe(true);
    await act(async () => titlebar.dispatchEvent(new MouseEvent("pointerleave")));
    await pass(LINGER_MS + 50);
    expect(bar().hasAttribute("data-shown")).toBe(false);
    titlebar.remove();
  });

  it("leaves full screen for the blank page, which is no page", async () => {
    await toggle();
    await pass(HINT_MS + 50);
    await act(async () => openBlankPage("t-blank", "w"));
    await pass(50);
    expect(host.querySelector("[data-blank-page]")).not.toBeNull();
    expect(region()!.dataset.fullscreen).toBeUndefined();
  });

  it("holds the app's toasts back while a page's permission request is still asked; what asked something shows on the way out", async () => {
    await toggle();
    await pass(50);
    await act(async () => {
      pushToast({ key: "ghar-lamp", tone: "info", title: "Lamp on" });
      pushToast({ key: "web-login-t-a", tone: "info", title: "Save login to Chaavi?", actions: [{ label: "Save", run: () => undefined }] });
      applyBrowserEvent({ kind: "permission", tab: "t-a", workspace: "w", origin: "https://a.example", permission: "camera" });
    });
    await pass(50);
    expect(getToasts()).toEqual([]);
    expect(getPrompts().map((prompt) => prompt.key)).toEqual(["web-permission-t-a"]);
    await toggle();
    await pass(50);
    expect(getToasts().map((toast) => toast.key)).toEqual(["web-login-t-a"]);
  });
});

describe("a video's own full screen", () => {
  it("gives its tab the whole window, title bar included, with no bar, and returns it", async () => {
    await act(async () => sendFullscreen({ type: "page", tab: "t-a", on: true }));
    await pass(50);
    expect(region()?.getAttribute("data-fullscreen")).toBe("page");
    expect(bar().hidden).toBe(true);
    await act(async () => sendFullscreen({ type: "page", tab: "t-a", on: false }));
    await pass(50);
    expect(region()?.hasAttribute("data-fullscreen")).toBe(false);
    expect(bar().hidden).toBe(false);
  });

  it("is given up when another tab is chosen, and when he leaves tab full screen over it", async () => {
    await act(async () => sendFullscreen({ type: "page", tab: "t-a", on: true }));
    await open("t-b");
    await pass(50);
    expect(evaluated.some((line) => line.startsWith("t-a ") && line.includes("exitFullscreen"))).toBe(true);
    expect(getFullscreen().page).toBeNull();
    evaluated.length = 0;
    await toggle();
    await act(async () => sendFullscreen({ type: "page", tab: "t-b", on: true }));
    await toggle();
    await pass(50);
    expect(evaluated.some((line) => line.startsWith("t-b ") && line.includes("exitFullscreen"))).toBe(true);
  });
});
