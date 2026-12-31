import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { TOOLTIP_IN, TOOLTIP_OUT } from "../motion";
import { getPageLayer } from "../desktop/layers";
import { clearOf } from "./avoid";
import { COLUMN_EDGE, placeInColumn } from "./columnPlacement";
import { getTooltip, setTooltipContent, subscribeTooltip, tooltipContent } from "../interaction/tooltip";

/** Props of {@link Tooltip}. */
export type TooltipProps = {
  /** What the tooltip says; rich content (an icon beside a URL) is fine. */
  content: ReactNode;
  children: ReactNode;
  /** The side it prefers; it flips when there is no room. */
  side?: "top" | "bottom";
  className?: string;
  /** Keep it open through a click on the trigger, for a tooltip that answers the click (Copied). */
  stayOnClick?: boolean;
};

/**
 * A tooltip with rich content for its children. It only registers what to say: when it shows, how it moves and how it
 * looks are the one tooltip system's (`installTooltips` and {@link TooltipHost}), which also draws every plain `title`.
 */
export function Tooltip({ content, children, side = "top", className, stayOnClick = false }: TooltipProps) {
  const id = useId();
  useEffect(() => {
    setTooltipContent(id, content);
  });
  useEffect(() => () => setTooltipContent(id, null), [id]);
  return (
    <span data-tip-id={id} data-tip-side={side} data-tip-stay={stayOnClick ? "" : undefined} className={`inline-flex ${className ?? ""}`}>
      {children}
    </span>
  );
}

/** Props of {@link TooltipBubble}. */
export type TooltipBubbleProps = {
  children: ReactNode;
  style?: CSSProperties;
};

/** A tooltip's bubble: a little translucent glass with ink text. {@link TooltipHost} places it; position it with `style` to show one alone. */
export function TooltipBubble({ children, style }: TooltipBubbleProps) {
  return (
    <div className="tooltip-bubble" style={style}>
      {children}
    </div>
  );
}

/** Room kept from the window's edges, and between the bubble and its target, in px. */
const EDGE = 8;
const OFFSET = 8;

/**
 * The one tooltip in the window: it draws what the showing target says, 8 px above it (below when there is no room),
 * held inside the window. It fades in with the smallest rise and fades out faster; reduced motion fades only.
 */
export function TooltipHost() {
  const { target } = useSyncExternalStore(subscribeTooltip, getTooltip, getTooltip);
  const reduced = useReducedMotion() ?? false;
  const bubble = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number; below: boolean } | null>(null);
  const content = target === null ? null : tooltipContent(target);
  const id = useId();

  useLayoutEffect(() => {
    if (target === null || bubble.current === null) {
      setPlace(null);
      return;
    }
    const box = target.getBoundingClientRect();
    // A row of the sidebar keeps its card in that column: the page view is its neighbour, so the card is narrowed to fit and placed above or below the row only.
    const column = target.closest('[data-region="sidebar"]')?.getBoundingClientRect() ?? null;
    bubble.current.style.maxWidth = column === null ? "" : `${Math.max(0, column.width - 2 * COLUMN_EDGE)}px`;
    const tip = bubble.current.getBoundingClientRect();
    if (column !== null) {
      const bar = document.querySelector(".titlebar")?.getBoundingClientRect().bottom ?? 0;
      const at = placeInColumn(column, box, tip, { width: window.innerWidth, height: window.innerHeight }, { preferBelow: target.getAttribute("data-tip-side") === "bottom", top: bar + COLUMN_EDGE });
      setPlace({ left: at.left, top: at.top, below: at.below });
      return;
    }
    const prefersBelow = target.getAttribute("data-tip-side") === "bottom";
    const above = box.top - OFFSET - tip.height;
    const below = box.bottom + OFFSET;
    // The title bar is the window's chrome: a tooltip for something under it does not climb into it.
    const bar = target.closest(".titlebar") === null ? (document.querySelector(".titlebar")?.getBoundingClientRect().bottom ?? 0) : 0;
    const fitsAbove = above >= bar + EDGE;
    const fitsBelow = below + tip.height <= window.innerHeight - EDGE;
    const goBelow = prefersBelow ? fitsBelow || !fitsAbove : !fitsAbove && fitsBelow;
    const across = Math.max(EDGE, Math.min(box.left + box.width / 2 - tip.width / 2, window.innerWidth - tip.width - EDGE));
    const along = Math.max(bar + EDGE, Math.min(box.top + box.height / 2 - tip.height / 2, window.innerHeight - tip.height - EDGE));
    const vertical = (isBelow: boolean) => ({ left: across, top: isBelow ? below : Math.max(EDGE, above), width: tip.width, height: tip.height, below: isBelow });
    const beside = (right: boolean) => ({ left: Math.max(EDGE, right ? box.right + OFFSET : box.left - OFFSET - tip.width), top: along, width: tip.width, height: tip.height, below: false });
    // Only while a page view is shown is there anything to keep off: the preferred side first, then the other, then beside.
    const page = getPageLayer();
    // A side placement that would leave the window (beside a sidebar that is already at its edge) is no placement: it would dodge the page by being off screen.
    const inWindow = (at: { left: number; width: number }) => at.left >= EDGE - 0.5 && at.left + at.width <= window.innerWidth - EDGE + 0.5;
    // A row of a menu says its hint beside the menu, so the rows next to it stay readable; above or below only when neither side has room.
    const besides = target.getAttribute("data-tip-side") === "beside";
    const options = besides ? [beside(true), beside(false), vertical(goBelow), vertical(!goBelow)] : [vertical(goBelow), vertical(!goBelow), beside(true), beside(false)];
    const placed = clearOf(options.filter(inWindow).length === 0 ? options : options.filter(inWindow), page === null ? [] : [page]);
    setPlace({ left: placed.left, top: placed.top, below: placed.below });
  }, [target, content]);

  useEffect(() => {
    if (target === null) {
      return undefined;
    }
    const previous = target.getAttribute("aria-describedby");
    target.setAttribute("aria-describedby", previous === null ? id : `${previous} ${id}`);
    return () => {
      if (previous === null) {
        target.removeAttribute("aria-describedby");
      } else {
        target.setAttribute("aria-describedby", previous);
      }
    };
  }, [target, id]);

  const rise = reduced ? 0 : place?.below ? -3 : 3;
  return createPortal(
    <AnimatePresence>
      {target !== null && content !== null ? (
        <motion.div
          key="tooltip"
          ref={bubble}
          id={id}
          role="tooltip"
          className="tooltip-bubble pointer-events-none fixed"
          style={{ left: place?.left ?? -9999, top: place?.top ?? -9999, zIndex: "var(--z-tooltip)" }}
          initial={{ opacity: 0, y: rise }}
          animate={{ opacity: place === null ? 0 : 1, y: 0, transition: TOOLTIP_IN }}
          exit={{ opacity: 0, transition: TOOLTIP_OUT }}
        >
          {content}
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}
