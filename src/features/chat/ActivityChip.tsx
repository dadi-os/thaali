import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useAnimationFrame, useReducedMotion } from "motion/react";
import { EASE, FAST_S, SLOW_S } from "../../shared/motion";
import { Caret } from "../../shared/ui/Caret";
import { Tooltip } from "../../shared/overlay/Tooltip";
import type { PresenceState, WorkBlock } from "../../types/hath";
import { UsageBreakdown } from "./work/UsageBreakdown";
import { WorkBody } from "./work/WorkBody";
import { useThought } from "./work/useThread";

export type ActivityChipProps = {
  /** The open agent's presence state; undefined until the agent is listed. */
  state: PresenceState | undefined;
  /** The open agent's id, whose thought in flight the expansion shows. */
  agentId: string;
  /** The block the agent is working in now (from `/thread`); null when it is idle, waiting, or the thread is not read yet. With one, the pill opens. */
  block: WorkBlock | null;
};

/** The widest the pill grows, in px, and the room it leaves at the sides of the column. */
const OPEN_MAX_PX = 560;
const OPEN_MARGIN_PX = 8;
/** The corner radius of the pill open, in px; shut it is a capsule. */
const OPEN_RADIUS = 18;

/** The thread's one activity word: `working` while the agent's loop runs, `waiting` once it ended with a watch, null otherwise. Never names a tool or a target. */
export function activityLabel(state: PresenceState | undefined): string | null {
  return state === "working" || state === "waiting" ? state : null;
}

const BOX_W = 25;
const BOX_H = 14;
const DOT = 4;
/** One pass of a dot from the left edge to dropping off the right. */
const FLOW_MS = 1500;

/** Pose of dot `i` (of three) `ms` into the flow: it swells in at the left, drifts right, then dips and fades off the right edge. */
function flowPose(i: number, ms: number): { transform: string; opacity: string } {
  const p = (ms / FLOW_MS + i / 3) % 1;
  const rise = Math.sin(Math.PI * p);
  const drop = p > 0.72 ? ((p - 0.72) / 0.28) ** 2 : 0;
  const x = 2 + p * (BOX_W - 4) - DOT / 2;
  const y = BOX_H / 2 + drop * 4 - DOT / 2;
  return { transform: `translate(${x}px, ${y}px) scale(${0.55 + 0.45 * rise})`, opacity: String(rise) };
}

/** Three dots flowing left to right, driven per frame without re-rendering. Reduced motion holds them still mid-flow. */
export function ProcessingMark() {
  const reduced = useReducedMotion() ?? false;
  const dots = useRef<Array<HTMLSpanElement | null>>([]);

  useAnimationFrame((time) => {
    dots.current.forEach((el, i) => {
      if (el) {
        Object.assign(el.style, flowPose(i, reduced ? FLOW_MS * 0.3 : time));
      }
    });
  });

  return (
    <span className="relative inline-block shrink-0" style={{ width: BOX_W, height: BOX_H }} aria-hidden>
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          ref={(el) => {
            dots.current[i] = el;
          }}
          className="absolute top-0 left-0 rounded-full bg-sage-deep will-change-transform"
          style={{ width: DOT, height: DOT, ...flowPose(i, FLOW_MS * 0.3) }}
        />
      ))}
    </span>
  );
}

/**
 * The traditional status pill: a soft glass pill above the composer while the agent works or waits. Working shows the flowing
 * dots with `working`; waiting is a still, quieter pill that only says `waiting`. Hovering a working pill tells its model calls
 * and tool calls and tokens; pressing it grows it out to the sides and up into everything the agent is thinking and doing now,
 * live, with its header where it was; Escape or another press closes it. When the agent stops, the pill goes and what it did
 * lands in the thread as a "Worked for" pill (see `WorkButton`).
 */
export function ActivityChip({ state, agentId, block }: ActivityChipProps) {
  const reduced = useReducedMotion() ?? false;
  const label = activityLabel(state);
  const working = state === "working";
  const openable = working && block !== null;
  const [open, setOpen] = useState(false);
  const shown = open && openable;
  const bodyId = useId();
  const slot = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const [room, setRoom] = useState<{ shut: number; open: number } | null>(null);
  const thought = useThought(agentId);
  useLayoutEffect(() => {
    const measure = () => {
      const own = slot.current?.offsetWidth;
      const column = slot.current?.parentElement?.parentElement?.clientWidth;
      if (own !== undefined && column !== undefined && own > 0) {
        setRoom({ shut: own, open: Math.max(own, Math.min(OPEN_MAX_PX, column - OPEN_MARGIN_PX * 2)) });
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (slot.current !== null) {
      observer.observe(slot.current);
      const row = slot.current.parentElement?.parentElement;
      if (row !== null && row !== undefined) {
        observer.observe(row);
      }
    }
    return () => observer.disconnect();
  }, [label, openable]);
  // While it is open the newest line stays in view unless the reader scrolled up.
  useEffect(() => {
    const pane = scroller.current;
    const content = inner.current;
    if (!shown || pane === null || content === null) {
      return undefined;
    }
    pinned.current = true;
    const follow = () => {
      if (pinned.current) {
        pane.scrollTop = pane.scrollHeight;
      }
    };
    const onScroll = () => {
      pinned.current = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 24;
    };
    const observer = new ResizeObserver(follow);
    observer.observe(content);
    pane.addEventListener("scroll", onScroll);
    follow();
    return () => {
      observer.disconnect();
      pane.removeEventListener("scroll", onScroll);
    };
  }, [shown]);
  const transition = reduced ? { duration: 0 } : { duration: 0.28, ease: EASE };
  const face = (
    <>
      {working ? <ProcessingMark /> : null}
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={label}
          role="status"
          aria-label={label ?? undefined}
          className={`relative tracking-[0.03em] lowercase ${working ? "text-sage-text" : "text-ink-muted"}`}
          initial={{ opacity: 0, y: 3 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -3 }}
          transition={{ duration: FAST_S, ease: EASE }}
        >
          {label}
        </motion.span>
      </AnimatePresence>
      {openable ? <Caret points={shown ? "down" : "up"} line="row" /> : null}
    </>
  );
  const padding = working ? "pr-3.5 pl-2.5" : "px-3.5";
  return (
    <AnimatePresence initial={false}>
      {label ? (
        <motion.div
          key="activity-chip"
          initial={{ opacity: 0, y: 6, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 4, scale: 0.96 }}
          transition={{ duration: SLOW_S, ease: EASE }}
          className="relative flex"
          onKeyDown={(event) => {
            if (event.key === "Escape" && shown) {
              setOpen(false);
              event.stopPropagation();
            }
          }}
        >
          {/* The pill's place in the row: the same face, unseen, so the row keeps its size while the pill above it grows. */}
          <div ref={slot} aria-hidden className={`pointer-events-none invisible inline-flex items-center gap-2 py-1.5 text-[13px] font-medium ${padding}`}>
            {face}
          </div>
          <motion.div
            className={`activity-chip pointer-events-auto absolute bottom-0 left-1/2 flex flex-col overflow-hidden text-[13px] font-medium ${working ? "" : "activity-chip--waiting"} ${shown ? "activity-chip--open" : ""}`}
            style={{ x: "-50%" }}
            initial={false}
            animate={{ width: room === null ? "auto" : shown ? room.open : room.shut, borderRadius: shown ? OPEN_RADIUS : 999 }}
            transition={{ width: transition, borderRadius: transition }}
          >
            <AnimatePresence initial={false}>
              {shown && block !== null ? (
                <motion.div
                  key="body"
                  id={bodyId}
                  role="region"
                  aria-label="What the agent is doing now"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={reduced ? { duration: 0 } : { height: { duration: 0.26, ease: EASE }, opacity: { duration: 0.18, ease: EASE, delay: 0.08 } }}
                  className="overflow-hidden"
                >
                  <div ref={scroller} className="scroll max-h-[min(50vh,420px)] overflow-y-auto overscroll-contain border-b border-sage-line px-3 pt-3 pb-2.5 font-normal text-ink-muted">
                    <div ref={inner}>
                      <WorkBody agentId={agentId} block={block} thought={thought} />
                    </div>
                  </div>
                </motion.div>
              ) : null}
            </AnimatePresence>
            {openable ? (
              <Tooltip className="flex w-full justify-center" content={<UsageBreakdown usage={block.usage} toolCalls={block.tool_calls} />}>
                <button type="button" aria-expanded={shown} aria-controls={shown ? bodyId : undefined} onClick={() => setOpen(!open)} className={`activity-chip__face ui-trans inline-flex items-center justify-center gap-2 py-1.5 ${padding}`}>
                  {face}
                </button>
              </Tooltip>
            ) : (
              <span className={`inline-flex items-center justify-center gap-2 py-1.5 ${padding}`}>{face}</span>
            )}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
