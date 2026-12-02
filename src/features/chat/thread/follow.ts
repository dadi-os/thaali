/**
 * The thread's one set of scroll rules. The pane follows the bottom only while the reader is within {@link FOLLOW_PX} of it or
 * has just pressed Newest; while it follows, anything that grows (a message, a live thought, a tool call, a row opening) keeps
 * the newest content in view; while it does not, nothing moves. A row the reader opens is brought into view only when what it
 * opened would end below the fold.
 */

/** How close to the bottom, in px, the reader counts as at the bottom: the pane follows from there. */
export const FOLLOW_PX = 48;

/** How long after the reader's own wheel, touch, drag or key a scroll counts as theirs, in ms. */
export const READER_SCROLL_MS = 800;

/** How far the pane is from its bottom, in px. */
export function distanceFromBottom(pane: { scrollHeight: number; scrollTop: number; clientHeight: number }): number {
  return Math.max(0, pane.scrollHeight - pane.scrollTop - pane.clientHeight);
}

/**
 * Whether the pane follows the bottom after a scroll. Reaching the bottom always resumes it, and pressing Newest holds it while
 * that scroll runs. Otherwise only the reader's own scroll changes it: one of the pane's own (following the bottom, revealing a
 * row) leaves it as it was, so a smooth scroll on its way down never drops it.
 */
export function followsAfterScroll({ following, distance, seekingNewest, byReader }: { following: boolean; distance: number; seekingNewest: boolean; byReader: boolean }): boolean {
  if (distance <= FOLLOW_PX || seekingNewest) {
    return true;
  }
  return byReader ? false : following;
}

/**
 * How a following pane gets to its bottom: smoothly for a step the reader can watch, at once for a jump longer than the pane (a
 * thread that just loaded) or under reduced motion.
 */
export function followBehavior(distance: number, paneHeight: number, reducedMotion: boolean): ScrollBehavior {
  return reducedMotion || distance > paneHeight ? "auto" : "smooth";
}

/**
 * How far to scroll down so a block the reader just opened shows: enough to bring its end above the fold, but never so far its
 * top goes under the header; 0 when it already fits. Edges are in the same coordinates (viewport px).
 */
export function revealBy({ blockTop, blockBottom, visibleTop, visibleBottom }: { blockTop: number; blockBottom: number; visibleTop: number; visibleBottom: number }): number {
  if (blockBottom <= visibleBottom) {
    return 0;
  }
  return Math.max(0, Math.min(blockBottom - visibleBottom, blockTop - visibleTop));
}
