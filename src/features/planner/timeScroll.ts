/** What {@link openingScroll} needs: where now and the day's anchor fall on the grid, and the grid's geometry, in px and minutes. */
export type OpeningScroll = {
  /** Minutes into the day of now when the shown day is today; null on any other day. */
  nowMinute: number | null;
  /** The hour line other days open at (the hour before their first plan, or the morning), in minutes. */
  anchorMinute: number;
  /** Pixels per minute. */
  ppm: number;
  /** Space above midnight on the grid, in px. */
  topPad: number;
  /** The visible height of the grid, in px. */
  viewport: number;
  /** The scrollable height of the grid, in px. */
  content: number;
};

/** Where in the viewport today's now line sits when the Day view opens: a third of the way down. */
export const NOW_AT = 1 / 3;

/**
 * Where the Day view's timeline opens, as a scrollTop in px: on today with the now line a third of the way down (so what is
 * next sits under it), on another day at its anchor hour, always held inside the grid.
 */
export function openingScroll({ nowMinute, anchorMinute, ppm, topPad, viewport, content }: OpeningScroll): number {
  const wanted = nowMinute === null ? anchorMinute * ppm + topPad - 10 : nowMinute * ppm + topPad - viewport * NOW_AT;
  return Math.round(Math.max(0, Math.min(wanted, content - viewport)));
}
