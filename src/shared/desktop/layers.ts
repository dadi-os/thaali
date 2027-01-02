import { logLine } from "../lib/log";
import { layeringRegions, type Regions, type RegionShape } from "./browser";
import { layeredActive, subscribeLayered } from "./layered";

/** A rectangle in window coordinates. */
export type LayerRect = { x: number; y: number; width: number; height: number };

/** How a layer that sits over the page region is drawn: in the app's own DOM, or in an overlay view above the native page. */
export type LayerRoute = "dom" | "overlay";

/** One native page view on screen: the tab whose page it shows, and where it is. */
export type PageLayer = LayerRect & { tab: string };

let pages: readonly PageLayer[] = [];
let bounds: LayerRect | null = null;
const listeners = new Set<() => void>();

const sameRect = (a: LayerRect | null, b: LayerRect | null) => a === b || (a !== null && b !== null && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height);

/** The rectangle that holds every one of `rects`, or null for none. */
function around(rects: readonly LayerRect[]): LayerRect | null {
  if (rects.length === 0) {
    return null;
  }
  const x = Math.min(...rects.map((rect) => rect.x));
  const y = Math.min(...rects.map((rect) => rect.y));
  return { x, y, width: Math.max(...rects.map((rect) => rect.x + rect.width)) - x, height: Math.max(...rects.map((rect) => rect.y + rect.height)) - y };
}

/**
 * Where `tab`'s native page view is on screen right now, or null when it is not. Whoever shows a local page reports it, one call a page: several pages on
 * screen at once are several layers, each covered and uncovered on its own.
 */
export function setPageLayer(tab: string, next: LayerRect | null): void {
  const held = pages.find((layer) => layer.tab === tab);
  if (sameRect(held ?? null, next)) {
    return;
  }
  const others = pages.filter((layer) => layer.tab !== tab);
  pages = next === null ? others : [...others, { tab, x: next.x, y: next.y, width: next.width, height: next.height }];
  const box = around(pages);
  bounds = sameRect(bounds, box) ? bounds : box;
  listeners.forEach((listener) => listener());
}

/** Every native page view on screen, in the order they were first reported. The same array until one appears, moves or goes. */
export function getPageLayers(): readonly PageLayer[] {
  return pages;
}

/** The rectangle the page views take up together (one page's own, for a page shown alone), or null while none is shown. */
export function getPageLayer(): LayerRect | null {
  return bounds;
}

/** Listens for a page view appearing, moving or going; returns the unsubscribe function. */
export function subscribePageLayer(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Whether two rectangles share any area. */
export function overlaps(a: LayerRect, b: LayerRect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * Where a layer is drawn. A native page view is always above the app's own DOM, so a layer whose rectangle meets one of `pageRects` cannot be drawn
 * there: it goes to an overlay view above the pages, which the desktop app has. Anything else stays in the DOM, where it belongs.
 */
export function routeLayer(layer: LayerRect, pageRects: readonly LayerRect[], canOverlay: boolean): LayerRoute {
  return canOverlay && pageRects.some((pageRect) => overlaps(layer, pageRect)) ? "overlay" : "dom";
}

/** What counts as a layer over the page besides whatever a portal adds to the body: the shared primitives mark themselves by role or class. */
const LAYER_SELECTOR = '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[role="tooltip"],.modal-scrim,.floating';

const rectOf = (el: Element): LayerRect => {
  const box = el.getBoundingClientRect();
  return { x: box.left, y: box.top, width: box.width, height: box.height };
};

/**
 * Whether an element is drawn and takes the pointer: a transparent or click-through wrapper (a tooltip host, an empty portal) covers nothing. One marked
 * `data-page-cover` is drawn though the pointer passes through it (the carried words of a drag gliding home across the page).
 */
function isDrawn(el: Element): boolean {
  const style = getComputedStyle(el);
  return style.display !== "none" && style.visibility !== "hidden" && (style.pointerEvents !== "none" || el.hasAttribute("data-page-cover")) && (style.opacity === "" || Number(style.opacity) > 0);
}

/** Every element that may be a layer of the app: whatever is portalled into the body, and what marks itself by role or class. */
function layerElements(root: ParentNode, body: HTMLElement): Element[] {
  const portals = [...body.children].filter((el) => el.id !== "root" && !["SCRIPT", "STYLE", "LINK"].includes(el.tagName));
  return [...portals.flatMap((el) => [el, ...el.querySelectorAll("*")]), ...root.querySelectorAll(LAYER_SELECTOR)].slice(0, 600);
}

/**
 * For each of `pageRects`, whether any popover, menu, tooltip or modal of the app is drawn over it. A layer is anything the app portals into the body (every
 * primitive does) or marks by role, so nothing has to register: a new primitive is covered the day it is written. Elements with no size are not drawn.
 * The document is walked once, however many pages there are.
 */
export function coversPages(root: ParentNode, body: HTMLElement, pageRects: readonly LayerRect[]): boolean[] {
  const covered = pageRects.map(() => false);
  if (pageRects.length === 0) {
    return covered;
  }
  for (const el of layerElements(root, body)) {
    const rect = rectOf(el);
    if (rect.width <= 0 || rect.height <= 0) {
      continue;
    }
    const meets = pageRects.map((pageRect, index) => !covered[index] && overlaps(rect, pageRect));
    if (meets.includes(true) && isDrawn(el)) {
      meets.forEach((met, index) => (covered[index] ||= met));
      if (!covered.includes(false)) {
        break;
      }
    }
  }
  return covered;
}

/** Whether any layer of the app is drawn over the page view `pageRect` ({@link coversPages} for one page). */
export function coversPage(root: ParentNode, body: HTMLElement, pageRect: LayerRect | null): boolean {
  return pageRect !== null && coversPages(root, body, [pageRect])[0]!;
}

let covered: ReadonlySet<string> = new Set();
const coveredAt = new Map<string, number>();

/** When `tab`'s page was last found covered, from `performance.now()`: the start of the time a layer takes to be drawn over the page. */
export function coveredSince(tab: string): number {
  return coveredAt.get(tab) ?? 0;
}
const coverListeners = new Set<() => void>();

/**
 * Whether something of the app is drawn over `tab`'s page view now (over any page view, with no tab); it changes as layers open, close and move. Each page
 * answers for itself: a menu over one of several pages covers that one and leaves the others live.
 */
export function isPageCovered(tab?: string): boolean {
  return tab === undefined ? covered.size > 0 : covered.has(tab);
}

/** Listens for any page becoming covered or clear; returns the unsubscribe function. */
export function subscribeCovered(listener: () => void): () => void {
  coverListeners.add(listener);
  return () => void coverListeners.delete(listener);
}

/** Looks again at what covers each page and tells listeners if the answer changed for any of them. */
export function checkCovered(): void {
  if (layeredActive()) {
    return;
  }
  const found = coversPages(document, document.body, pages);
  const next = new Set(pages.filter((_, index) => found[index]).map((layer) => layer.tab));
  if (next.size === covered.size && [...next].every((tab) => covered.has(tab))) {
    return;
  }
  const now = performance.now();
  next.forEach((tab) => (covered.has(tab) ? undefined : coveredAt.set(tab, now)));
  [...coveredAt.keys()].forEach((tab) => (next.has(tab) ? undefined : coveredAt.delete(tab)));
  covered = next;
  coverListeners.forEach((listener) => listener());
}

/** A drawn element that may be part of a layer over the page, as the region reporter reads it from the DOM. */
export type LayerCandidate = { rect: LayerRect; radius: number; painted: boolean; scrim: number | null };

const MAX_SHAPES = 40;

const contains = (outer: LayerRect, inner: LayerRect) =>
  inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;

/**
 * The regions to report for the page slot `pageRect`: a painted candidate that meets the slot is a shape (one inside another is dropped), and a scrim candidate
 * sets the dim instead of being a shape, so the page shows through under it and dims natively. A wrapper that paints nothing is no shape.
 */
export function regionsFrom(candidates: LayerCandidate[], pageRect: LayerRect | null): Regions {
  const slot: RegionShape | null = pageRect === null ? null : { ...pageRect, radius: 0 };
  if (pageRect === null) {
    return { slot, shapes: [], scrim: null };
  }
  const meeting = candidates.filter((c) => overlaps(c.rect, pageRect));
  const scrims = meeting.filter((c) => c.scrim !== null).map((c) => c.scrim as number);
  const shapes: RegionShape[] = [];
  for (const c of meeting.filter((candidate) => candidate.painted && candidate.scrim === null).sort((a, b) => b.rect.width * b.rect.height - a.rect.width * a.rect.height)) {
    if (shapes.length < MAX_SHAPES && !shapes.some((kept) => contains(kept, c.rect))) {
      shapes.push({ ...c.rect, radius: c.radius });
    }
  }
  return { slot, shapes, scrim: scrims.length === 0 ? null : Math.max(...scrims) };
}

/** The alpha of a computed CSS colour (`rgb(…)`, `rgba(…)`, `color(srgb … / a)`): 1 when it has none, 0 for transparent. */
export function alphaOf(color: string): number {
  if (color === "transparent") {
    return 0;
  }
  const slash = /\/\s*([\d.]+)(%?)\s*\)/.exec(color);
  if (slash !== null) {
    return Number(slash[1]) / (slash[2] === "%" ? 100 : 1);
  }
  const legacy = /^rgba\(([^)]+)\)$/.exec(color);
  return legacy === null ? 1 : Number(legacy[1].split(",")[3]);
}

const MEDIA = new Set(["IMG", "SVG", "CANVAS", "VIDEO", "INPUT", "TEXTAREA"]);

/** Every drawn element that could be a layer over the page: what {@link coversPages} walks, with what each paints. */
function candidatesNow(): LayerCandidate[] {
  return layerElements(document, document.body).flatMap((el) => {
    const rect = rectOf(el);
    if (rect.width <= 0 || rect.height <= 0 || !isDrawn(el)) {
      return [];
    }
    const style = getComputedStyle(el);
    const alpha = alphaOf(style.backgroundColor);
    const scrim = el.matches(".modal-scrim") ? alpha : null;
    return [{ rect, radius: parseFloat(style.borderTopLeftRadius) || 0, painted: alpha > 0 || style.boxShadow !== "none" || MEDIA.has(el.tagName.toUpperCase()), scrim }];
  });
}

const same = (a: Regions, b: Regions) => JSON.stringify(a) === JSON.stringify(b);
const SLOW_FRAME_MS = 34;

/**
 * The layered page's reporter: tells the native side where the page's slot is and which layers of the app meet it, so the hole follows the slot and closes under
 * each layer. A layer opening is sent on the second frame after the DOM changed (its pixels are in the app's last frame by then), one closing at once. It logs
 * `layered_open` (the change to the native ack) and, while a layer is open, the frames drawn and the slow ones.
 */
function watchRegions(): () => void {
  let last: Regions = { slot: null, shapes: [], scrim: null };
  let changedAt = 0;
  let frame = 0;
  let timing: { frames: number; slow: number; worst: number; previous: number } | null = null;
  let loop = 0;
  const tick = (now: number) => {
    if (timing !== null) {
      timing.frames += 1;
      const gap = timing.previous === 0 ? 0 : now - timing.previous;
      timing.slow += gap > SLOW_FRAME_MS ? 1 : 0;
      timing.worst = Math.max(timing.worst, gap);
      timing.previous = now;
      loop = requestAnimationFrame(tick);
    }
  };
  const send = (next: Regions) => {
    if (same(next, last)) {
      return;
    }
    const opening = last.shapes.length === 0 && last.scrim === null && (next.shapes.length > 0 || next.scrim !== null);
    const closing = next.shapes.length === 0 && next.scrim === null && (last.shapes.length > 0 || last.scrim !== null);
    last = next;
    const requested = changedAt;
    if (opening) {
      timing = { frames: 0, slow: 0, worst: 0, previous: 0 };
      loop = requestAnimationFrame(tick);
    }
    if (closing && timing !== null) {
      logLine("info", `layered_frames ${timing.frames} frames, ${timing.slow} over ${SLOW_FRAME_MS} ms, worst ${Math.round(timing.worst)} ms`, "tab_timing");
      cancelAnimationFrame(loop);
      timing = null;
    }
    layeringRegions(next).then(
      () => (opening ? logLine("info", `layered_open ${Math.round(performance.now() - requested)} ms (change to native ack)`, "tab_timing") : undefined),
      (error) => logLine("warn", `layered regions: ${error instanceof Error ? error.message : String(error)}`),
    );
  };
  // The layered page has one slot: with several pages on screen it is the first one's.
  const measure = () => regionsFrom(layeredActive() ? candidatesNow() : [], pages[0] ?? null);
  const later = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => send(measure()));
    });
  };
  const changed = () => {
    changedAt = performance.now();
    queueMicrotask(() => {
      const next = measure();
      const smaller = next.shapes.length < last.shapes.length || (next.scrim === null && last.scrim !== null);
      if (smaller) {
        cancelAnimationFrame(frame);
        send(next);
      } else {
        later();
      }
    });
  };
  const observer = new MutationObserver(changed);
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class", "role"] });
  const stopPage = subscribePageLayer(() => {
    changedAt = performance.now();
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => send(measure()));
  });
  const stopStarted = subscribeLayered(changed);
  return () => {
    cancelAnimationFrame(frame);
    cancelAnimationFrame(loop);
    observer.disconnect();
    stopPage();
    stopStarted();
  };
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
  const stopRegions = watchRegions();
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    unsubscribe();
    stopRegions();
  };
}
