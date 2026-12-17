import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useContextActions } from "../../../shared/interaction/contextMenu";
import type { ActionList } from "../../../shared/interaction/actions";
import { modifiersOf, useKeyCapture } from "../../../shared/interaction/capture";
import { logLine } from "../../../shared/lib/log";
import type { NasWebTab } from "../../../types/nas";
import { browserKeyActivity, type BrowserActivity } from "../../agents/takeover/activity";
import { announceTracker, createLatencyTracker } from "./latency";
import { createInputPipe, type InputPipe } from "./inputPipe";
import type { PointerButton, PointerMessage, Unstamped } from "./protocol";
import { createScrollPredictor } from "./scroll";
import type { Session } from "./session";
import { acceptsInput, type ViewerStatus } from "./status";

/** The CSS cursors a page may ask for; anything else (and a `cursor: url(...)` the server sends as `auto`) is the default arrow. */
const CURSORS = new Set(["default", "pointer", "text", "crosshair", "grab", "grabbing", "not-allowed", "move", "wait", "progress", "help", "zoom-in", "zoom-out", "ew-resize", "ns-resize", "nwse-resize", "nesw-resize", "col-resize", "row-resize", "vertical-text", "copy", "alias", "cell", "context-menu", "no-drop", "all-scroll"]);

/** The CSS cursor for the shape a page reported: drawn by the system at the pointer, so it never lags the hand. */
export function cursorFor(shape: string): string {
  return CURSORS.has(shape) ? shape : "default";
}

const BUTTONS: Record<number, PointerButton> = { 0: "left", 1: "middle", 2: "right" };

/** px a wheel `deltaMode` unit stands for: a line is about 16 px, a page about the viewport's height. */
function wheelPixels(event: WheelEvent, viewportHeight: number): { x: number; y: number } {
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewportHeight : 1;
  return { x: event.deltaX * unit, y: event.deltaY * unit };
}

/** What the viewport needs from the viewer around it. */
export type ViewportProps = {
  tab: Pick<NasWebTab, "id" | "snapshot_version">;
  session: Session | null;
  status: ViewerStatus;
  /** Input reaches the page from this viewer: nothing operates the tab, or the person took over. */
  driving: boolean;
  /** The page is clicked or a key pressed while the tab is frozen: wake it. */
  onWake: () => void;
  /** What the person did, counted for a helper's hand-back summary. */
  onActivity: (event: BrowserActivity) => void;
  /** The tab's snapshot address, drawn until a frame replaces it. */
  poster: string | null;
  /** The reduced menu a right click offers over the page. */
  pageActions: () => ActionList;
  /** The element the picture fills, so popovers can anchor to a point in the page. */
  boxRef: RefObject<HTMLDivElement | null>;
  /** Rises over the page: status, prompts, popovers. */
  children?: ReactNode;
};

/**
 * The tab's picture and the input that drives it, and nothing else of the browser: a canvas the session's frames are drawn on, with the snapshot beneath it as the poster
 * until the first frame, a hidden text field that takes the keyboard (see `useKeyCapture`), and pointer and wheel capture. Pointer moves and wheel deltas leave once per animation frame; buttons and
 * keys leave at once, in order, behind any held move. The cursor is the system's, set from the page's reported shape. The tab is told the viewport's size whenever it changes.
 * Clicking a frozen tab wakes it; a tab a helper is working in only watches.
 */
export function Viewport({ tab, session, status, driving, onWake, onActivity, poster, pageActions, boxRef: box, children }: ViewportProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const pipe = useRef<InputPipe | null>(null);
  const [cursor, setCursor] = useState("default");
  const [drawn, setDrawn] = useState(false);
  const [lead, setLead] = useState(0);
  const input = driving && acceptsInput(status);
  const latest = useRef({ input, onWake, onActivity, status });
  latest.current = { input, onWake, onActivity, status };
  const context = useContextActions(pageActions);

  useEffect(() => {
    setDrawn(false);
  }, [tab.id, session]);

  useEffect(() => {
    const element = canvas.current;
    if (session === null || element === null) {
      pipe.current = null;
      return undefined;
    }
    const tracker = createLatencyTracker();
    announceTracker(tracker);
    const predictor = createScrollPredictor(session.capabilities.scrollBleed);
    const made = createInputPipe({
      send: (message) => session.sendInput(message),
      now: () => performance.now(),
      schedule: (flush) => requestAnimationFrame(flush),
      cancel: (handle) => cancelAnimationFrame(handle),
      onStamp: (message) => tracker.stamp(message, performance.now()),
    });
    pipe.current = made;
    const drawFrame = session.onFrame((frame) => {
      const context2d = element.getContext("2d");
      if (context2d !== null) {
        context2d.drawImage(frame.image, 0, 0, element.width, element.height);
      }
      setDrawn(true);
      tracker.shown(performance.now());
    });
    const hearMeta = session.onMeta((meta) => {
      if (meta.t === "cursor") {
        setCursor(cursorFor(meta.cursor));
      } else if (meta.t === "frame") {
        tracker.ack(meta.ack_seq);
        setLead(predictor.confirm(meta.scroll_y));
      } else if (meta.t === "ack") {
        tracker.ack(meta.ack_seq);
      }
    });
    const wheel = (event: WheelEvent): void => {
      event.preventDefault();
      if (!latest.current.input) {
        return;
      }
      const rect = element.getBoundingClientRect();
      const { x, y } = wheelPixels(event, rect.height);
      latest.current.onActivity({ type: "scroll" });
      setLead(predictor.predict(-y));
      made.pointer({ t: "wheel", x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height, button: "none", buttons: event.buttons, click_count: 0, delta_x: x, delta_y: y, modifiers: modifiersOf(event) });
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => {
      element.removeEventListener("wheel", wheel);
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
    const holder = box.current;
    const element = canvas.current;
    if (holder === null || element === null) {
      return undefined;
    }
    let size = { width: 0, height: 0, dpr: 0 };
    const measure = (): void => {
      const rect = holder.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const next = { width: Math.round(rect.width), height: Math.round(rect.height), dpr };
      if (next.width === 0 || next.height === 0 || (next.width === size.width && next.height === size.height && next.dpr === size.dpr)) {
        return;
      }
      size = next;
      element.width = Math.round(next.width * dpr);
      element.height = Math.round(next.height * dpr);
      pipe.current?.discrete({ t: "viewport", ...next });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(holder);
    measure();
    return () => observer.disconnect();
  }, [session]);

  useEffect(() => {
    if (input) {
      field.current?.focus({ preventScroll: true });
    }
  }, [input]);

  useKeyCapture(field, {
    driving: input,
    onKey: (key) => {
      const activity = browserKeyActivity({ key: key.key, ctrlKey: (key.modifiers & 2) !== 0, altKey: (key.modifiers & 1) !== 0, metaKey: (key.modifiers & 4) !== 0, shiftKey: (key.modifiers & 8) !== 0 });
      if (key.t === "key_down" && activity !== null) {
        onActivity(activity);
      }
      pipe.current?.discrete(key);
    },
    onText: (text) => {
      onActivity({ type: "type", chars: [...text].length });
      pipe.current?.discrete({ t: "text", text });
    },
    onComposition: (composition) => pipe.current?.discrete({ t: "composition", ...composition }),
  });

  const pointer = (event: React.PointerEvent<HTMLCanvasElement>, kind: PointerMessage["t"]): Unstamped<PointerMessage> => {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      t: kind,
      x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
      button: kind === "move" ? "none" : (BUTTONS[event.button] ?? "none"),
      buttons: event.buttons,
      click_count: kind === "move" ? 0 : Math.max(1, event.detail),
      delta_x: 0,
      delta_y: 0,
      modifiers: modifiersOf(event),
    };
  };

  return (
    <div ref={box} className="relative min-h-0 flex-1 overflow-hidden bg-bone" style={{ cursor: input ? cursor : "default" }} data-viewport {...context}>
      {poster === null ? null : <img src={poster} alt="" draggable={false} className="absolute inset-0 size-full object-cover object-top" style={{ opacity: drawn && (status.kind === "live" || status.kind === "reconnecting") ? 0 : 1, transition: "opacity var(--fast) var(--ease)" }} />}
      <canvas
        ref={canvas}
        aria-label="Page"
        className="absolute inset-0 size-full touch-none"
        style={{ opacity: drawn && (status.kind === "live" || status.kind === "reconnecting") ? 1 : 0, transform: lead === 0 ? undefined : `translateY(${lead}px)` }}
        onPointerDown={(event) => {
          if (status.kind === "frozen" || status.kind === "wake-refused") {
            onWake();
            return;
          }
          field.current?.focus({ preventScroll: true });
          if (!input) {
            return;
          }
          event.currentTarget.setPointerCapture(event.pointerId);
          onActivity({ type: "click" });
          pipe.current?.discrete(pointer(event, "down"));
        }}
        onPointerMove={(event) => {
          if (input) {
            pipe.current?.pointer(pointer(event, "move"));
          }
        }}
        onPointerUp={(event) => {
          if (input) {
            pipe.current?.discrete(pointer(event, "up"));
          }
        }}
      />
      <textarea ref={field} aria-label="Keyboard input for the page" tabIndex={-1} autoCapitalize="off" autoCorrect="off" spellCheck={false} className="pointer-events-none absolute top-0 left-0 size-px resize-none opacity-0" />
      {children}
    </div>
  );
}
