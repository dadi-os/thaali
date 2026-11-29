import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { EASE, EASE_OUT, LEAVE_S, SLOWER_S } from "../motion";

/** The least time a line stays up before the next one replaces it. */
export const CALM_DWELL_MS = 2200;

/**
 * The text to show for `text`: a new line replaces the one showing no sooner than `dwellMs` after it appeared (the newest
 * pending line wins), and null clears at once, since an ended thought must not outlive its step.
 */
export function useDwelled(text: string | null, dwellMs: number): string | null {
  const [shown, setShown] = useState(text);
  const since = useRef(Date.now());
  useEffect(() => {
    if (text === null) {
      setShown(null);
      return;
    }
    const wait = Math.max(0, since.current + dwellMs - Date.now());
    const timer = window.setTimeout(() => {
      since.current = Date.now();
      setShown(text);
    }, wait);
    return () => window.clearTimeout(timer);
  }, [text, dwellMs]);
  return shown === null || text === null ? null : shown;
}

export type CalmLineProps = {
  /** The line, or null for none; it is one line, cut with an ellipsis. */
  text: string | null;
  /** The line's height in px, held whether or not there is text, so what sits around it never moves. */
  height: number;
  /** Classes for placement; the line positions its text against itself, so give it `relative` or `absolute`. */
  className?: string;
};

/**
 * One quiet line that is replaced by crossfade, never faster than {@link CALM_DWELL_MS}. It always takes `height`, so a
 * line that appears, changes or goes does not move its neighbours; Reduced Motion swaps the text with no fade.
 */
export function CalmLine({ text, height, className = "" }: CalmLineProps) {
  const reduced = useReducedMotion() ?? false;
  const shown = useDwelled(text, CALM_DWELL_MS);
  return (
    <span className={`block min-w-0 ${className}`} style={{ height }}>
      <AnimatePresence initial={false}>
        {shown === null ? null : (
          <motion.span
            key={shown}
            className="absolute inset-x-0 top-0 truncate-line"
            style={{ lineHeight: `${height}px` }}
            title={shown}
            initial={{ opacity: reduced ? 1 : 0 }}
            animate={{ opacity: 1, transition: { duration: reduced ? 0 : SLOWER_S, ease: EASE } }}
            exit={{ opacity: reduced ? 1 : 0, transition: { duration: reduced ? 0 : LEAVE_S * 2, ease: EASE_OUT } }}
          >
            {shown}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}
