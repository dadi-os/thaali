import { useRef } from "react";
import { useAnimationFrame, useReducedMotion } from "motion/react";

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
