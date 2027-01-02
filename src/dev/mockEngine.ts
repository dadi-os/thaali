import type { BrowserEngine, BrowserEvent, PageRect } from "../shared/desktop/browser";
import { rememberSnapshot } from "../features/web/local/snapshots";
import { paintPage } from "./mockPage";

/**
 * A stand-in for the local browser engine, for the visual loop (`?fixtures=web-local`): pages that run on this device are drawn by the dev mock's painter
 * on a canvas fixed over the window exactly where the engine would put the native page view, above everything the app draws, as the real view is. So a
 * capture shows what the page view covers (the sidebars it steps over) and not only the slot behind it.
 */
export function installMockEngine(setEngine: (engine: BrowserEngine) => void): void {
  const view = document.createElement("canvas");
  view.setAttribute("data-mock-page-view", "");
  view.setAttribute("aria-hidden", "true");
  Object.assign(view.style, { position: "fixed", zIndex: "2147483000", pointerEvents: "none", display: "none" });
  document.body.append(view);
  const listeners = new Set<(event: BrowserEvent) => void>();
  const titles = new Map<string, string>();
  let rect: PageRect | null = null;
  let visible: string | null = null;

  const paint = (tab: string) => {
    if (rect === null) {
      return "";
    }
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
    if (visible === null || rect === null) {
      view.style.display = "none";
      return;
    }
    Object.assign(view.style, { display: "block", left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px` });
    rememberSnapshot(visible, paint(visible));
  };
  const put = (tab: string, next: PageRect | undefined) => {
    rect = next ?? rect;
    visible = tab;
    place();
  };

  setEngine({
    open: async (tab, _workspace, url, next) => {
      titles.set(tab, new URL(url).pathname.replace(/^\/|\.html$/g, "") || url);
      put(tab, next);
      for (const listener of listeners) {
        listener({ kind: "state", tab, url, title: null, loading: false, can_back: false, can_forward: false, favicon: null });
      }
    },
    show: async (tab, _focus, next) => put(tab, next),
    // The visual loop draws one page: of several placed together it shows the one given the keyboard, or the first.
    place: async (views, focus) => {
      const view = views.find((candidate) => candidate.tab === focus) ?? views[0];
      if (view === undefined) {
        visible = null;
        place();
      } else {
        put(view.tab, view.rect);
      }
    },
    placed: async () => ({ views: visible === null || rect === null ? [] : [{ tab: visible, rect }], focused: visible }),
    setRects: async (views) => {
      const moved = views.find((view) => view.tab === visible);
      if (moved !== undefined) {
        rect = moved.rect;
        place();
      }
    },
    hideAll: async () => {
      visible = null;
      place();
    },
    setRect: async (next) => {
      rect = next;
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
