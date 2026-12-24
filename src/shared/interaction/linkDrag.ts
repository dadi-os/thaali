import { useSyncExternalStore, type PointerEvent as ReactPointerEvent } from "react";

/** The attribute that marks a surface that takes a dropped link (the composer's field). */
export const LINK_DROP_ATTR = "data-link-drop";

/** What a dragged thing becomes when dropped on a composer: its name for the ghost, and the Markdown link inserted. */
export type LinkPayload = { label: string; markdown: string };

/** A link drag in progress: where the pointer is, and whether it is over a surface that takes it. `ghost` is false when the source draws its own ghost (a sidebar row). */
export type LinkDragState = { label: string; x: number; y: number; over: boolean; ghost: boolean };

/** How far the pointer moves, in px, before a press becomes a drag. */
const DRAG_PX = 5;

let state: LinkDragState | null = null;
const watchers = new Set<() => void>();
const drops = new Set<(markdown: string) => void>();

function publish(next: LinkDragState | null): void {
  state = next;
  for (const watcher of watchers) {
    watcher();
  }
}

function overSurface(x: number, y: number): boolean {
  return document.elementsFromPoint(x, y).some((node) => node.closest(`[${LINK_DROP_ATTR}]`) !== null);
}

/** The link drag in progress, or null; re-renders as the pointer moves. */
export function useLinkDrag(): LinkDragState | null {
  return useSyncExternalStore(
    (watch) => {
      watchers.add(watch);
      return () => void watchers.delete(watch);
    },
    () => state,
  );
}

/** Listens for a link dropped on a surface marked {@link LINK_DROP_ATTR}; returns the unsubscribe function. */
export function onLinkDrop(listener: (markdown: string) => void): () => void {
  drops.add(listener);
  return () => void drops.delete(listener);
}

/** Reports the pointer of a drag whose source draws its own ghost (see `useDragReorder`'s `link`), so a surface can show it is hot. */
export function trackLinkDrag(label: string, x: number, y: number, ghost = false): void {
  publish({ label, x, y, over: overSurface(x, y), ghost });
}

/** Ends a drag; given where the pointer was released and what was dragged, a release over a surface that takes it is delivered to the listeners. */
export function endLinkDrag(release?: { x: number; y: number; markdown: string }): void {
  publish(null);
  if (release !== undefined && overSurface(release.x, release.y)) {
    for (const listener of drops) {
      listener(release.markdown);
    }
  }
}

/**
 * Starts a link drag from a press on a row, a tab or a result: put it on `onPointerDown`. A press that never moves stays the row's own click; one that moves shows the ghost, the composer
 * lights as the pointer reaches it, and releasing there inserts `payload.markdown`; releasing anywhere else, or pressing Escape, drops nothing. Nothing starts while no composer is on screen. The click that ends a
 * drag is swallowed. The keyboard path to the same link is the `@` menu.
 */
export function pressLink(event: ReactPointerEvent<HTMLElement>, payload: LinkPayload): void {
  const control = (event.target as Element).closest("button, a, input");
  if (event.button !== 0 || (control !== null && control !== event.currentTarget && !control.hasAttribute("data-drag-through")) || document.querySelector(`[${LINK_DROP_ATTR}]`) === null) {
    return;
  }
  const start = { x: event.clientX, y: event.clientY };
  let dragging = false;
  const move = (e: PointerEvent) => {
    if (!dragging && Math.hypot(e.clientX - start.x, e.clientY - start.y) < DRAG_PX) {
      return;
    }
    dragging = true;
    document.body.style.userSelect = "none";
    trackLinkDrag(payload.label, e.clientX, e.clientY, true);
  };
  const keys = (e: KeyboardEvent) => {
    if (e.key === "Escape" && dragging) {
      e.preventDefault();
      e.stopPropagation();
      finish(e);
    }
  };
  const finish = (e: Event) => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", finish);
    window.removeEventListener("pointercancel", finish);
    window.removeEventListener("keydown", keys, true);
    if (!dragging) {
      return;
    }
    document.body.style.userSelect = "";
    const swallow = (click: Event) => click.stopPropagation();
    window.addEventListener("click", swallow, { capture: true, once: true });
    window.setTimeout(() => window.removeEventListener("click", swallow, true), 0);
    const up = e.type === "pointerup" ? (e as PointerEvent) : null;
    endLinkDrag(up === null ? undefined : { x: up.clientX, y: up.clientY, markdown: payload.markdown });
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", finish);
  window.addEventListener("pointercancel", finish);
  window.addEventListener("keydown", keys, true);
}

/** The type a link carries in a native drag (an editor selection), beside its plain text. */
export const LINK_DRAG_TYPE = "application/x-dadi-link";
