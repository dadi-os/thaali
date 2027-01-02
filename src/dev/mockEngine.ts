import type { BrowserEngine, BrowserEvent, PageRect } from "../shared/desktop/browser";
import { rememberSnapshot } from "../features/web/local/snapshots";
import { paintPage } from "./mockPage";

/**
 * A stand-in for the local browser engine, for the visual loop (`?fixtures=web-local`): pages that run on this device are drawn by the dev mock's painter
 * on a canvas fixed over the window exactly where the engine would put the native page view, above everything the app draws, as the real view is. So a
 * capture shows what the page view covers (the sidebars it steps over) and not only the slot behind it.
 */
export function installMockEngine(setEngine: (engine: BrowserEngine) => void): void {
  const listeners = new Set<(event: BrowserEvent) => void>();
  const titles = new Map<string, string>();
  /** One canvas a page on screen, as the engine has one native view a page. */
  const views = new Map<string, HTMLCanvasElement>();
  const rects = new Map<string, PageRect>();
  let shown: string[] = [];
  let focused: string | null = null;

  const viewOf = (tab: string) => {
    let view = views.get(tab);
    if (view === undefined) {
      view = document.createElement("canvas");
      view.setAttribute("data-mock-page-view", tab);
      view.setAttribute("aria-hidden", "true");
      Object.assign(view.style, { position: "fixed", zIndex: "2147483000", pointerEvents: "none", display: "none" });
      document.body.append(view);
      views.set(tab, view);
    }
    return view;
  };
  const paint = (tab: string) => {
    const rect = rects.get(tab);
    if (rect === undefined) {
      return "";
    }
    const view = viewOf(tab);
    const scale = window.devicePixelRatio || 1;
    view.width = Math.round(rect.width * scale);
    view.height = Math.round(rect.height * scale);
    const context = view.getContext("2d");
    if (context === null) {
      throw new Error("the mock page view has no 2d context");
    }
    context.setTransform(scale, 0, 0, scale, 0, 0);
    paintPage(context, rect.width, rect.height, { title: titles.get(tab) ?? tab, clicks: [], typed: "", scroll: 0, hover: false });
    return view.toDataURL("image/png");
  };
  const place = () => {
    for (const [tab, view] of views) {
      const rect = rects.get(tab);
      if (!shown.includes(tab) || rect === undefined) {
        view.style.display = "none";
        continue;
      }
      Object.assign(view.style, { display: "block", left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px` });
      rememberSnapshot(tab, paint(tab));
    }
  };
  const put = (tab: string, next: PageRect | undefined) => {
    if (next !== undefined) {
      rects.set(tab, next);
    }
    viewOf(tab);
    shown = [tab];
    focused = tab;
    place();
  };

  setEngine({
    open: async (tab, _workspace, url, next, beside) => {
      titles.set(tab, new URL(url).pathname.replace(/^\/|\.html$/g, "") || new URL(url).hostname);
      if (beside === true) {
        rects.set(tab, rects.get(tab) ?? next);
        viewOf(tab);
        place();
      } else {
        put(tab, next);
      }
      for (const listener of listeners) {
        listener({ kind: "state", tab, url, title: null, loading: false, can_back: false, can_forward: false, favicon: null });
      }
    },
    show: async (tab, _focus, next) => put(tab, next),
    place: async (placed, focus) => {
      placed.forEach((view) => rects.set(view.tab, view.rect));
      shown = placed.map((view) => view.tab);
      focused = focus ?? (focused !== null && shown.includes(focused) ? focused : null);
      place();
    },
    placed: async () => ({ views: shown.flatMap((tab) => (rects.has(tab) ? [{ tab, rect: rects.get(tab)! }] : [])), focused }),
    round: async (tab, radius) => {
      viewOf(tab).style.borderRadius = `0 0 ${radius}px ${radius}px`;
      return true;
    },
    setRects: async (moved) => {
      moved.forEach((view) => rects.set(view.tab, view.rect));
      place();
    },
    hideAll: async () => {
      shown = [];
      focused = null;
      place();
    },
    setRect: async (next) => {
      if (shown[0] !== undefined) {
        rects.set(shown[0], next);
      }
      place();
    },
    warm: async () => [],
    lit: async () => [],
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
    snapshot: async (tab) => paint(tab),
    subscribe: async (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  });
}
