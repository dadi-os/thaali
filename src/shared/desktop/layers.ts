import { overlaysAvailable } from "./overlay";

/** A rectangle in window coordinates. */
export type LayerRect = { x: number; y: number; width: number; height: number };

/** How a layer that sits over the page region is drawn: in the app's own DOM, or in an overlay view above the native page. */
export type LayerRoute = "dom" | "overlay";

let page: LayerRect | null = null;
const listeners = new Set<() => void>();

/** Where the native page view is on screen right now, or null while none is shown. Whoever shows a local page reports it. */
export function setPageLayer(next: LayerRect | null): void {
  const same = page === next || (page !== null && next !== null && page.x === next.x && page.y === next.y && page.width === next.width && page.height === next.height);
  if (same) {
    return;
  }
  page = next;
  listeners.forEach((listener) => listener());
}

/** The page view's rectangle, or null. */
export function getPageLayer(): LayerRect | null {
  return page;
}

/** Listens for the page view appearing, moving or going; returns the unsubscribe function. */
export function subscribePageLayer(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Whether two rectangles share any area. */
export function overlaps(a: LayerRect, b: LayerRect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * Where a layer is drawn. The native page view is always above the app's own DOM, so a layer whose rectangle meets the page view cannot be drawn
 * there: it goes to an overlay view above the page, which the desktop app has. Anything else stays in the DOM, where it belongs.
 */
export function routeLayer(layer: LayerRect, pageRect: LayerRect | null, canOverlay: boolean): LayerRoute {
  return canOverlay && pageRect !== null && overlaps(layer, pageRect) ? "overlay" : "dom";
}

/** {@link routeLayer} for the page and platform as they are now. */
export function routeNow(layer: LayerRect): LayerRoute {
  return routeLayer(layer, page, overlaysAvailable());
}

/** What counts as a layer over the page besides whatever a portal adds to the body: the shared primitives mark themselves by role or class. */
const LAYER_SELECTOR = '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[role="tooltip"],.modal-scrim,.floating';

const rectOf = (el: Element): LayerRect => {
  const box = el.getBoundingClientRect();
  return { x: box.left, y: box.top, width: box.width, height: box.height };
};

/** Whether an element is drawn and takes the pointer: a transparent or click-through wrapper (a tooltip host, an empty portal) covers nothing. */
function isDrawn(el: Element): boolean {
  const style = getComputedStyle(el);
  return style.display !== "none" && style.visibility !== "hidden" && style.pointerEvents !== "none" && (style.opacity === "" || Number(style.opacity) > 0);
}

/**
 * Whether any popover, menu, tooltip or modal of the app is drawn over the page view `pageRect`. A layer is anything the app portals into the body (every
 * primitive does) or marks by role, so nothing has to register: a new primitive is covered the day it is written. Elements with no size are not drawn.
 */
export function coversPage(root: ParentNode, body: HTMLElement, pageRect: LayerRect | null): boolean {
  if (pageRect === null) {
    return false;
  }
  const portals = [...body.children].filter((el) => el.id !== "root" && !["SCRIPT", "STYLE", "LINK"].includes(el.tagName));
  const found = [...portals.flatMap((el) => [el, ...el.querySelectorAll("*")]), ...root.querySelectorAll(LAYER_SELECTOR)];
  return found.slice(0, 600).some((el) => {
    const rect = rectOf(el);
    return rect.width > 0 && rect.height > 0 && overlaps(rect, pageRect) && isDrawn(el);
  });
}

let covered = false;
let coveredAt = 0;

/** When the page was last found covered, from `performance.now()`: the start of the time a layer takes to be drawn over the page. */
export function coveredSince(): number {
  return coveredAt;
}
const coverListeners = new Set<() => void>();

/** Whether something of the app is drawn over the page view now; it changes as layers open, close and move. */
export function isPageCovered(): boolean {
  return covered;
}

/** Listens for the page becoming covered or clear; returns the unsubscribe function. */
export function subscribeCovered(listener: () => void): () => void {
  coverListeners.add(listener);
  return () => void coverListeners.delete(listener);
}

/** Looks again at what covers the page and tells listeners if the answer changed. */
export function checkCovered(): void {
  const next = coversPage(document, document.body, page);
  if (next !== covered) {
    covered = next;
    coveredAt = performance.now();
    coverListeners.forEach((listener) => listener());
  }
}

/** Watches the document for layers coming and going, for as long as the app runs. Returns the function that stops it. */
export function watchLayers(): () => void {
  let frame = 0;
  const later = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(checkCovered);
  };
  // A layer is found in the same task that draws it, before the frame is painted, so the page can stand down on that frame (the frame check stays for layers that move or fade in).
  const now = () => {
    queueMicrotask(checkCovered);
    later();
  };
  const observer = new MutationObserver(now);
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class", "role"] });
  const unsubscribe = subscribePageLayer(later);
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    unsubscribe();
  };
}
