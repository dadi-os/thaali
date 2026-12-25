import { getPageLayer } from "../../desktop/layers";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, animate, motion, useMotionValue } from "motion/react";
import { EASE, SLOW_S } from "../../motion";
import { useDismiss } from "../../interaction/dismiss";
import { placePanel } from "./placement";
import { inHoverZone } from "./zone";

export type PopoverAnchor = {
  x: number;
  y: number;
  /** Radius (px) of the round thing at the anchor (e.g. a graph node), 0 for a point; the panel clears it. */
  radius: number;
};

export type PopoverProps = {
  open: boolean;
  onClose: () => void;
  /**
   * Position relative to `containerRef` when provided, otherwise treated as
   * viewport coordinates.
   */
  anchor: PopoverAnchor;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  widthPx?: number;
  /** The tallest the panel grows to, in px, before its content scrolls inside it; the window less its margins limits it further. */
  maxHeightPx?: number;
  /** Keep the room the panel may grow to clear of the window's edge (the default), so content loading in does not move it; false keeps clear only the room it takes now. */
  reserveRoom?: boolean;
  /** Sit under the anchor, centred, instead of beside it; for a control in the title bar. Beside is the fallback when the page view would hide it. */
  below?: boolean;
  /** Sit over the anchor, its left edge on the anchor's, for a control at the foot of the window. Beside is the fallback when it does not fit. */
  above?: boolean;
  "aria-label"?: string;
  /** Element that owns the coordinate space for `anchor`. */
  containerRef?: RefObject<HTMLElement | null>;
  /**
   * Identity of what the panel shows. When it changes while open, the panel glides to
   * the new anchor and its content fades across.
   */
  contentKey?: string;
  /**
   * Hover-opened panel. The anchor, the panel, and the gap between them form one hover
   * zone, tracked from the pointer's position rather than enter/leave events, so moving
   * from the anchor onto any part of the panel never reads as leaving. An invisible
   * bridge over the gap also keeps the pointer off whatever lies beneath it.
   */
  hover?: PopoverHover;
};

/** Hover-zone callbacks for a hover-opened popover. */
export type PopoverHover = {
  /** Pointer moved within the zone; fires on every move, so it should be idempotent. */
  onInside: () => void;
  /** Pointer left the zone (or the window) after being inside it; fires once per exit. */
  onOutside: () => void;
};

/** The panel's default tallest height, in px. */
const MAX_HEIGHT = 520;
/** Space between the anchor's edge and the panel. */
const OFFSET = 22;
/** How far above the anchor the panel's top sits, so its header lines up with it. */
const HEADER_LIFT = 26;
/** Spring for gliding between anchors. */
const GLIDE = { type: "spring", stiffness: 380, damping: 40, mass: 0.9 } as const;

/** Where the panel sits in the viewport, its measured size, and which side of the anchor it is on. */
type Placement = {
  left: number;
  top: number;
  width: number;
  height: number;
  side: "left" | "right";
  /** The height the panel is limited to, so it always fits the window. */
  limit: number;
};

/**
 * Anchored floating glass sheet portaled to document.body.
 * Sits beside the anchor without touching it, flips and clamps to stay in the
 * viewport, glides when the anchor moves or its content resizes, and fades and settles
 * in and out. Clicks stay on the panel so they do not activate the widget that opened it.
 */
export function Popover({
  open,
  onClose,
  anchor,
  children,
  className,
  style,
  widthPx = 340,
  maxHeightPx = MAX_HEIGHT,
  reserveRoom = true,
  below = false,
  above = false,
  "aria-label": ariaLabel,
  containerRef,
  contentKey,
  hover,
}: PopoverProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<Placement | null>(null);
  const placed = useRef<Placement | null>(null);
  const glideX = useMotionValue(0);
  const glideY = useMotionValue(0);
  const clearance = anchor.radius + OFFSET;
  /** The anchor in viewport coordinates. */
  const originOf = () => {
    const rect = containerRef?.current?.getBoundingClientRect();
    return rect ? { x: rect.left + anchor.x, y: rect.top + anchor.y } : { x: anchor.x, y: anchor.y };
  };
  const origin = originOf();
  /** The content the panel opened with: only a later change of content fades across; the first content arrives with the panel, as one surface. */
  const openedWith = useRef(contentKey);
  if (!open) {
    openedWith.current = contentKey;
  }
  const swapped = contentKey !== openedWith.current;
  const hoverRef = useRef(hover);
  hoverRef.current = hover;
  const hoverable = hover !== undefined;

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const place = () => {
      const panel = panelRef.current;
      if (!panel) {
        return;
      }
      const { x: originX, y: originY } = originOf();
      const width = panel.offsetWidth;
      const height = panel.offsetHeight;
      const { left, top, side, limit } = placePanel({
        originX,
        originY,
        clearance,
        lift: HEADER_LIFT,
        width,
        height,
        reserve: reserveRoom,
        below,
        above,
        anchorRadius: anchor.radius,
        ...(below ? { clearance: 8 } : above ? { clearance: anchor.radius + 10 } : {}),
        maxHeight: maxHeightPx,
        viewportW: window.innerWidth,
        viewportH: window.innerHeight,
        topInset: document.querySelector(".titlebar")?.getBoundingClientRect().bottom ?? 0,
        avoid: getPageLayer() === null ? [] : [getPageLayer()!],
      });
      setPos((prev) =>
        prev &&
        prev.left === left &&
        prev.top === top &&
        prev.width === width &&
        prev.height === height &&
        prev.side === side &&
        prev.limit === limit
          ? prev
          : { left, top, width, height, side, limit },
      );
    };

    place();
    const panel = panelRef.current;
    const observer = new ResizeObserver(place);
    if (panel) {
      observer.observe(panel);
    }
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [open, anchor.x, anchor.y, clearance, containerRef, widthPx, maxHeightPx, reserveRoom, below, above]);

  useLayoutEffect(() => {
    const prev = placed.current;
    placed.current = pos;
    if (!prev || !pos) {
      glideX.set(0);
      glideY.set(0);
      return;
    }
    const dx = prev.left - pos.left;
    const dy = prev.top - pos.top;
    if (dx === 0 && dy === 0) {
      return;
    }
    glideX.set(glideX.get() + dx);
    glideY.set(glideY.get() + dy);
    const x = animate(glideX, 0, GLIDE);
    const y = animate(glideY, 0, GLIDE);
    return () => {
      x.stop();
      y.stop();
    };
  }, [pos, glideX, glideY]);

  useEffect(() => {
    if (!open || !hoverable) {
      return;
    }
    let inside = false;
    const onMove = (e: PointerEvent) => {
      const panel = panelRef.current;
      const zone = hoverRef.current;
      if (!panel || !zone) {
        return;
      }
      const now = inHoverZone(e.clientX, e.clientY, panel.getBoundingClientRect(), originOf(), anchor.radius);
      if (now) {
        zone.onInside();
      } else if (inside) {
        zone.onOutside();
      }
      inside = now;
    };
    const onExit = () => {
      if (inside) {
        inside = false;
        hoverRef.current?.onOutside();
      }
    };
    const root = document.documentElement;
    document.addEventListener("pointermove", onMove);
    root.addEventListener("mouseleave", onExit);
    return () => {
      document.removeEventListener("pointermove", onMove);
      root.removeEventListener("mouseleave", onExit);
    };
  }, [open, hoverable, anchor.x, anchor.y, anchor.radius, containerRef]);

  useDismiss({ open, onDismiss: onClose, surface: panelRef, outside: true });

  const bridge = (() => {
    if (!hoverable || !pos) {
      return null;
    }
    const cx = origin.x - pos.left;
    const cy = origin.y - pos.top;
    const edgeX = pos.side === "left" ? 0 : pos.width;
    const edgeY = Math.max(0, Math.min(cy, pos.height));
    const dx = edgeX - cx;
    const dy = edgeY - cy;
    const length = Math.hypot(dx, dy);
    if (length <= anchor.radius) {
      return null;
    }
    const ux = dx / length;
    const uy = dy / length;
    const sx = cx + ux * anchor.radius;
    const sy = cy + uy * anchor.radius;
    const reach = Math.max(anchor.radius, 6);
    return [
      `${sx - uy * reach},${sy + ux * reach}`,
      `${sx + uy * reach},${sy - ux * reach}`,
      `${edgeX},0`,
      `${edgeX},${pos.height}`,
    ].join(" ");
  })();

  return createPortal(
    <AnimatePresence>
      {open ? (
        <motion.div
          ref={panelRef}
          role="dialog"
          aria-label={ariaLabel}
          className={`popover-glass fixed z-(--z-popover) flex flex-col ${className ?? ""}`}
          style={{
            left: pos ? pos.left : origin.x + clearance,
            top: pos ? pos.top : origin.y - HEADER_LIFT,
            width: `min(${widthPx}px, calc(100vw - 24px))`,
            maxHeight: pos ? pos.limit : `min(${maxHeightPx}px, calc(100vh - 24px))`,
            visibility: pos ? "visible" : "hidden",
            transformOrigin: above ? "24px 100%" : `${pos?.side === "right" ? "right" : "left"} ${HEADER_LIFT}px`,
            x: glideX,
            y: glideY,
            ...style,
          }}
          initial={{ opacity: 0, scale: 0.975 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.985, transition: { duration: SLOW_S * 0.75, ease: EASE } }}
          transition={{ duration: SLOW_S, ease: EASE }}
          onClick={(e) => e.stopPropagation()}
        >
          {bridge ? (
            <svg aria-hidden className="pointer-events-none absolute top-0 left-0 size-px overflow-visible">
              <polygon points={bridge} fill="transparent" pointerEvents="all" />
            </svg>
          ) : null}
          <div
            key={`body-${contentKey}`}
            className={`relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-[inherit] ${swapped ? "popover-glass__body" : ""}`}
          >
            {children}
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}
