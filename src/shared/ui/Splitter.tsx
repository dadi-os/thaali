import { useEffect, useState, type KeyboardEvent, type PointerEvent } from "react";

/** The room a split's pane may take in a container: held between `min` and `max`, and `fallback` before it was ever dragged. */
export type SplitBounds = { min: number; max: number; fallback: number };

/** What {@link useSplit} needs. */
export type SplitOptions = {
  /** Where the chosen width is saved on this device (localStorage); the saved width is forgotten on reset. */
  storageKey: string;
  /** The width of what the pane sits in, in px, as the bounds ask for it (the window for the rail, the explorer's frame for its panes). */
  container: number;
  /** The pane's bounds in a container of that width. Evaluated at each render, so a pane never outgrows a shrinking container. */
  bounds: (container: number) => SplitBounds;
  /** Which edge of its pane the handle sits on: `start` for a pane at the left (its handle on its right edge), `end` for a pane at the right (its handle on its left edge). Defaults to `start`. */
  side?: "start" | "end";
  /** Arrow-key step in px, and with Shift. */
  step?: number;
  stepShift?: number;
};

/** A pane's width and its drag state: what a {@link Splitter} reads and writes. */
export type SplitState = {
  /** The pane's width in px, held to its bounds. */
  width: number;
  min: number;
  max: number;
  side: "start" | "end";
  step: number;
  stepShift: number;
  /** The edge is being dragged. */
  dragging: boolean;
  /** Set the width while dragging, or save it when the drag ends. */
  choose: (width: number, save: boolean) => void;
  setDragging: (dragging: boolean) => void;
  /** Go back to the default width and forget the saved one. */
  reset: () => void;
};

function loadChosen(key: string): number | null {
  const saved = localStorage.getItem(key);
  const width = saved === null ? NaN : Number(saved);
  return Number.isFinite(width) ? width : null;
}

/**
 * The width of one resizable pane: the saved choice (or the bounds' fallback) held between the bounds for the container it is in,
 * which it follows as that resizes. While it is dragged the page takes no text selection and shows the resize cursor.
 */
export function useSplit({ storageKey, container, bounds, side = "start", step = 16, stepShift = 64 }: SplitOptions): SplitState {
  const [chosen, setChosen] = useState<number | null>(() => loadChosen(storageKey));
  const [dragging, setDragging] = useState(false);
  const { min, max, fallback } = bounds(container);
  const hold = (width: number) => Math.max(min, Math.min(width, max));
  useEffect(() => {
    if (!dragging) {
      return undefined;
    }
    document.documentElement.classList.add("resizing");
    return () => document.documentElement.classList.remove("resizing");
  }, [dragging]);
  return {
    width: hold(chosen ?? fallback),
    min,
    max,
    side,
    step,
    stepShift,
    dragging,
    choose: (next, save) => {
      const held = hold(next);
      setChosen(held);
      if (save) {
        localStorage.setItem(storageKey, String(Math.round(held)));
      }
    },
    setDragging,
    reset: () => {
      setChosen(null);
      localStorage.removeItem(storageKey);
    },
  };
}

/** Props of {@link Splitter}. */
export type SplitterProps = {
  split: SplitState;
  /** The pane's name for assistive technology: "Resize conversation list". */
  label: string;
};

/**
 * The draggable edge of a pane, the one resizer of the app (the conversation rail, the file explorer's folder tree and its open
 * file): a 14 px hit area whose line and grip show on hover, focus and drag. It is a vertical separator inside a positioned
 * parent that is the pane: pointer drag with the pointer captured, ← and → (with Shift, further), Home and End move it, and a
 * double click resets it. The pane's width is `split.width`; the parent sizes itself from it.
 */
export function Splitter({ split, label }: SplitterProps) {
  const toEnd = split.side === "end";
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    split.setDragging(true);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!split.dragging) {
      return;
    }
    const pane = event.currentTarget.parentElement!.getBoundingClientRect();
    split.choose(toEnd ? pane.right - event.clientX : event.clientX - pane.left, false);
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (!split.dragging) {
      return;
    }
    event.currentTarget.releasePointerCapture(event.pointerId);
    split.setDragging(false);
    split.choose(split.width, true);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? split.stepShift : split.step;
    const wider = toEnd ? "ArrowLeft" : "ArrowRight";
    const narrower = toEnd ? "ArrowRight" : "ArrowLeft";
    const next = event.key === wider ? split.width + step : event.key === narrower ? split.width - step : event.key === "Home" ? split.min : event.key === "End" ? split.max : null;
    if (next !== null) {
      event.preventDefault();
      split.choose(next, true);
    }
  };
  return (
    <div
      className={split.dragging ? "rz drag" : "rz"}
      data-side={split.side}
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={Math.round(split.min)}
      aria-valuemax={Math.round(split.max)}
      aria-valuenow={Math.round(split.width)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
      onDoubleClick={split.reset}
    >
      <span className="rz-l" />
      <span className="rz-g" />
    </div>
  );
}
