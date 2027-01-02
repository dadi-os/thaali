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
vi.mock("../../../shared/hooks/useConnection", () => ({ useConnection: () => ({ state: {} }) }));
vi.mock("./useLocalEngine", () => ({ useLocalEngine: () => undefined }));
vi.mock("../../../shared/api", () => ({ nas: { web: { faviconUrl: () => "" } }, isMeshOnline: () => true }));
vi.mock("../../../shared/desktop/overlay", () => ({
  overlaysAvailable: () => true,
  onOverlayEvent: async () => () => undefined,
  openOverlay: vi.fn(async () => undefined),
  closeOverlay: vi.fn(async () => undefined),
  sendOverlayReply: vi.fn(async () => undefined),
}));
// The region's own entrance is not under test, and happy-dom cancels it noisily on unmount.
vi.mock("motion/react", async (original) => {
  const real = await original<typeof import("motion/react")>();
  const { createElement } = await import("react");
  // One component per tag, kept: a new one each render would remount everything under it, which is the very thing measured here.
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
vi.mock("../../../contexts/toasts", () => ({ pushToast: vi.fn(), dismissToastKey: vi.fn() }));
vi.mock("../../../shared/desktop/browser", async (original) => ({ ...(await original<typeof import("../../../shared/desktop/browser")>()), defaultBrowserStatus: async () => true, snapshotCache: { put: async () => undefined, get: async () => null, clear: async () => undefined } }));

import { fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";
import { openBlankPage, setOpenTab } from "../../../contexts/webTab";
import { setBrowserEngine, type BrowserEngine } from "../../../shared/desktop/browser";
import { flashCounts, resetFlashCounts } from "../../../shared/diagnostics/flash";
import { PageRegion } from "../viewer";
import { TabRow } from "../sidebar/rows";
import { forgetSnapshots, rememberSnapshot } from "./snapshots";
import { applyBrowserEvent, markLit, resetLocal } from "./store";

const calls: string[] = [];
/** Opens that have not been answered yet: the engine answers an open only once the page is on screen. */
const pendingOpens = new Map<string, () => void>();
const engine: BrowserEngine = {
  open: (tab) => (calls.push(`open ${tab}`), new Promise<void>((resolve) => pendingOpens.set(tab, resolve))),
  show: async (tab, focus, rect) => void calls.push(`show ${tab} focus=${String(focus)} rect=${rect === undefined ? "none" : "given"}`),
  place: async (views, focus) => void calls.push(`place ${views.map((view) => view.tab).join(",")} ${focus ?? "-"}`),
  placed: async () => ({ views: [], focused: null }),
  setRects: async (views) => void calls.push(`rects ${views.map((view) => view.tab).join(",")}`),
  round: async () => true,
  hideAll: async () => void calls.push("hideAll"),
  setRect: async () => void calls.push("rect"),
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
  evaluate: async () => "false",
  snapshot: async () => "data:image/jpeg;base64,AAAA",
  subscribe: async () => () => undefined,
};

const local = (id: string, order: number, url: string) => ({ ...fixtureTab(id, "w", order, false, id, url), where: "local", state: "frozen" }) as NasWebTab;
const a = local("t-a", 0, "https://a.example/");
const b = local("t-b", 1, "https://b.example/");
const c = local("t-c", 2, "https://c.example/");
const notes = fixtureTab("t-file", "w", 3, false, "notes.md", "", { kind: "file", path: "file:///var/home/ankur/notes.md" });

let root: Root;
let host: HTMLElement;
beforeEach(async () => {
  calls.length = 0;
  pendingOpens.clear();
  resetLocal();
  setBrowserEngine(engine);
  held.tree = { rev: 1, workspaces: [fixtureWorkspace("w", "W", 0)], folders: [], tabs: [a, b, c, notes] };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  resetFlashCounts();
  // The sidebar's rows beside the page region, as in the app: a switch must leave both mounted.
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          {[a, b, c].map((tab) => (
            <TabRow key={tab.id} tab={tab} tip={[]} actions={() => []} onClose={() => undefined} onDelete={() => undefined} onHome={() => undefined} onNudge={() => undefined} />
          ))}
          <PageRegion />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  setOpenTab(null);
});

const open = (id: string | null) => act(async () => setOpenTab(id));
const slot = () => host.querySelector<HTMLElement>("[data-local-page]");
const unmounts = () => Object.keys(flashCounts()).filter((cause) => cause.startsWith("unmount:"));

describe("opening and switching local tabs", () => {
  it("switches between two running pages with one show that carries the slot's rect, and nothing hidden in between", async () => {
    markLit("t-a", a.url);
    markLit("t-b", b.url);
    await open("t-a");
    calls.length = 0;
    await open("t-b");
    expect(calls).toEqual(["show t-b focus=true rect=given"]);
    calls.length = 0;
    await open("t-a");
    expect(calls).toEqual(["show t-a focus=true rect=given"]);
  });

  it("draws the tab chosen in the slot on the click, before the engine has answered: its kept picture, or its mark over a progress line", async () => {
    markLit("t-a", a.url);
    markLit("t-b", b.url);
    rememberSnapshot("t-a", "data:image/jpeg;base64,PICA");
    rememberSnapshot("t-b", "data:image/jpeg;base64,PICB");
    const show = engine.show;
    // The engine never answers: whatever the slot shows, it shows without it.
    engine.show = (tab) => (calls.push(`show ${tab}`), new Promise<void>(() => undefined));
    try {
      await open("t-a");
      expect(slot()?.querySelector("img[data-page-picture]")?.getAttribute("src")).toBe("data:image/jpeg;base64,PICA");
      await open("t-b");
      const pictures = [...(slot()?.querySelectorAll("img[data-page-picture]") ?? [])].map((img) => img.getAttribute("src"));
      expect(pictures).toEqual(["data:image/jpeg;base64,PICB"]);
      await open("t-c");
      expect(slot()?.querySelector("img[data-page-picture]")).toBeNull();
      expect(slot()?.querySelector("[data-waiting]")?.textContent).toContain("c.example");
    } finally {
      engine.show = show;
      forgetSnapshots(["t-a", "t-b"]);
    }
  });

  it("keeps the page region, its slot and every sidebar row mounted through switches", async () => {
    markLit("t-a", a.url);
    markLit("t-b", b.url);
    await open("t-a");
    const before = slot();
    expect(before).not.toBeNull();
    for (const id of ["t-b", "t-a", "t-c", "t-b"]) {
      await open(id);
    }
    expect(slot()).toBe(before);
    expect(unmounts()).toEqual([]);
    expect(flashCounts()["mount:page-region"]).toBe(1);
    expect(Object.entries(flashCounts()).filter(([cause]) => cause.startsWith("mount:row:")).every(([, count]) => count === 1)).toBe(true);
  });

  it("opens a tab with no page yet with one open, and shows its kept picture until the engine says the page is on screen", async () => {
    rememberSnapshot("t-c", "data:image/jpeg;base64,KEPT");
    await open("t-c");
    expect(calls).toEqual(["open t-c"]);
    expect(slot()?.querySelector("img[data-page-picture]")?.getAttribute("src")).toBe("data:image/jpeg;base64,KEPT");
    await act(async () => pendingOpens.get("t-c")?.());
    expect(calls).toEqual(["open t-c"]);
  });

  it("fills the slot with the tab's mark and name while a tab never seen loads, and clears it once the page is on screen", async () => {
    await open("t-a");
    expect(slot()?.querySelector("div[data-page-picture]")?.textContent).toContain("a.example");
    await act(async () => pendingOpens.get("t-a")?.());
    expect(slot()?.querySelector("[data-page-picture]")).toBeNull();
  });

  it("does not take a late answer for the tab that was left as the arriving tab being on screen", async () => {
    await open("t-a");
    await open("t-b");
    await act(async () => pendingOpens.get("t-a")?.());
    // t-b is still loading: its slot keeps the mark until its own open answers.
    expect(slot()?.querySelector("div[data-page-picture]")?.textContent).toContain("b.example");
  });

  it("hides the page for a tab the app draws itself, and when the region closes", async () => {
    markLit("t-a", a.url);
    await open("t-a");
    calls.length = 0;
    await open("t-file");
    expect(calls).toEqual(["hideAll"]);
    await open("t-a");
    calls.length = 0;
    await act(async () => openBlankPage("t-blank", "w"));
    expect(calls).toEqual(["hideAll"]);
    await open("t-a");
    calls.length = 0;
    await open(null);
    expect(calls).toContain("hideAll");
    expect(calls.some((call) => call.startsWith("show"))).toBe(false);
  });

  it("does not move the page when a title, an icon or a load state arrives", async () => {
    markLit("t-a", a.url);
    await open("t-a");
    const before = slot();
    calls.length = 0;
    await act(async () => {
      applyBrowserEvent({ kind: "state", tab: "t-a", url: "https://a.example/next", title: "Next", loading: true, can_back: null, can_forward: null, favicon: null });
      applyBrowserEvent({ kind: "state", tab: "t-a", url: null, title: null, loading: false, can_back: true, can_forward: null, favicon: "https://a.example/icon.png" });
    });
    expect(calls.filter((call) => !call.startsWith("snapshot"))).toEqual([]);
    expect(slot()).toBe(before);
    expect(unmounts()).toEqual([]);
  });
});
