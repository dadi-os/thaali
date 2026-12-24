import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useContextActions } from "../../../shared/interaction/contextMenu";
import type { ActionList } from "../../../shared/interaction/actions";
import { modifiersOf, useKeyCapture } from "../../../shared/interaction/capture";
import { logLine } from "../../../shared/lib/log";
import type { NasWebTab } from "../../../types/nas";
import { pictureRect, pointOnPage, panBy, routeWheel, zoomTo, type Size, type View } from "./fit";
import type { TabInterrupt } from "./interrupt";
import { announceTracker, createLatencyTracker } from "./latency";
import { createInputPipe, type InputPipe } from "./inputPipe";
import type { PointerButton, PointerMessage, Unstamped } from "./protocol";
import type { Session } from "./session";
import { acceptsInput, type ViewerStatus } from "./status";

/** The CSS cursors a page may ask for; anything else (and a `cursor: url(...)` the server sends as `auto`) is the default arrow. */
const CURSORS = new Set(["default", "pointer", "text", "crosshair", "grab", "grabbing", "not-allowed", "move", "wait", "progress", "help", "zoom-in", "zoom-out", "ew-resize", "ns-resize", "nwse-resize", "nesw-resize", "col-resize", "row-resize", "vertical-text", "copy", "alias", "cell", "context-menu", "no-drop", "all-scroll"]);

/** The CSS cursor for the shape a page reported: drawn by the system at the pointer, so it never lags the hand. */
export function cursorFor(shape: string): string {
  return CURSORS.has(shape) ? shape : "default";
}

const BUTTONS: Record<number, PointerButton> = { 0: "left", 1: "middle", 2: "right" };

/** px a wheel `deltaMode` unit stands for: a line is about 16 px, a page about the region's height. */
function wheelPixels(event: WheelEvent, viewportHeight: number): { x: number; y: number } {
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewportHeight : 1;
  return { x: event.deltaX * unit, y: event.deltaY * unit };
}

/** What the viewport needs from the viewer around it. */
export type ViewportProps = {
  tab: Pick<NasWebTab, "id" | "snapshot_version">;
  session: Session | null;
  status: ViewerStatus;
  /** Input reaches the page from this viewer: no helper is working in the tab and nothing waits on an answer. */
  input: boolean;
  /** The page is clicked or a key pressed while the tab is frozen: wake it. */
  onWake: () => void;
  /** The tab's snapshot address, drawn until a frame replaces it. */
  poster: string | null;
  /** The reduced menu a right click offers over the page. */
  pageActions: () => ActionList;
  /** The element the picture is fitted in (it is measured, so the viewer can lay the picture out and anchor popovers to a point of it). */
  boxRef: RefObject<HTMLDivElement | null>;
  /** The measured size of that element, the size of the page as the frames report it, and how the picture is zoomed and moved in it. */
  region: Size;
  page: Size;
  view: View;
  onView: (view: View) => void;
  /** Called with the size of the first frame and each change of it. */
  onPage: (page: Size) => void;
  /** The hover-to-interrupt state of a tab a helper works in; omitted where the picture is only a preview. */
  interrupt?: TabInterrupt;
  /** Rises over the page: status, prompts, popovers. */
  children?: ReactNode;
};

/** The sign that interrupts a working helper: a small stop chip low in the page, seen only while the pointer is over a tab a helper is working in. The page itself is left as it is. */
export function InterruptSign({ interrupt }: { interrupt: TabInterrupt }) {
  const stopping = interrupt.state === "stopping";
  const shown = interrupt.state === "armed" || stopping;
  return (
    <button
      type="button"
      aria-label={stopping ? "Stopping the helper" : "Interrupt the helper"}
      title={stopping ? "Stopping after this action" : "Interrupt the helper"}
      tabIndex={shown ? 0 : -1}
      disabled={stopping}
      onClick={interrupt.interrupt}
      className="web-interrupt ui-trans absolute bottom-3 left-1/2 flex h-8 -translate-x-1/2 items-center gap-2 rounded-full pr-3.5 pl-3 text-[12.5px] font-medium outline-none"
      data-shown={shown ? "" : undefined}
      data-stopping={stopping ? "" : undefined}
    >
      <span className={`size-2.5 rounded-[3px] bg-current ${stopping ? "dot-pulse" : ""}`} aria-hidden />
      {stopping ? "Stopping" : "Interrupt"}
    </button>
  );
}

/**
 * The tab's picture and the input that drives it, and nothing else of the browser. Every tab is rendered at one size and drawn here scaled to fit its region, with black bars where it does not fill it; zoom
 * and pan are this side's alone (`fit.ts`). A canvas takes the session's frames over the snapshot, which stands in until the first; a hidden text field takes the keyboard (see `useKeyCapture`); pointer and wheel
 * are mapped through the picture's rectangle to fractions of the page. Pointer moves and wheel deltas leave once per animation frame; buttons and keys leave at once, in order, behind any held move.
 * The cursor is the system's, set from the page's reported shape. The wheel moves a zoomed picture first and scrolls the page with the rest; Command or Control with the wheel zooms about the pointer. While a helper
 * works in the tab nothing reaches the page: hovering it grays it and shows the interrupt sign. Clicking a frozen tab wakes it.
 */
export function Viewport({ tab, session, status, input: allowed, onWake, poster, pageActions, boxRef: box, region, page, view, onView, onPage, interrupt, children }: ViewportProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const pipe = useRef<InputPipe | null>(null);
  const grab = useRef<{ x: number; y: number; view: View } | null>(null);
  const [cursor, setCursor] = useState("default");
  const [drawn, setDrawn] = useState(false);
  const input = allowed && acceptsInput(status);
  const rect = pictureRect(region, page, view);
  const latest = useRef({ input, onWake, status, region, page, view, onView, onPage });
  latest.current = { input, onWake, status, region, page, view, onView, onPage };
  const context = useContextActions(pageActions);

  useEffect(() => {
    setDrawn(false);
  }, [tab.id, session]);

  useEffect(() => {
    const element = canvas.current;
    const area = surface.current;
    if (session === null || element === null || area === null) {
      pipe.current = null;
      return undefined;
    }
    const tracker = createLatencyTracker();
    announceTracker(tracker);
    const made = createInputPipe({
      send: (message) => session.sendInput(message),
      now: () => performance.now(),
      schedule: (flush) => requestAnimationFrame(flush),
      cancel: (handle) => cancelAnimationFrame(handle),
      onStamp: (message) => tracker.stamp(message, performance.now()),
    });
    pipe.current = made;
    const drawFrame = session.onFrame((frame) => {
      if (element.width !== frame.width || element.height !== frame.height) {
        element.width = frame.width;
        element.height = frame.height;
        latest.current.onPage({ width: frame.width, height: frame.height });
      }
      element.getContext("2d")?.drawImage(frame.image, 0, 0, frame.width, frame.height);
      setDrawn(true);
      tracker.shown(performance.now());
    });
    const hearMeta = session.onMeta((meta) => {
      if (meta.t === "cursor") {
        setCursor(cursorFor(meta.cursor));
      } else if (meta.t === "frame" || meta.t === "ack") {
        tracker.ack(meta.ack_seq);
      }
    });
    const wheel = (event: WheelEvent): void => {
      event.preventDefault();
      const { region: size, page: shape, view: held, input: driving, onView: setView } = latest.current;
      const bounds = area.getBoundingClientRect();
      const at = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
      if (event.ctrlKey || event.metaKey) {
        setView(zoomTo(size, shape, held, held.zoom * Math.exp(-event.deltaY * 0.01), at));
        return;
      }
      const delta = wheelPixels(event, bounds.height);
      const routed = routeWheel(size, shape, held, delta);
      if (routed.view !== held && (routed.view.x !== held.x || routed.view.y !== held.y)) {
        setView(routed.view);
      }
      if (driving && (routed.page.x !== 0 || routed.page.y !== 0)) {
        const over = pointOnPage(pictureRect(size, shape, routed.view), at, true)!;
        made.pointer({ t: "wheel", x: over.x, y: over.y, button: "none", buttons: event.buttons, click_count: 0, delta_x: routed.page.x, delta_y: routed.page.y, modifiers: modifiersOf(event) });
      }
    };
    area.addEventListener("wheel", wheel, { passive: false });
    return () => {
      area.removeEventListener("wheel", wheel);
      drawFrame();
      hearMeta();
      made.dispose();
      pipe.current = null;
      const summary = tracker.summary();
      if (summary.count > 0) {
        logLine("info", `click-to-photon p50 ${summary.p50} ms, p95 ${summary.p95} ms over ${summary.count} inputs`, "browser_latency");
      }
    };
  }, [session]);

  useEffect(() => {
    if (input) {
      field.current?.focus({ preventScroll: true });
    }
  }, [input]);

  useKeyCapture(field, {
    driving: input,
    onKey: (key) => pipe.current?.discrete(key),
    onText: (text) => pipe.current?.discrete({ t: "text", text }),
    onComposition: (composition) => pipe.current?.discrete({ t: "composition", ...composition }),
  });

  const pointer = (event: React.PointerEvent<HTMLElement>, kind: PointerMessage["t"]): Unstamped<PointerMessage> | null => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const where = pointOnPage(pictureRect(region, page, view), { x: event.clientX - bounds.left, y: event.clientY - bounds.top }, kind !== "down");
    return where === null
      ? null
      : {
          t: kind,
          x: where.x,
          y: where.y,
          button: kind === "move" ? "none" : (BUTTONS[event.button] ?? "none"),
          buttons: event.buttons,
          click_count: kind === "move" ? 0 : Math.max(1, event.detail),
          delta_x: 0,
          delta_y: 0,
          modifiers: modifiersOf(event),
        };
  };
  const shown = drawn && (status.kind === "live" || status.kind === "reconnecting");
  const fill = { left: rect.x, top: rect.y, width: rect.width, height: rect.height };

  return (
    <div ref={box} className="relative min-h-0 flex-1 overflow-hidden bg-black" style={{ cursor: input ? cursor : "default" }} data-viewport {...context} {...interrupt?.hover}>
      <div className="absolute" style={fill}>
        {poster === null ? null : <img src={poster} alt="" draggable={false} className="absolute inset-0 size-full" style={{ opacity: shown ? 0 : 1, transition: "opacity var(--fast) var(--ease)" }} />}
        <canvas ref={canvas} aria-label="Page" className="absolute inset-0 size-full" style={{ opacity: shown ? 1 : 0 }} />
      </div>
      <div
        ref={surface}
        className="absolute inset-0 touch-none"
        onPointerDown={(event) => {
          if (status.kind === "frozen" || status.kind === "wake-refused") {
            onWake();
            return;
          }
          field.current?.focus({ preventScroll: true });
          const panning = event.button === 1 || (!input && event.button === 0 && view.zoom > 1);
          if (panning) {
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            grab.current = { x: event.clientX, y: event.clientY, view };
            return;
          }
          const message = input ? pointer(event, "down") : null;
          if (message !== null) {
            event.currentTarget.setPointerCapture(event.pointerId);
            pipe.current?.discrete(message);
          }
        }}
        onPointerMove={(event) => {
          if (grab.current !== null) {
            onView(panBy(region, page, grab.current.view, event.clientX - grab.current.x, event.clientY - grab.current.y));
          } else if (input) {
            const message = pointer(event, "move");
            if (message !== null) {
              pipe.current?.pointer(message);
            }
          }
        }}
        onPointerUp={(event) => {
          if (grab.current !== null) {
            grab.current = null;
          } else if (input) {
            const message = pointer(event, "up");
            if (message !== null) {
              pipe.current?.discrete(message);
            }
          }
        }}
      />
      <textarea ref={field} aria-label="Keyboard input for the page" tabIndex={-1} autoCapitalize="off" autoCorrect="off" spellCheck={false} className="pointer-events-none absolute top-0 left-0 size-px resize-none opacity-0" />
      {children}
      {interrupt === undefined || interrupt.state === "interactive" ? null : <InterruptSign interrupt={interrupt} />}
    </div>
  );
}
