/** Where a tab's picture sits in the page region: every tab is rendered at one browser-wide size, shown scaled to fit with black bars, and zoomed and panned on this side only. */

/** A width and a height in px. */
export type Size = { width: number; height: number };

/** Where Nas renders every tab (the browser-wide default viewport); the picture's own size takes over once a frame has arrived. */
export const PAGE_SIZE: Size = { width: 1920, height: 1080 };

/** The closest and the nearest the picture is zoomed, as multiples of the fitted size. */
export const ZOOM_MIN = 1;
export const ZOOM_MAX = 4;

/** What zoom in and zoom out step through. */
export const ZOOM_STEPS = [1, 1.25, 1.5, 2, 3, 4] as const;

/** The zoom and where the picture sits: `x` and `y` are px from the centred position, which only matter on an axis the zoomed picture overflows. */
export type View = { zoom: number; x: number; y: number };

/** The view of a picture that has not been zoomed or moved. */
export const FITTED: View = { zoom: 1, x: 0, y: 0 };

/** A rectangle in the region, in px, with the scale from page px to region px. */
export type Rect = { x: number; y: number; width: number; height: number; scale: number };

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** The scale that shows the whole page inside `region`: it fills the width, and the height too when the region is shorter than the page's shape, so nothing is cut. */
export function fitScale(region: Size, page: Size): number {
  return Math.min(region.width / page.width, region.height / page.height);
}

/** The picture's rectangle in the region for `view`: centred on an axis where it is smaller than the region (the bars), and kept covering the region on an axis where it is larger. */
export function pictureRect(region: Size, page: Size, view: View): Rect {
  const scale = fitScale(region, page) * view.zoom;
  const width = page.width * scale;
  const height = page.height * scale;
  const place = (extent: number, available: number, offset: number) => (extent <= available ? (available - extent) / 2 : clamp((available - extent) / 2 + offset, available - extent, 0));
  return { x: place(width, region.width, view.x), y: place(height, region.height, view.y), width, height, scale };
}

/** `view` with its zoom held in range and its offset brought back inside what the picture can show. */
export function clampView(region: Size, page: Size, view: View): View {
  const zoom = clamp(view.zoom, ZOOM_MIN, ZOOM_MAX);
  const rect = pictureRect(region, page, { zoom, x: view.x, y: view.y });
  return { zoom, x: rect.x - (region.width - rect.width) / 2, y: rect.y - (region.height - rect.height) / 2 };
}

/** The view after zooming to `zoom`, keeping the page point under `anchor` (region px) where it is. */
export function zoomTo(region: Size, page: Size, view: View, zoom: number, anchor: { x: number; y: number }): View {
  const before = pictureRect(region, page, view);
  const target = clamp(zoom, ZOOM_MIN, ZOOM_MAX);
  const u = before.width === 0 ? 0.5 : (anchor.x - before.x) / before.width;
  const v = before.height === 0 ? 0.5 : (anchor.y - before.y) / before.height;
  const width = page.width * fitScale(region, page) * target;
  const height = page.height * fitScale(region, page) * target;
  return clampView(region, page, { zoom: target, x: anchor.x - u * width - (region.width - width) / 2, y: anchor.y - v * height - (region.height - height) / 2 });
}

/** The next zoom level up (`1`) or down (`-1`) from `zoom`. */
export function stepZoom(zoom: number, direction: 1 | -1): number {
  const steps: readonly number[] = ZOOM_STEPS;
  if (direction === 1) {
    return steps.find((step) => step > zoom + 1e-6) ?? ZOOM_MAX;
  }
  return [...steps].reverse().find((step) => step < zoom - 1e-6) ?? ZOOM_MIN;
}

/** The view moved by `dx`, `dy` px of picture (positive moves the picture right and down). */
export function panBy(region: Size, page: Size, view: View, dx: number, dy: number): View {
  const rect = pictureRect(region, page, view);
  return clampView(region, page, { zoom: view.zoom, x: rect.x - (region.width - rect.width) / 2 + dx, y: rect.y - (region.height - rect.height) / 2 + dy });
}

/** A wheel turn split between the view and the page: the zoomed picture moves first, by as much as it has room for, and what is left scrolls the page, in the page's own px. */
export function routeWheel(region: Size, page: Size, view: View, delta: { x: number; y: number }): { view: View; page: { x: number; y: number } } {
  const rect = pictureRect(region, page, view);
  const move = (wheel: number, position: number, extent: number, available: number) => {
    if (extent <= available) {
      return 0;
    }
    return wheel > 0 ? -Math.min(wheel, position - (available - extent)) : Math.min(-wheel, -position);
  };
  const dx = move(delta.x, rect.x, rect.width, region.width);
  const dy = move(delta.y, rect.y, rect.height, region.height);
  return { view: panBy(region, page, view, dx, dy), page: { x: (delta.x + dx) / rect.scale, y: (delta.y + dy) / rect.scale } };
}

/** Where a point of the region falls on the page as fractions of its width and height, or null when it is on a bar; `clamped` pins a point on a bar to the nearest edge, for moves and for a release outside the picture. */
export function pointOnPage(rect: Rect, point: { x: number; y: number }, clamped: boolean): { x: number; y: number } | null {
  const x = (point.x - rect.x) / rect.width;
  const y = (point.y - rect.y) / rect.height;
  if (!clamped && (x < 0 || x > 1 || y < 0 || y > 1)) {
    return null;
  }
  return { x: clamp(x, 0, 1), y: clamp(y, 0, 1) };
}
