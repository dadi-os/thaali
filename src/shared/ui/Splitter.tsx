import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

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
  /** `x` (the default) resizes a width with a vertical handle; `y` resizes a height with a horizontal one. Everything below calls the pane's extent its width either way. */
  axis?: "x" | "y";
  /** Arrow-key step in px, and with Shift. */
  step?: number;
  stepShift?: number;
  /**
   * Lets the pane collapse: released narrower than `below` px, or Enter on the handle, it collapses, and that choice is saved under `${storageKey}.collapsed`. The pane's
   * own collapsed form is the caller's to draw.
   */
  collapse?: { below: number };
  /** The pane cannot be open: the room it needs is not there. It reads as collapsed whatever was chosen, and the choice is kept for when the room returns. */
  noRoom?: boolean;
};

/** A pane's width and its drag state: what a {@link Splitter} reads and writes. */
export type SplitState = {
  /** The pane's width in px, held to its bounds. */
  width: number;
  min: number;
  max: number;
  side: "start" | "end";
  axis: "x" | "y";
  step: number;
  stepShift: number;
  /** The pane is collapsed, by choice or for lack of room. */
  collapsed: boolean;
  /** Whether the pane can collapse at all. */
  collapsible: boolean;
  /** Collapse or restore the pane and save the choice. */
  setCollapsed: (collapsed: boolean) => void;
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

function loadCollapsed(key: string): boolean {
  return localStorage.getItem(`${key}.collapsed`) === "1";
}

/**
 * The width of one resizable pane: the saved choice (or the bounds' fallback) held between the bounds for the container it is in,
 * which it follows as that resizes. While it is dragged the page takes no text selection and shows the resize cursor.
 */
export function useSplit({ storageKey, container, bounds, side = "start", axis = "x", step = 16, stepShift = 64, collapse, noRoom = false }: SplitOptions): SplitState {
  const [chosen, setChosen] = useState<number | null>(() => loadChosen(storageKey));
  const [chosenCollapsed, setChosenCollapsed] = useState(() => loadCollapsed(storageKey));
  const [dragging, setDragging] = useState(false);
  const below = collapse?.below;
  const { min, max, fallback } = bounds(container);
  const hold = (width: number) => Math.max(min, Math.min(width, max));
  useEffect(() => {
    if (!dragging) {
      return undefined;
    }
    document.documentElement.classList.add(axis === "x" ? "resizing" : "resizing-y");
    return () => document.documentElement.classList.remove("resizing", "resizing-y");
  }, [dragging, axis]);
  const setCollapsed = (next: boolean) => {
    setChosenCollapsed(next);
    if (next) {
      localStorage.setItem(`${storageKey}.collapsed`, "1");
    } else {
      localStorage.removeItem(`${storageKey}.collapsed`);
    }
  };
  return {
    width: hold(chosen ?? fallback),
    min,
    max,
    side,
    axis,
    step,
    stepShift,
    collapsed: below !== undefined && (chosenCollapsed || noRoom),
    collapsible: below !== undefined,
    setCollapsed,
    dragging,
    choose: (next, save) => {
      if (save && below !== undefined && next < below) {
        setCollapsed(true);
        return;
      }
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
      setCollapsed(false);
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
 * parent that is the pane: pointer drag with the pointer captured, the arrows along its axis (with Shift, further), Home and End move it, a
 * double click resets it, and a pane that can collapse collapses when released narrower than its threshold or on Enter. The pane's width is `split.width`; the parent sizes itself from it.
 */
export function Splitter({ split, label }: SplitterProps) {
  const toEnd = split.side === "end";
  const vertical = split.axis === "y";
  const raw = useRef(split.width);
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    raw.current = split.width;
    split.setDragging(true);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!split.dragging) {
      return;
    }
    const pane = event.currentTarget.parentElement!.getBoundingClientRect();
    raw.current = vertical ? (toEnd ? pane.bottom - event.clientY : event.clientY - pane.top) : toEnd ? pane.right - event.clientX : event.clientX - pane.left;
    split.choose(raw.current, false);
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (!split.dragging) {
      return;
    }
    event.currentTarget.releasePointerCapture(event.pointerId);
    split.setDragging(false);
    split.choose(raw.current, true);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? split.stepShift : split.step;
    if (event.key === "Enter" && split.collapsible) {
      event.preventDefault();
      split.setCollapsed(true);
      return;
    }
    const wider = vertical ? (toEnd ? "ArrowUp" : "ArrowDown") : toEnd ? "ArrowLeft" : "ArrowRight";
    const narrower = vertical ? (toEnd ? "ArrowDown" : "ArrowUp") : toEnd ? "ArrowRight" : "ArrowLeft";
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
      data-axis={split.axis}
      role="separator"
      tabIndex={0}
      aria-orientation={vertical ? "horizontal" : "vertical"}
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
