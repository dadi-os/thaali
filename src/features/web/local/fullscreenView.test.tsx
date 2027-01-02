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
import { getFullscreen, resetFullscreen, sendFullscreen } from "./fullscreen";
import { applyBrowserEvent, markLit, resetLocal } from "./store";

const calls: string[] = [];
const rects: PageRect[] = [];
const evaluated: string[] = [];
const engine: BrowserEngine = {
  open: async (tab) => void calls.push(`open ${tab}`),
  show: async (tab, focus, rect) => void calls.push(`show ${tab} focus=${String(focus)} rect=${rect === undefined ? "none" : "given"}`),
  place: async (views, focus) => void calls.push(`place ${views.map((view) => view.tab).join(",")} ${focus ?? "-"}`),
  placed: async () => ({ views: [], focused: null }),
  setRects: async (views) => void calls.push(`rects ${views.map((view) => view.tab).join(",")}`),
  round: async () => true,
  hideAll: async () => void calls.push("hideAll"),
  setRect: async (rect) => void (calls.push("rect"), rects.push(rect)),
  lit: async () => [],
  warm: async () => [],
  control: async () => undefined,
  close: async () => undefined,
  discard: async () => undefined,
  answerPermission: async () => undefined,
  setPermission: async () => undefined,
  permissions: async () => [],
  extensions: async () => [],
  removeExtension: async () => [],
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

const press = (target: Element | Window, init: KeyboardEventInit) => act(async () => void target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })));

describe("full screen", () => {
  it("changes nothing of the tab: the same region, the header and bar drawn in full, nothing hidden, opened, moved or remounted, and the system is never asked", async () => {
    await toggle();
    await pass(2000);
    expect(region()?.hasAttribute("data-fullscreen")).toBe(false);
    expect(bar().hidden).toBe(false);
    expect(bar().hasAttribute("data-shown")).toBe(false);
    expect(host.querySelector("[aria-label='Hide tab']")).not.toBeNull();
    expect(bar().querySelector("[aria-label='Exit full screen']")).not.toBeNull();
    expect(host.querySelector<HTMLElement>("[data-local-page]")!.style.height).toBe("");
    expect(calls).toEqual([]);
    expect(Object.keys(flashCounts()).filter((cause) => cause.startsWith("unmount:") || cause.startsWith("mount:"))).toEqual([]);
  });

  it("holds through a switch to another tab and to the blank page, which have the same way out", async () => {
    await toggle();
    await open("t-b");
    await pass(50);
    expect(getFullscreen().user).toBe(true);
    expect(bar().querySelector("[aria-label='Exit full screen']")).not.toBeNull();
    await act(async () => openBlankPage("t-blank", "w"));
    await pass(50);
    expect(host.querySelector("[data-blank-page]")).not.toBeNull();
    expect(getFullscreen().user).toBe(true);
    await act(async () => bar().querySelector<HTMLElement>("[aria-label='Exit full screen']")!.click());
    expect(getFullscreen().user).toBe(false);
    expect(bar().querySelector("[aria-label='Exit full screen']")).toBeNull();
  });

  it("turns on and off by the menu item, whatever is on show, and ends when nothing is", async () => {
    await act(async () => void runMenuAction("tab.fullscreen"));
    expect(getFullscreen().user).toBe(true);
    await pass(1000);
    await act(async () => void runMenuAction("tab.fullscreen"));
    expect(getFullscreen().user).toBe(false);
    await act(async () => openBlankPage("t-blank", "w"));
    await pass(1000);
    await act(async () => void runMenuAction("tab.fullscreen"));
    expect(getFullscreen().user).toBe(true);
    await open(null);
    await act(async () => setOpenTab(null));
    await pass(50);
    expect(getFullscreen().user).toBe(false);
  });

  it("leaves on Escape only when nothing else has a use for it: not from a field, an editor or a terminal, and not when something already took the key", async () => {
    await toggle();
    const field = bar().querySelector("input")!;
    await press(field, { key: "Escape" });
    expect(getFullscreen().user).toBe(true);
    for (const className of ["xterm", "cm-editor"]) {
      const surface = document.createElement("div");
      surface.className = className;
      const inner = surface.appendChild(document.createElement("div"));
      host.append(surface);
      await press(inner, { key: "Escape" });
      surface.remove();
      expect(getFullscreen().user).toBe(true);
    }
    const taken = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    taken.preventDefault();
    await act(async () => void document.body.dispatchEvent(taken));
    expect(getFullscreen().user).toBe(true);
    await press(document.body, { key: "Escape" });
    expect(getFullscreen().user).toBe(false);
  });

  it("is not changed by the system's full screen (the window resizing)", async () => {
    await toggle();
    await act(async () => void window.dispatchEvent(new Event("resize")));
    await pass(50);
    expect(getFullscreen().user).toBe(true);
  });

  it("shows toasts and questions as ever", async () => {
    await toggle();
    await act(async () => {
      pushToast({ key: "web-tab-failed", tone: "error", title: "Couldn’t open the tab" });
      applyBrowserEvent({ kind: "permission", id: 1, tab: "t-a", workspace: "w", origin: "https://a.example", permissions: ["camera"] });
    });
    await pass(50);
    expect(getToasts().map((toast) => toast.key)).toEqual(["web-tab-failed"]);
    expect(getPrompts().map((prompt) => prompt.key)).toEqual(["web-permission-t-a"]);
  });
});

describe("a video's own full screen", () => {
  it("gives its tab the whole window, title bar included, with no header, and returns it", async () => {
    await act(async () => sendFullscreen({ type: "page", tab: "t-a", on: true }));
    await pass(50);
    expect(region()?.getAttribute("data-fullscreen")).toBe("page");
    expect(bar().hidden).toBe(true);
    await act(async () => sendFullscreen({ type: "page", tab: "t-a", on: false }));
    await pass(50);
    expect(region()?.hasAttribute("data-fullscreen")).toBe(false);
    expect(bar().hidden).toBe(false);
  });

  it("holds the app's toasts back while it lasts, and is untouched by full screen going on or off under it", async () => {
    await act(async () => sendFullscreen({ type: "page", tab: "t-a", on: true }));
    await toggle();
    await act(async () => pushToast({ key: "ghar-lamp", tone: "info", title: "Lamp on" }));
    await toggle();
    await pass(50);
    expect(getToasts()).toEqual([]);
    expect(getFullscreen().page).toBe("t-a");
    expect(evaluated).toEqual([]);
  });

  it("is given up when another tab is chosen", async () => {
    await act(async () => sendFullscreen({ type: "page", tab: "t-a", on: true }));
    await open("t-b");
    await pass(50);
    expect(evaluated.some((line) => line.startsWith("t-a ") && line.includes("exitFullscreen"))).toBe(true);
    expect(getFullscreen().page).toBeNull();
  });
});
