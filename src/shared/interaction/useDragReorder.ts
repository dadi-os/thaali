import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { endLinkDrag, trackLinkDrag, type LinkPayload } from "./linkDrag";

/** How far the pointer moves, in px, before a press becomes a drag. */
export const DRAG_PX = 5;
/** How close to the top or bottom of a scrolling region a drag must be, in px, before the region scrolls under it. */
const EDGE_PX = 36;
/** The fastest an edge scrolls, in px per frame. */
const EDGE_STEP_PX = 14;

/** Which side of a drop target the pointer is on: the insertion point lies before or after it along the drag's axis. */
export type DropEdge = "before" | "after";

/** Something being dragged: what it is, where the pointer is in the window, the target under it and whether that target will take it. */
export type DragGhost<Target> = {
  id: string;
  label: string;
  x: number;
  y: number;
  /** The target under the pointer, whether or not it takes the item. */
  target: Target | null;
  edge: DropEdge | null;
  /** The target under the pointer that takes the item; null when there is none or it refuses. */
  over: Target | null;
};

/** What {@link useDragReorder} is asked to do. */
export type DragReorderOptions<Target> = {
  /** Reads a target from a `data-drop` value; null for a value that names none of this drag's targets. */
  parseTarget: (key: string) => Target | null;
  /** Whether the target takes the item on that side. A refused target shows no hot state; the caller words why from `ghost.target`. */
  canDrop: (id: string, target: Target, edge: DropEdge) => boolean;
  /** Called when the item is released over a target that takes it. */
  onDrop: (id: string, target: Target, edge: DropEdge) => void;
  /** The line the items are laid out along: the edge is `before` in the upper half of a target for `y` and in the left half for `x`. Defaults to `y`. */
  axis?: "x" | "y";
  /** What a dragged item is as a link, or null for one that is not linkable. A linkable item can also be released on the composer, which inserts that link (see `linkDrag`). */
  link?: (id: string) => LinkPayload | null;
};

type Press = { id: string; label: string; x: number; y: number; dragging: boolean };

/**
 * Pointer dragging of an item onto `data-drop` targets, tracked on the window so an item that re-renders mid-drag does not lose it. It serves
 * reordering (the edge says where the item lands among its siblings) and dropping onto a target (the edge is ignored). A press on a control inside the item is the control's; a press that never moves
 * is left to the item's own click (a control marked `data-drag-through`, such as a row-wide toggle, lets the press through to the item); a drag shows a ghost at the pointer, the target under it as hot when it takes the item, and a scrolling
 * region (`.scroll`) under the pointer scrolls when the pointer nears its edge. Escape or a cancelled pointer ends the drag with no drop.
 * The click that ends a drag is swallowed through `wasDragged`. Every drag needs a keyboard path beside it, declared as an action.
 */
export function useDragReorder<Target>({ parseTarget, canDrop, onDrop, axis = "y", link }: DragReorderOptions<Target>) {
  const press = useRef<Press | null>(null);
  const swallow = useRef(false);
  const stop = useRef<(() => void) | null>(null);
  const [ghost, setGhost] = useState<DragGhost<Target> | null>(null);
  const latest = useRef({ parseTarget, canDrop, onDrop, axis, link });
  latest.current = { parseTarget, canDrop, onDrop, axis, link };

  useEffect(() => () => stop.current?.(), []);

  const targetAt = (x: number, y: number): { target: Target; edge: DropEdge } | null => {
    const { parseTarget: parse, axis: along } = latest.current;
    for (const node of document.elementsFromPoint(x, y)) {
      const holder = node.closest("[data-drop]");
      const key = holder?.getAttribute("data-drop");
      const target = key === undefined || key === null ? null : parse(key);
      if (holder !== null && target !== null) {
        const box = holder.getBoundingClientRect();
        const before = along === "y" ? y < box.top + box.height / 2 : x < box.left + box.width / 2;
        return { target, edge: before ? "before" : "after" };
      }
    }
    return null;
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>, id: string, label: string) => {
    const control = (event.target as Element).closest("button, a, input");
    if (event.button !== 0 || (control !== null && control !== event.currentTarget && !control.hasAttribute("data-drag-through"))) return;
    stop.current?.();
    press.current = { id, label, x: event.clientX, y: event.clientY, dragging: false };
    let pointer = { x: event.clientX, y: event.clientY };
    let frame = 0;

    const scrollEdge = () => {
      frame = 0;
      if (press.current?.dragging !== true) return;
      const region = document.elementsFromPoint(pointer.x, pointer.y).find((node) => node.classList.contains("scroll"));
      if (region === undefined) return;
      const box = region.getBoundingClientRect();
      const up = EDGE_PX - (pointer.y - box.top);
      const down = EDGE_PX - (box.bottom - pointer.y);
      const step = up > 0 ? -Math.min(1, up / EDGE_PX) * EDGE_STEP_PX : down > 0 ? Math.min(1, down / EDGE_PX) * EDGE_STEP_PX : 0;
      if (step !== 0) {
        region.scrollTop += step;
        frame = requestAnimationFrame(scrollEdge);
      }
    };

    const move = (e: PointerEvent) => {
      const current = press.current;
      if (current === null) return;
      if (!current.dragging && Math.hypot(e.clientX - current.x, e.clientY - current.y) < DRAG_PX) return;
      current.dragging = true;
      pointer = { x: e.clientX, y: e.clientY };
      const hit = targetAt(e.clientX, e.clientY);
      const takes = hit !== null && latest.current.canDrop(current.id, hit.target, hit.edge);
      setGhost({ id: current.id, label: current.label, x: e.clientX, y: e.clientY, target: hit?.target ?? null, edge: hit?.edge ?? null, over: takes ? hit.target : null });
      if (latest.current.link?.(current.id) != null) trackLinkDrag(current.label, e.clientX, e.clientY);
      if (frame === 0) frame = requestAnimationFrame(scrollEdge);
    };
    const keys = (e: KeyboardEvent) => {
      if (e.key === "Escape" && press.current?.dragging === true) {
        e.preventDefault();
        e.stopPropagation();
        finish(e, true);
      }
    };
    const finish = (e: Event, cancelled: boolean) => {
      stop.current?.();
      const current = press.current;
      press.current = null;
      if (current === null || !current.dragging) return;
      swallow.current = true;
      window.setTimeout(() => (swallow.current = false), 0);
      setGhost(null);
      const linked = latest.current.link?.(current.id) ?? null;
      const released = !cancelled && e.type === "pointerup" ? (e as PointerEvent) : null;
      if (linked !== null) endLinkDrag(released === null ? undefined : { x: released.clientX, y: released.clientY, markdown: linked.markdown });
      if (cancelled || e.type !== "pointerup") return;
      const up = e as PointerEvent;
      const hit = targetAt(up.clientX, up.clientY);
      if (hit !== null && latest.current.canDrop(current.id, hit.target, hit.edge)) latest.current.onDrop(current.id, hit.target, hit.edge);
    };
    const up = (e: PointerEvent) => finish(e, false);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("keydown", keys, true);
    stop.current = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("keydown", keys, true);
      if (frame !== 0) cancelAnimationFrame(frame);
      stop.current = null;
    };
  };

  return { ghost, wasDragged: () => swallow.current, onPointerDown };
}
