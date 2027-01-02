import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createRoot, type Root } from "react-dom/client";
import { rememberSnapshot, snapshotOf } from "../features/web/local/snapshots";
import { browserEngine, MAX_PLACED, type PageRect, type PlacedView } from "../shared/desktop/browser";
import { getPageLayers, isPageCovered, setPageLayer, subscribeCovered } from "../shared/desktop/layers";
import type { ActionList } from "../shared/interaction/actions";
import { logLine } from "../shared/lib/log";
import { AnchoredMenu } from "../shared/overlay/AnchoredMenu";
import { Modal } from "../shared/overlay/Modal";

/** What the proof stage is showing, as `window.__dadiMultiView.state()` reports it. */
export type MultiViewState = {
  panes: { tab: string; url: string; rect: PageRect | null; covered: boolean; pictured: boolean }[];
  /** The pane whose page has the keyboard, as the engine last said. */
  focused: string | null;
  hidden: boolean;
  menuOver: number | null;
  modal: boolean;
};

declare global {
  interface Window {
    /**
     * Dev only: two to four real pages on screen at once, through the same engine calls a composed tab will use (`place`, `setRects`, `open` beside), with
     * the app's own layers covering each page on its own. There is no way to it in a built app.
     */
    __dadiMultiView?: {
      /** Shows `urls` (two to four) as panes: two side by side, three as one beside two stacked, four as a grid. */
      show: (urls: string[]) => void;
      /** Takes every pane off the view and leaves the pages running; `false` brings them back where they were. */
      hide: (hidden?: boolean) => void;
      /** Closes the pages and takes the stage away. */
      close: () => Promise<void>;
      /** Gives pane `index` the keyboard. */
      focus: (index: number) => Promise<void>;
      /** Opens the app's menu over pane `index`, or closes it with null. */
      menu: (index: number | null) => void;
      /** Opens, or closes, a modal over every pane. */
      modal: (open: boolean) => void;
      /** Moves the divider between the columns: the share of the width the first column takes. */
      ratio: (share: number) => void;
      state: () => MultiViewState;
    };
  }
}

const WORKSPACE = "multiview";
/** The seam between panes: the divider's hit area, which is the app's own ground. */
const SEAM = 9;
const CAP = 28;

type Pane = { tab: string; url: string };
type Stage = { panes: Pane[]; hidden: boolean; menuOver: number | null; modal: boolean; ratio: number };

let stage: Stage | null = null;
let focusedNow: string | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => (listeners.add(listener), () => void listeners.delete(listener));
const change = (next: Stage | null) => {
  stage = next;
  listeners.forEach((listener) => listener());
};

const measure = (element: HTMLElement): PageRect => {
  const box = element.getBoundingClientRect();
  return { x: Math.round(box.left), y: Math.round(box.top), width: Math.max(1, Math.round(box.width)), height: Math.max(1, Math.round(box.height)) };
};

const MENU: ActionList = [
  { id: "one", label: "A menu of the app", icon: "globe", run: () => undefined },
  { id: "two", label: "Over one page", icon: "search", run: () => undefined },
  { id: "three", label: "The others stay live", icon: "key", run: () => undefined },
];

/**
 * The panes and the engine kept in step. What is placed is every pane that is not hidden and not under a layer of the app; a pane under one shows the
 * picture kept of its page, taken before its view goes if none was kept. A slot that moves reports its rect, each pane for itself.
 */
function Panes({ panes, hidden, menuOver, modal, ratio }: Stage) {
  const engine = browserEngine();
  const slots = useRef(new Map<string, HTMLDivElement>());
  const opened = useRef(new Set<string>());
  const [focused, setFocused] = useState<string | null>(panes[0]?.tab ?? null);
  const [, redraw] = useState(0);
  const key = panes.map((pane) => pane.tab).join(",");
  const covered = useSyncExternalStore(subscribeCovered, () => panes.filter((pane) => isPageCovered(pane.tab)).map((pane) => pane.tab).join(","));
  const focusedRef = useRef(focused);
  focusedRef.current = focused;
  focusedNow = focused;

  // The engine says which page took the keyboard: a press in one moves the mark to its cap.
  useEffect(() => {
    let off: (() => void) | undefined;
    let stopped = false;
    void engine.subscribe((event) => (event.kind === "focus" && panes.some((pane) => pane.tab === event.tab) ? setFocused(event.tab) : undefined)).then((unlisten) => (stopped ? unlisten() : (off = unlisten)));
    return () => {
      stopped = true;
      off?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Each slot reports where it is, on its own; one call carries every slot that moved in the same layout.
  useEffect(() => {
    const sent = new Map<string, PageRect>();
    const report = () => {
      const moved: PlacedView[] = [];
      for (const pane of panes) {
        const element = slots.current.get(pane.tab);
        if (element === undefined) {
          continue;
        }
        const rect = measure(element);
        const last = sent.get(pane.tab);
        if (last === undefined || last.x !== rect.x || last.y !== rect.y || last.width !== rect.width || last.height !== rect.height) {
          sent.set(pane.tab, rect);
          setPageLayer(pane.tab, rect);
          moved.push({ tab: pane.tab, rect });
        }
      }
      if (moved.length > 0) {
        void engine.setRects(moved).catch((error) => logLine("warn", `multiview rects: ${String(error)}`));
      }
    };
    report();
    const observer = new ResizeObserver(report);
    slots.current.forEach((element) => observer.observe(element));
    window.addEventListener("resize", report);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", report);
      panes.forEach((pane) => setPageLayer(pane.tab, null));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // The placement: every pane that is not hidden or covered, in one call; then each page that is not lit is opened beside the others.
  useEffect(() => {
    let current = true;
    const under = new Set(covered === "" ? [] : covered.split(","));
    const views: PlacedView[] = hidden ? [] : panes.filter((pane) => !under.has(pane.tab) && slots.current.has(pane.tab)).map((pane) => ({ tab: pane.tab, rect: measure(slots.current.get(pane.tab)!) }));
    // A page about to go under a layer is pictured first when no picture of it is kept, so its slot is never empty.
    const unpictured = panes.filter((pane) => (hidden || under.has(pane.tab)) && snapshotOf(pane.tab) === undefined && opened.current.has(pane.tab));
    const typing = document.activeElement instanceof HTMLElement && document.activeElement.matches("input,textarea,select,[contenteditable]");
    const keyboard = !typing && focusedRef.current !== null && views.some((view) => view.tab === focusedRef.current) ? focusedRef.current : undefined;
    void Promise.all(unpictured.map((pane) => engine.snapshot(pane.tab).then((picture) => rememberSnapshot(pane.tab, picture), () => undefined)))
      .then(() => {
        if (!current) {
          return undefined;
        }
        redraw((n) => n + 1);
        const placed = engine.place(views, keyboard);
        for (const pane of panes) {
          if (!opened.current.has(pane.tab)) {
            opened.current.add(pane.tab);
            void engine.open(pane.tab, WORKSPACE, pane.url, measure(slots.current.get(pane.tab)!), true).catch((error) => logLine("warn", `multiview open ${pane.tab}: ${String(error)}`));
          }
        }
        return placed;
      })
      .catch((error) => logLine("warn", `multiview place: ${String(error)}`));
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, hidden, covered]);

  // While a page shows, its picture is kept fresh, so a layer never stands an old one in.
  useEffect(() => {
    const take = () => {
      for (const pane of panes) {
        if (!hidden && !isPageCovered(pane.tab) && opened.current.has(pane.tab)) {
          void engine.snapshot(pane.tab).then((picture) => (rememberSnapshot(pane.tab, picture), redraw((n) => n + 1)), () => undefined);
        }
      }
    };
    const first = setTimeout(take, 1200);
    const timer = setInterval(take, 2000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, hidden]);

  // When the stage goes, so does everything it placed.
  useEffect(() => () => void engine.place([]).catch(() => undefined), [engine]);

  const pane = (index: number) => {
    const { tab, url } = panes[index]!;
    const on = focused === tab;
    return (
      <div key={tab} data-mv-pane={index} style={{ display: "flex", minWidth: 0, minHeight: 0, flex: 1, flexDirection: "column" }}>
        <button
          type="button"
          data-mv-cap={index}
          onClick={() => void engine.place(getPageLayers().filter((layer) => !isPageCovered(layer.tab)).map(({ tab: placed, ...rect }) => ({ tab: placed, rect })), tab).catch(() => undefined)}
          style={{ height: CAP, flex: "none", padding: "0 10px", textAlign: "left", fontSize: 12, color: on ? "var(--ink)" : "var(--ink-muted)", borderTop: `2px solid ${on ? "var(--sage-deep, currentColor)" : "transparent"}`, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" }}
        >
          {index + 1} · {url}
        </button>
        <div ref={(element) => void (element === null ? slots.current.delete(tab) : slots.current.set(tab, element))} data-mv-slot={index} style={{ position: "relative", minHeight: 0, flex: 1, background: "var(--bone)" }}>
          {snapshotOf(tab) === undefined ? null : <img src={snapshotOf(tab)} alt="" draggable={false} data-mv-picture="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill" }} />}
        </div>
      </div>
    );
  };
  const column = (indexes: number[], share: number) => (
    <div style={{ display: "flex", minWidth: 0, flex: `${share} 1 0`, flexDirection: "column", gap: SEAM }}>{indexes.filter((index) => index < panes.length).map(pane)}</div>
  );
  const anchorOf = (index: number) => {
    const box = slots.current.get(panes[index]?.tab ?? "")?.getBoundingClientRect();
    return box === undefined ? null : new DOMRect(box.left + 24, box.top + 24, 1, 1);
  };
  return (
    <div data-mv-stage="" style={{ position: "fixed", inset: "40px 0 0 0", zIndex: 30, display: hidden ? "none" : "flex", gap: SEAM, padding: SEAM, background: "var(--paper, #fff)" }}>
      {panes.length === 4 ? [column([0, 2], ratio), column([1, 3], 1 - ratio)] : [column([0], ratio), column([1, 2], 1 - ratio)]}
      <AnchoredMenu actions={MENU} anchor={menuOver === null || hidden ? null : anchorOf(menuOver)} onClose={() => stage !== null && change({ ...stage, menuOver: null })} />
      <Modal open={modal && !hidden} onClose={() => stage !== null && change({ ...stage, modal: false })} label="A modal of the app" panelStyle={{ width: 360 }}>
        <p style={{ padding: 24, fontSize: 14 }}>A modal of the app, over every page.</p>
      </Modal>
    </div>
  );
}

function Host() {
  const shown = useSyncExternalStore(subscribe, () => stage);
  return shown === null ? null : <Panes {...shown} />;
}

/** Installs `window.__dadiMultiView` for the dev app; see its type. The stage is mounted inside the app's own root the first time it is asked for. */
export function installMultiView(): void {
  let root: Root | null = null;
  const mount = () => {
    if (root === null) {
      // Inside the app's root, not beside it: what is portalled into the body is a layer over the pages (`layers.ts`), and the stage is the ground under them.
      const host = document.createElement("div");
      host.setAttribute("data-mv-host", "");
      document.getElementById("root")!.append(host);
      root = createRoot(host);
      root.render(<Host />);
    }
  };
  const edit = (patch: Partial<Stage>) => (stage === null ? undefined : change({ ...stage, ...patch }));
  window.__dadiMultiView = {
    show: (urls) => {
      if (urls.length < 2 || urls.length > MAX_PLACED) {
        throw new Error(`two to ${MAX_PLACED} pages are shown at once, ${urls.length} were given`);
      }
      mount();
      change({ panes: urls.map((url, index) => ({ tab: `mv-${index}`, url })), hidden: false, menuOver: null, modal: false, ratio: urls.length === 3 ? 0.58 : 0.5 });
    },
    hide: (hidden = true) => edit({ hidden }),
    close: async () => {
      const panes = stage?.panes ?? [];
      change(null);
      await Promise.all(panes.map((pane) => browserEngine().close(pane.tab).catch(() => undefined)));
    },
    focus: async (index) => {
      const tab = stage?.panes[index]?.tab;
      if (tab !== undefined) {
        await browserEngine().place(getPageLayers().filter((layer) => !isPageCovered(layer.tab)).map(({ tab: placed, ...rect }) => ({ tab: placed, rect })), tab);
      }
    },
    menu: (index) => edit({ menuOver: index }),
    modal: (open) => edit({ modal: open }),
    ratio: (share) => edit({ ratio: Math.min(0.85, Math.max(0.15, share)) }),
    state: () => ({
      panes: (stage?.panes ?? []).map((pane) => ({ ...pane, rect: getPageLayers().find((layer) => layer.tab === pane.tab) ?? null, covered: isPageCovered(pane.tab), pictured: snapshotOf(pane.tab) !== undefined })).map(({ rect, ...rest }) => ({ ...rest, rect: rect === null ? null : { x: rect.x, y: rect.y, width: rect.width, height: rect.height } })),
      focused: focusedNow,
      hidden: stage?.hidden ?? false,
      menuOver: stage?.menuOver ?? null,
      modal: stage?.modal ?? false,
    }),
  };
}
