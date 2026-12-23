/** A rectangle by its left and top edge, in window coordinates. */
export type Box = { left: number; top: number; width: number; height: number };

/** A rectangle as the page layer reports it. */
type Rect = { x: number; y: number; width: number; height: number };

/** Room kept between a placed box and anything it avoids, in px. */
export const AVOID_PAD = 8;

/** The area two boxes share, with `pad` of room counted around the second. */
export function overlapArea(box: Box, avoid: Rect, pad = AVOID_PAD): number {
  const w = Math.min(box.left + box.width, avoid.x + avoid.width + pad) - Math.max(box.left, avoid.x - pad);
  const h = Math.min(box.top + box.height, avoid.y + avoid.height + pad) - Math.max(box.top, avoid.y - pad);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Picks where a floating box goes so it stays off the rectangles in `avoid` (the native page view, which is drawn above the app's own DOM and would hide it), as it stays inside the window:
 * the first of `candidates` that touches none of them, else the one that touches least. With nothing to avoid it is the first candidate, so a caller's own order of preference stands.
 */
export function clearOf<T extends Box>(candidates: T[], avoid: Rect[]): T {
  let best = candidates[0]!;
  let bestArea = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    const area = avoid.reduce((sum, rect) => sum + overlapArea(candidate, rect), 0);
    if (area === 0) {
      return candidate;
    }
    if (area < bestArea) {
      best = candidate;
      bestArea = area;
    }
  }
  return best;
}
