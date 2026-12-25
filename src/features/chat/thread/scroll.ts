/**
 * The one owner of the thread's scroll position. The rules:
 *
 * - While it follows, the pane is at its bottom in every painted frame: what grows is caught up at once, before paint, and any
 *   motion belongs to the content. The reader's first step up ends it; their arriving at the bottom, Newest or a send resumes it.
 * - While it does not, nothing here moves the pane: the browser's scroll anchoring keeps the reader's place.
 * - A row the reader opens stays put as it unfolds, and is brought into view as far as its top allows.
 *
 * A search or a quote jump is the reader going somewhere: it scrolls the pane itself and is read here like any other scroll.
 */

/** Where a pane stands: its position and the furthest it could be, in px. */
export type Place = { top: number; max: number };

/**
 * Whether the pane follows after a scroll from `last` to `now`. A step up that leaves the bottom ends it, unless what the pane
 * holds shrank (the browser moved it, not the reader); reaching the bottom as it last stood resumes it, so a fling that lands
 * there counts although a line arrived meanwhile.
 */
export function followsAfterScroll(following: boolean, last: Place, now: Place): boolean {
  if (now.top < last.top) {
    return now.max - now.top < 1 || (following && now.max < last.max);
  }
  return following || (now.top > last.top && now.top >= last.max - 1);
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

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** See the rules above. One per chat rail; {@link attach} gives it the pane of the thread that is open. */
export class ThreadScroll {
  private pane: HTMLElement | null = null;
  private following = true;
  /** The pane as last seen, by a scroll or after a layout. */
  private last: Place & { height: number } = { top: 0, max: 0, height: 0 };
  /** Where Newest's own smooth scroll is headed, until it ends. */
  private glide: number | null = null;
  /** The row the reader opened, and its height so far, while it unfolds. */
  private opened: { row: Element; height: number } | null = null;
  private away = false;
  private readonly listeners = new Set<() => void>();

  /** Follows `pane`, whose content is `list`, from its bottom; returns what lets go of it. */
  attach(pane: HTMLElement, list: HTMLElement): () => void {
    this.pane = pane;
    this.follow();
    // The pane's content box also changes with its padding, so a growing composer is a resize like any other.
    const resized = new ResizeObserver(this.settle);
    resized.observe(pane);
    resized.observe(list);
    pane.addEventListener("scroll", this.onScroll, { passive: true });
    pane.addEventListener("scrollend", this.onScrollEnd);
    pane.addEventListener("wheel", this.onWheel, { passive: true });
    return () => {
      resized.disconnect();
      pane.removeEventListener("scroll", this.onScroll);
      pane.removeEventListener("scrollend", this.onScrollEnd);
      pane.removeEventListener("wheel", this.onWheel);
      this.pane = null;
    };
  }

  /** Goes to the newest message at once and stays with it. */
  follow(): void {
    this.following = true;
    this.glide = null;
    this.opened = null;
    this.settle();
  }

  /** Scrolls down to the newest message, in motion unless motion is reduced, and stays with it. */
  readonly toNewest = (): void => {
    const { pane } = this;
    if (pane === null) {
      return;
    }
    const max = pane.scrollHeight - pane.clientHeight;
    if (reducedMotion() || max - pane.scrollTop < 1) {
      this.follow();
      return;
    }
    this.following = true;
    this.opened = null;
    this.glide = max;
    pane.scrollTo({ top: max, behavior: "smooth" });
    this.note();
  };

  /** The reader opened `row`: it is kept in view while it unfolds. */
  open(row: Element): void {
    this.opened = { row, height: row.getBoundingClientRect().height };
  }

  /** An older page was drawn above. The browser holds the reader's place, except at the very top, where it anchors nothing. */
  prepended(): void {
    if (this.pane !== null && !this.following && this.pane.scrollTop === 0) {
      this.pane.scrollTop = this.pane.scrollHeight - this.last.height;
      this.note();
    }
  }

  /** The newest message is more than a screen below the reader. */
  readonly isAway = (): boolean => this.away;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** After every layout that changed the pane or what it holds, before it is painted. */
  private readonly settle = (): void => {
    const { pane, opened } = this;
    if (pane === null) {
      return;
    }
    const max = pane.scrollHeight - pane.clientHeight;
    if (max < this.last.max && max - pane.scrollTop < 1) {
      this.following = true;
    }
    if (opened !== null && this.unfolds(opened)) {
      this.reveal(pane, opened.row);
      this.following &&= pane.scrollHeight - pane.clientHeight - pane.scrollTop <= 1;
    } else if (this.following && this.glide === null) {
      this.opened = null;
      pane.scrollTop = max;
    }
    this.note();
  };

  /** Whether the opened row is what grew; the first layout it did not grow in ends it. */
  private unfolds(opened: { row: Element; height: number }): boolean {
    const height = opened.row.getBoundingClientRect().height;
    const grew = height > opened.height;
    opened.height = height;
    if (!grew) {
      this.opened = null;
    }
    return grew;
  }

  private reveal(pane: HTMLElement, row: Element): void {
    const box = pane.getBoundingClientRect();
    const block = row.getBoundingClientRect();
    const { paddingTop, paddingBottom } = getComputedStyle(pane);
    const by = revealBy({ blockTop: block.top, blockBottom: block.bottom, visibleTop: box.top + parseFloat(paddingTop), visibleBottom: box.bottom - parseFloat(paddingBottom) });
    if (by > 0) {
      pane.scrollTop += by;
    }
  }

  private readonly onScroll = (): void => {
    const { pane, last } = this;
    if (pane === null || pane.scrollTop === last.top) {
      return;
    }
    const now = { top: pane.scrollTop, max: pane.scrollHeight - pane.clientHeight };
    this.following = followsAfterScroll(this.following, last, now);
    this.opened = null;
    if (!this.following) {
      this.glide = null;
    }
    this.note();
  };

  /** A wheel up stops Newest's scroll: Chromium would carry it on and drop the reader's ticks, so no scroll would tell. */
  private readonly onWheel = (event: WheelEvent): void => {
    if (this.pane === null || this.glide === null || event.deltaY >= 0) {
      return;
    }
    this.following = false;
    this.glide = null;
    this.pane.scrollTo({ top: this.pane.scrollTop, behavior: "instant" });
    this.note();
  };

  /** Newest's scroll ended: at the bottom it aimed for it stays, whatever arrived meanwhile; stopped short by the reader, it lets go. */
  private readonly onScrollEnd = (): void => {
    if (this.pane === null || this.glide === null) {
      return;
    }
    this.following = this.pane.scrollTop >= this.glide - 1;
    this.glide = null;
    this.settle();
  };

  private note(): void {
    const pane = this.pane!;
    this.last = { top: pane.scrollTop, max: pane.scrollHeight - pane.clientHeight, height: pane.scrollHeight };
    const away = !this.following && this.last.max - this.last.top > pane.clientHeight;
    if (away !== this.away) {
      this.away = away;
      for (const listener of this.listeners) {
        listener();
      }
    }
  }
}
