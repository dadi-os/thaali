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

vi.mock("../../../shared/api", () => ({ nas: { web: {} }, isMeshOnline: () => true }));
vi.mock("../../../shared/hooks/useConnection", () => ({ useConnection: () => ({ state: {} }) }));
vi.mock("../../../shared/components/Files", () => ({ useFoundFiles: () => ({ entries: [], status: "ready", settled: true, looking: false, indexing: false, error: null, loadMore: () => undefined }) }));
vi.mock("../../../shared/desktop/overlay", () => ({
  overlaysAvailable: () => true,
  onOverlayEvent: async () => () => undefined,
  openOverlay: vi.fn(async () => undefined),
  closeOverlay: vi.fn(async () => undefined),
  sendOverlayReply: vi.fn(async () => undefined),
}));
vi.mock("../../../shared/motion", async (original) => ({ ...(await original<typeof import("../../../shared/motion")>()), PAGE_IN_MS: 0 }));
vi.mock("../../../contexts/toasts", () => ({ pushToast: vi.fn(), dismissToastKey: vi.fn() }));
// The slot's cross-fade is not under test, and happy-dom cancels it noisily on unmount.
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

import { fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";
import { setBrowserEngine, type BrowserEngine } from "../../../shared/desktop/browser";

vi.mock("../../../shared/desktop/browser", async (original) => ({ ...(await original<typeof import("../../../shared/desktop/browser")>()), defaultBrowserStatus: async () => true }));
import { LocalViewer } from "./LocalViewer";
import { TabStage } from "../command/stage";
import { applyBrowserEvent, litPage, resetLocal } from "./store";
import { openOverlay } from "../../../shared/desktop/overlay";

const calls: string[] = [];
const engine: BrowserEngine = {
  open: async (tab, workspace, url) => void calls.push(`open ${tab} ${workspace} ${url}`),
  show: async (tab) => void calls.push(`show ${tab}`),
  hideAll: async () => void calls.push("hideAll"),
  setRect: async () => void calls.push("rect"),
  lit: async () => [],
  warm: async () => [],
  control: async (tab, c) => void calls.push(`control ${tab} ${c.op}`),
  close: async (tab) => void calls.push(`close ${tab}`),
  discard: async () => undefined,
  setPermission: async () => undefined,
  permissions: async () => [],
  saveLogin: async () => undefined,
  loginMatches: async () => null,
  setMuted: async () => undefined,
  answerDisplay: async (id, share) => void calls.push(`display ${id} ${share}`),
  dropLogin: async () => undefined,
  answerPasskey: async () => undefined,
  makePasskey: async () => undefined,
  evaluate: async () => "",
  snapshot: async (tab) => (calls.push(`snapshot ${tab}`), "data:image/jpeg;base64,AAAA"),
  subscribe: async () => () => undefined,
};

const pointer: NasWebTab = { ...fixtureTab("t1", "w", 0, true, "A", "https://a.example/"), where: "local", state: "frozen" };
const tree: NasWebTree = { rev: 1, workspaces: [fixtureWorkspace("w", "W", 0)], folders: [], tabs: [pointer] };
let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  calls.length = 0;
  resetLocal();
  setBrowserEngine(engine);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => act(() => root.unmount()));

const mount = async () => {
  await act(async () => root.render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><TabStage tab={pointer} tree={tree}><LocalViewer tab={pointer} tree={tree} /></TabStage></MemoryRouter></QueryClientProvider>));
  // The page view joins once the page's entrance has settled (instantly here).
  await act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
};

describe("LocalViewer", () => {
  it("lights a pointer in its workspace when opened, and only hides the page when left", async () => {
    await mount();
    expect(calls[0]).toBe("open t1 w https://a.example/");
    expect(litPage("t1")).toBeDefined();
    await act(async () => root.unmount());
    expect(calls).toContain("hideAll");
    expect(calls).not.toContain("close t1");
  });

  it("shows an already lit page instead of opening it again", async () => {
    await mount();
    await act(async () => root.unmount());
    root = createRoot(host);
    calls.length = 0;
    await mount();
    expect(calls[0]).toBe("show t1");
  });

  it("shuts the page of a tab that has changed workspace, and opens it in the profile it is in now once the engine has let go", async () => {
    await mount();
    const moved: NasWebTab = { ...pointer, workspace_id: "v" };
    const there: NasWebTree = { ...tree, workspaces: [...tree.workspaces, fixtureWorkspace("v", "V", 1)], tabs: [moved] };
    let gone: () => void = () => undefined;
    setBrowserEngine({ ...engine, close: (tab) => (calls.push(`close ${tab}`), new Promise<void>((resolve) => (gone = resolve))) });
    calls.length = 0;
    await act(async () => root.render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><TabStage tab={moved} tree={there}><LocalViewer tab={moved} tree={there} /></TabStage></MemoryRouter></QueryClientProvider>));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
    const pages = () => calls.filter((call) => call.startsWith("close") || call.startsWith("open"));
    expect(pages()).toEqual(["close t1"]);
    await act(async () => {
      gone();
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
    expect(pages()).toEqual(["close t1", "open t1 v https://a.example/"]);
  });

  it("asks about a screen share in an overlay and refuses it when the view goes away unanswered", async () => {
    await mount();
    await act(async () => applyBrowserEvent({ kind: "display", id: 7, origin: "https://meet.example", wants_audio: false }));
    expect(vi.mocked(openOverlay).mock.calls.some(([, surface]) => surface.kind === "display" && surface.origin === "https://meet.example")).toBe(true);
    await act(async () => root.unmount());
    expect(calls).toContain("display 7 false");
  });
});
