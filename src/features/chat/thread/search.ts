import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useReducedMotion } from "motion/react";
import { logLine } from "../../../shared/lib/log";

/** The highlight names `theme/index.css` styles: every match, and the one the search is on. */
const MATCH = "thread-match";
const CURRENT = "thread-match-current";

/** Where each occurrence of `query` sits in `text`, ignoring case: [start, end) offsets, oldest first, never overlapping; none for a blank query. */
export function findOffsets(text: string, query: string): Array<[number, number]> {
  const needle = query.trim();
  if (needle === "") {
    return [];
  }
  const pattern = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
  return [...text.matchAll(pattern)].map((hit) => [hit.index, hit.index + hit[0].length]);
}

/** The match `delta` steps from `index` among `count`, wrapping at either end; the newest (the last) when there is none yet; null when nothing matches. */
export function stepMatch(index: number | null, count: number, delta: number): number | null {
  if (count === 0) {
    return null;
  }
  if (index === null) {
    return count - 1;
  }
  return (((index + delta) % count) + count) % count;
}

/** What the count says: `3 of 12`, `No matches`, or nothing before anything is typed. */
export function countLabel(index: number | null, count: number, query: string): string {
  if (query.trim() === "") {
    return "";
  }
  return count === 0 || index === null ? "No matches" : `${index + 1} of ${count}`;
}

/**
 * The DOM ranges of every occurrence of `query` in the text under `root`, in document order. The text nodes are read as one
 * string, so a match that crosses Markdown's inline marks (`**bo**ld`, a link, a code span) is one range over them; the
 * rendered elements are never touched.
 */
export function rangesIn(root: Node, query: string): Range[] {
  const nodes: Text[] = [];
  const walker = root.ownerDocument!.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    nodes.push(node as Text);
  }
  const starts: number[] = [];
  let text = "";
  for (const node of nodes) {
    starts.push(text.length);
    text += node.data;
  }
  /** The text node and offset in it that `offset` into the whole falls at; an end offset prefers the node it closes. */
  const at = (offset: number, end: boolean): [Text, number] => {
    let i = nodes.length - 1;
    while (i > 0 && (end ? starts[i]! >= offset : starts[i]! > offset)) {
      i--;
    }
    return [nodes[i]!, offset - starts[i]!];
  };
  return findOffsets(text, query).map(([from, to]) => {
    const range = root.ownerDocument!.createRange();
    range.setStart(...at(from, false));
    const [node, offset] = at(to, true);
    // A match that closes its text node ends just after the node: WebKit does not paint a highlight whose range ends at a text node's length.
    if (offset === node.length) {
      range.setEndAfter(node);
    } else {
      range.setEnd(node, offset);
    }
    return range;
  });
}

/** The text a message row is searched in: its words (the user's bubble or the agent's Markdown), not its time or controls. */
function messageText(row: Element): Element | null {
  return row.querySelector("[data-selectable]");
}

/** Whether this engine can paint highlights without touching the DOM; logged once when it cannot, as the matches are then only counted and scrolled to. */
function highlightsSupported(): boolean {
  if (typeof CSS !== "undefined" && "highlights" in CSS && typeof Highlight !== "undefined") {
    return true;
  }
  if (!warned) {
    warned = true;
    logLine("warn", "this webview has no CSS Custom Highlight API; thread search counts and scrolls but does not paint matches", "thread_search_no_highlight");
  }
  return false;
}
let warned = false;

/** What {@link useThreadSearch} gives the search bar. */
export type ThreadSearch = {
  /** How many matches the drawn messages hold. */
  count: number;
  /** The match the search is on (oldest is 0), or null when there is none. */
  index: number | null;
  /** Move `delta` matches (negative is older), wrapping; the thread scrolls it to the middle. */
  step: (delta: number) => void;
};

/**
 * Search the messages drawn in `pane` for `query` (null while search is closed): every match is painted with a calm sage
 * highlight and the current one stronger, through the CSS Custom Highlight API so the rendered Markdown is never rewritten.
 * A new query lands on the newest match; the matches are read again whenever the messages change (a reply arrives, a code
 * block finishes colouring) without moving off the current one. The current match scrolls to the middle of the pane, smoothly
 * unless motion is reduced. Closing clears every highlight.
 */
export function useThreadSearch(pane: RefObject<HTMLElement | null>, query: string | null): ThreadSearch {
  const reduced = useReducedMotion() ?? false;
  const [ranges, setRanges] = useState<Range[]>([]);
  const [index, setIndex] = useState<number | null>(null);
  /** Scroll to the current match after the next paint of it: set by a new query or a step, not by a re-read. */
  const scrollNext = useRef(false);

  useLayoutEffect(() => {
    const root = pane.current;
    if (query === null || query.trim() === "" || root === null) {
      setRanges([]);
      setIndex(null);
      return undefined;
    }
    const read = () => {
      const found = [...root.querySelectorAll("[data-message-key]")].flatMap((row) => {
        const text = messageText(row);
        return text === null ? [] : rangesIn(text, query);
      });
      setRanges(found);
      return found.length;
    };
    const total = read();
    setIndex(total === 0 ? null : total - 1);
    scrollNext.current = true;
    let frame = 0;
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const next = read();
        setIndex((current) => (next === 0 ? null : current === null ? next - 1 : Math.min(current, next - 1)));
      });
    });
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [pane, query]);

  /** The two highlights, registered once while search is open and refilled in place: WebKit repaints a highlight whose ranges change, but not one deleted and set again. */
  const painted = useRef<{ match: Highlight; current: Highlight } | null>(null);
  const open = query !== null;
  useEffect(() => {
    if (!open || !highlightsSupported()) {
      return undefined;
    }
    const match = new Highlight();
    const current = new Highlight();
    CSS.highlights.set(MATCH, match);
    CSS.highlights.set(CURRENT, current);
    painted.current = { match, current };
    return () => {
      match.clear();
      current.clear();
      CSS.highlights.delete(MATCH);
      CSS.highlights.delete(CURRENT);
      painted.current = null;
    };
  }, [open]);

  useEffect(() => {
    const root = pane.current;
    const on = index === null ? undefined : ranges[index];
    const highlights = painted.current;
    if (highlights !== null) {
      highlights.match.clear();
      highlights.current.clear();
      for (const range of ranges) {
        (range === on ? highlights.current : highlights.match).add(range);
      }
    }
    if (root === null || !open) {
      return undefined;
    }
    // WebKit does not repaint when a highlight's ranges change; a one-pixel scroll and back repaints the pane, and the move to
    // the current match waits for the frame after it so the nudge never cuts the smooth scroll short.
    const nudge = root.scrollTop > 0 ? -1 : 1;
    root.scrollTop += nudge;
    let back = false;
    const frame = requestAnimationFrame(() => {
      root.scrollTop -= nudge;
      back = true;
      if (!scrollNext.current || on === undefined) {
        return;
      }
      scrollNext.current = false;
      const box = on.getBoundingClientRect();
      const view = root.getBoundingClientRect();
      root.scrollTo({ top: root.scrollTop + box.top - view.top - root.clientHeight / 2 + box.height / 2, behavior: reduced ? "auto" : "smooth" });
    });
    return () => {
      cancelAnimationFrame(frame);
      if (!back) {
        root.scrollTop -= nudge;
      }
    };
  }, [pane, ranges, index, open, reduced]);

  return {
    count: ranges.length,
    index,
    step: (delta) => {
      scrollNext.current = true;
      setIndex((current) => stepMatch(current, ranges.length, delta));
    },
  };
}
