/** A rectangle by its edges, in window coordinates. */
export type Frame = { left: number; top: number; width: number; height: number };

/** Room kept from the column's and window's edges, and between the card and its row, in px. */
export const COLUMN_EDGE = 8;

/**
 * Where a tooltip for a row of a sidebar column goes: entirely inside the column (the native page view is its neighbour and is drawn above the app's DOM, so nothing may reach it), above or below the row and nowhere else.
 * It is centred on the row, held inside the column and the window, narrowed to the column when it is wider, and flips above/below by room (below when `preferBelow` and it fits, above when it fits, else the side with more room, held inside the window).
 */
export function placeInColumn(column: Frame, row: Frame, card: { width: number; height: number }, window: { width: number; height: number }, options: { preferBelow?: boolean; top?: number } = {}): Frame & { below: boolean } {
  const floor = Math.max(COLUMN_EDGE, options.top ?? 0);
  const left0 = Math.max(column.left, 0) + COLUMN_EDGE;
  const right0 = Math.min(column.left + column.width, window.width) - COLUMN_EDGE;
  const width = Math.max(0, Math.min(card.width, right0 - left0));
  const left = Math.max(left0, Math.min(row.left + row.width / 2 - width / 2, right0 - width));
  const aboveTop = row.top - COLUMN_EDGE - card.height;
  const belowTop = row.top + row.height + COLUMN_EDGE;
  const fitsAbove = aboveTop >= floor;
  const fitsBelow = belowTop + card.height <= window.height - COLUMN_EDGE;
  const roomAbove = row.top - floor;
  const roomBelow = window.height - COLUMN_EDGE - (row.top + row.height);
  const below = fitsAbove && fitsBelow ? Boolean(options.preferBelow) : fitsBelow || (!fitsAbove && roomBelow > roomAbove);
  const raw = below ? belowTop : aboveTop;
  const top = Math.max(floor, Math.min(raw, window.height - COLUMN_EDGE - card.height));
  return { left, top, width, height: card.height, below };
}
