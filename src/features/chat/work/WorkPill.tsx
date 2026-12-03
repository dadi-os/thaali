import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { AnimatePresence, animate, motion, useReducedMotion } from "motion/react";
import { EASE } from "../../../shared/motion";
import { Caret } from "../../../shared/ui/Caret";
import { Icon } from "../../../shared/ui/Icon";
import { Tooltip } from "../../../shared/overlay/Tooltip";
import { ProcessingMark } from "./ProcessingMark";
import { land, leave, peek, track } from "./flight";

/** What the pill says it is: the agent working or waiting now, or a block of work that finished or failed. */
export type PillKind = "working" | "waiting" | "worked" | "failed";

/** The pill's height, horizontal padding and corner radius shut and open, in px. See WorkPill.md. */
export const PILL_H = 32;
const PAD_X = 14;
const RADIUS_SHUT = 999;
const RADIUS_OPEN = 18;
/** How far from the column's edge an open pill stays, and the widest it grows. */
const MARGIN = 8;
/** Width and radius ease over 280 ms; content opens 260 ms and fades in a beat behind. */
const GROW = { duration: 0.28, ease: EASE } as const;
const CONTENT = { height: { duration: 0.26, ease: EASE }, opacity: { duration: 0.18, ease: EASE, delay: 0.08 } } as const;
/** The flight from the composer to the thread: 420 ms. The old face fades in the first 160 ms, the new one in from 100 ms. */
const FLIGHT_S = 0.42;

/** Props of {@link WorkPill}. */
export type WorkPillProps = {
  kind: PillKind;
  /** The pill's words: "working", "Worked for 3 min". */
  label: string;
  /** Quieter words after them: " · 6 tool calls · 264k tokens". */
  quiet?: string;
  /** Hover content; the pill is not a tooltip anchor without it. */
  tooltip?: ReactNode;
  /** What the pill opens onto; without it the pill only shows. */
  body?: ReactNode;
  bodyLabel?: string;
  /** Which way it grows: `down` in the thread, below its header; `up` above the composer, over the thread, with its header staying where it was. */
  grow: "down" | "up";
  /** Told when the pill opens or shuts. */
  onOpenChange?: (open: boolean) => void;
  /** The open body keeps its newest line in view unless the reader scrolled up. */
  follow?: boolean;
  /** The widest it opens, in px (the column's width less its margins when absent). */
  maxOpen?: number;
  /**
   * The block this pill carries. A pill with `leaves` records where it was when it goes, and the pill with `lands` for the same
   * block starts there and travels to its place in the thread.
   */
  flight?: { blockId: string; as: "leaves" | "lands" };
};

/**
 * The one status pill: the live pill above the composer and every "Worked for" block in the thread are this object. A soft
 * glass capsule (32 px, the status pill above the composer as it always looked), one line of 13 px type with its glyph, the words and quieter facts; pressing it grows it out to the
 * sides and down (up over the thread when it sits above the composer) into what the agent did; hovering shows its tooltip.
 * When a pill `lands` for a block whose live pill `leaves`, it starts where that one was and travels to its slot as the face
 * changes over. All geometry and motion is in WorkPill.md; Khisso's port copies it.
 */
export function WorkPill({ kind, label, quiet, tooltip, body, bodyLabel, grow, follow = false, maxOpen, flight, onOpenChange }: WorkPillProps) {
  const reduced = useReducedMotion() ?? false;
  const up = grow === "up";
  const [open, setOpen] = useState(false);
  const shown = open && body !== undefined;
  const change = (next: boolean) => {
    setOpen(next);
    onOpenChange?.(next);
  };
  const bodyId = useId();
  const slot = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLSpanElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const from = useRef<DOMRect | null>(flight?.as === "lands" ? peek(flight.blockId) : null);
  const [room, setRoom] = useState<{ shut: number; open: number; column: number } | null>(null);
  const [arriving, setArriving] = useState(from.current !== null);
  const blockId = flight?.blockId;
  const leaves = flight?.as === "leaves";

  useLayoutEffect(() => {
    const measure = () => {
      const own = row.current === null ? undefined : row.current.offsetWidth + PAD_X * 2;
      const column = (slot.current?.closest("[data-pill-column]") ?? slot.current?.parentElement)?.clientWidth;
      if (own !== undefined && column !== undefined && own > PAD_X * 2) {
        const wide = Math.min(maxOpen ?? column, column - (up ? MARGIN * 2 : 0));
        setRoom({ shut: Math.min(own, column), open: Math.max(own, wide), column });
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const el of [row.current, slot.current?.closest("[data-pill-column]") ?? slot.current?.parentElement]) {
      if (el) {
        observer.observe(el);
      }
    }
    return () => observer.disconnect();
  }, [label, quiet, kind, up, maxOpen]);

  // A pill that leaves keeps telling where it is, for the one that lands.
  useLayoutEffect(() => {
    if (leaves && blockId !== undefined && pill.current !== null) {
      track(blockId, pill.current.getBoundingClientRect());
    }
  });
  useLayoutEffect(() => {
    if (!leaves || blockId === undefined) {
      return undefined;
    }
    return () => leave(blockId);
  }, [leaves, blockId]);

  // A pill that lands starts at the live pill's place, bottom edge and middle, and travels to its own; a slot off screen fades in instead.
  useLayoutEffect(() => {
    const start = from.current;
    const el = wrap.current;
    if (start === null || el === null || blockId === undefined) {
      return;
    }
    from.current = null;
    land(blockId);
    const end = el.getBoundingClientRect();
    const visible = end.bottom > 0 && end.top < window.innerHeight;
    const done = () => setArriving(false);
    if (reduced) {
      done();
      return;
    }
    if (!visible) {
      el.style.opacity = "0";
      void animate(el, { opacity: [0, 1], y: [6, 0] }, { duration: GROW.duration, ease: EASE }).then(done);
      return;
    }
    // The offset from the slot is read every frame, not once: the thread keeps scrolling to its bottom while the pill travels, and a
    // fixed offset would end off the slot, then jump. The slot (outside the transform) is where the pill belongs now.
    const home = slot.current ?? el;
    const place = (progress: number) => {
      const at = home.getBoundingClientRect();
      const dx = start.left + start.width / 2 - (at.left + at.width / 2);
      const dy = start.bottom - at.bottom;
      el.style.transform = `translate(${dx * (1 - progress)}px, ${dy * (1 - progress)}px)`;
    };
    place(0);
    const flight = animate(0, 1, { duration: FLIGHT_S, ease: EASE, onUpdate: place, onComplete: () => { el.style.transform = ""; done(); } });
    return () => {
      flight.stop();
      el.style.transform = "";
    };
  }, [reduced]);

  useEffect(() => {
    const pane = scroller.current;
    const content = inner.current;
    if (!shown || !follow || pane === null || content === null) {
      return undefined;
    }
    pinned.current = true;
    const stay = () => {
      if (pinned.current) {
        pane.scrollTop = pane.scrollHeight;
      }
    };
    const onScroll = () => {
      pinned.current = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 24;
    };
    const observer = new ResizeObserver(stay);
    observer.observe(content);
    pane.addEventListener("scroll", onScroll);
    stay();
    return () => {
      observer.disconnect();
      pane.removeEventListener("scroll", onScroll);
    };
  }, [shown, follow]);

  const glyph =
    kind === "working" ? (
      <ProcessingMark />
    ) : kind === "failed" ? (
      <Icon name="alert" size={13} />
    ) : kind === "worked" ? (
      <span className="work-pill__bolt">
        <Icon name="bolt" size={11} style={{ fill: "currentColor", strokeLinejoin: "round" }} />
      </span>
    ) : null;
  const words = (
    <span className="max-w-[var(--pill-text)] truncate">
      <span className="work-pill__word">{label}</span>
      {quiet === undefined || quiet === "" ? null : <span className="work-pill__quiet">{quiet}</span>}
    </span>
  );
  const face = (
    <span ref={row} className="relative flex shrink-0 items-center gap-[7px]">
      {glyph}
      <motion.span key={label} initial={arriving ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={{ duration: 0.2, delay: 0.1, ease: EASE }} className="flex items-center">
        {words}
      </motion.span>
      {arriving ? (
        <motion.span aria-hidden className="absolute inset-0 flex items-center gap-[7px]" initial={{ opacity: 1 }} animate={{ opacity: 0 }} transition={{ duration: 0.16, ease: EASE }}>
          <ProcessingMark />
          <span>working</span>
        </motion.span>
      ) : null}
      {body === undefined ? null : <Caret points={shown ? "down" : up ? "up" : "right"} line="row" />}
    </span>
  );
  const head =
    body === undefined ? (
      <span role="status" aria-label={label} className="work-pill__head">
        {face}
      </span>
    ) : (
      <button type="button" className="work-pill__head work-pill__head--button ui-trans" aria-expanded={shown} aria-controls={shown ? bodyId : undefined} onClick={() => change(!open)}>
        {face}
      </button>
    );
  const transition = reduced ? { duration: 0 } : GROW;
  const target = room === null ? "auto" : shown ? room.open : room.shut;
  return (
    <div
      ref={slot}
      className={up ? "relative flex" : "flex w-full justify-center"}
      onKeyDown={(event) => {
        if (event.key === "Escape" && shown) {
          change(false);
          event.stopPropagation();
        }
      }}
    >
      {up ? <div aria-hidden className="pointer-events-none invisible" style={{ width: room?.shut, height: PILL_H }} /> : null}
      <div ref={wrap} className={up ? "absolute bottom-0 left-1/2 -translate-x-1/2" : "max-w-full"}>
        <motion.div
          ref={pill}
          className={`work-pill work-pill--${kind} ${up ? "work-pill--float" : ""} flex ${up ? "flex-col-reverse" : "flex-col"}`}
          data-open={shown ? "" : undefined}
          data-grow={grow}
          style={{ "--pill-text": `${Math.max(80, (room?.column ?? 400) - PAD_X * 2 - 48)}px` } as CSSProperties}
          initial={arriving && from.current !== null ? { width: from.current.width, borderRadius: RADIUS_SHUT } : false}
          animate={{ width: target, borderRadius: shown ? RADIUS_OPEN : RADIUS_SHUT }}
          transition={{ width: transition, borderRadius: transition }}
        >
          {tooltip === undefined ? head : (
            <Tooltip className="flex w-full justify-center" content={tooltip}>
              {head}
            </Tooltip>
          )}
          <AnimatePresence initial={false}>
            {shown ? (
              <motion.div key="body" id={bodyId} role="region" aria-label={bodyLabel ?? label} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={reduced ? { duration: 0 } : CONTENT} className="overflow-hidden">
                <div ref={scroller} className="work-pill__body scroll">
                  <div ref={inner}>{body}</div>
                </div>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </motion.div>
      </div>
    </div>
  );
}
