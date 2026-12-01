import { useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useAnimationFrame, useReducedMotion } from "motion/react";
import { EASE, SLOW_S } from "../../shared/motion";
import type { PresenceState } from "../../types/hath";

export type ActivityChipProps = {
  /** The open agent's presence state; undefined until the agent is listed. */
  state: PresenceState | undefined;
  /** Hath's own short activity phrase ("Reading chase.com") while the agent works; null when Hath sends none. */
  activity?: string | null;
};

/**
 * What the chip says: Hath's own short activity phrase while the agent works (else `working`), `waiting` once its loop ended
 * with a watch, and null at rest. The phrase is Hath's as sent: nothing here derives or names a tool, and a waiting agent's
 * target is never shown.
 */
export function activityLabel(state: PresenceState | undefined, activity: string | null = null): string | null {
  if (state === "working") {
    const phrase = activity?.trim() ?? "";
    return phrase === "" ? "working" : phrase;
  }
  return state === "waiting" ? "waiting" : null;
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
 * Soft glass pill that floats above the composer while the agent works or waits. Working shows the flowing dots with Hath's
 * short activity phrase on one line (cut with an ellipsis when long; a screen reader hears it whole), cross-fading in place as
 * it changes while the pill eases to the new phrase's width, or `working` when Hath sends none; waiting is a still, quieter pill that only says `waiting`.
 */
export function ActivityChip({ state, activity = null }: ActivityChipProps) {
  const label = activityLabel(state, activity);
  const working = state === "working";
  const phrase = label !== null && label !== "working" && label !== "waiting";
  const reduced = useReducedMotion() ?? false;
  const measure = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    setWidth(measure.current?.offsetWidth ?? null);
  }, [label]);
  const words = `min-w-0 truncate ${phrase ? "" : "tracking-[0.03em] lowercase"} ${working ? "text-sage-text" : "text-ink-muted"}`;
  return (
    <AnimatePresence initial={false}>
      {label ? (
        <motion.div
          key="activity-chip"
          role="status"
          aria-live="polite"
          aria-label={label}
          initial={{ opacity: 0, y: 6, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 4, scale: 0.96 }}
          transition={{ duration: SLOW_S, ease: EASE }}
          className="pointer-events-none flex min-w-0"
        >
          <span
            className={`activity-chip relative inline-flex max-w-[min(320px,100%)] items-center gap-2 rounded-full py-1.5 text-[13px] font-medium ${working ? "pr-3.5 pl-2.5" : "activity-chip--waiting px-3.5"}`}
          >
            {working ? <ProcessingMark /> : null}
            <span ref={measure} aria-hidden className={`pointer-events-none invisible absolute whitespace-nowrap ${words}`}>
              {label}
            </span>
            <motion.span
              className="grid min-w-0 overflow-hidden"
              initial={false}
              animate={width === null ? undefined : { width }}
              transition={reduced ? { duration: 0 } : { duration: SLOW_S, ease: EASE }}
            >
              <AnimatePresence initial={false}>
                <motion.span
                  key={label}
                  className={`relative [grid-area:1/1] ${words}`}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: SLOW_S, ease: EASE }}
                >
                  {label}
                </motion.span>
              </AnimatePresence>
            </motion.span>
          </span>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
