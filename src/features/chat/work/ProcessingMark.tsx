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

/** Where dot `i` rests when parked: evenly spaced on the line, full size, a little quieter. */
function restPose(i: number): { transform: string; opacity: string } {
  const x = 2 + ((i + 0.5) / 3) * (BOX_W - 4) - DOT / 2;
  return { transform: `translate(${x}px, ${BOX_H / 2 - DOT / 2}px) scale(1)`, opacity: "0.7" };
}

/** How long the dots take to glide between flowing and parked, in ms. */
const PARK_MS = 420;

/** The pose of dot `i` when `park` (0 flowing, 1 parked) of the way to rest from where the flow has it. */
function pose(i: number, ms: number, park: number): { transform: string; opacity: string } {
  const flow = flowPose(i, ms);
  if (park <= 0) return flow;
  const rest = restPose(i);
  const read = (t: string) => t.match(/-?[\d.]+/g)!.map(Number) as [number, number, number];
  const [fx, fy, fs] = read(flow.transform);
  const [rx, ry, rs] = read(rest.transform);
  const k = park * park * (3 - 2 * park);
  return {
    transform: `translate(${fx + (rx - fx) * k}px, ${fy + (ry - fy) * k}px) scale(${fs + (rs - fs) * k})`,
    opacity: String(Number(flow.opacity) + (Number(rest.opacity) - Number(flow.opacity)) * k),
  };
}

/**
 * Three dots flowing left to right, driven per frame without re-rendering. `parked` brings them to rest on the line: they glide
 * there over {@link PARK_MS} as the flow slows, and glide back into the flow when it ends (the mark of a waiting agent). Reduced
 * motion holds them still, flowing mid-pass or parked, and changes between the two at once.
 */
export function ProcessingMark({ parked = false }: { parked?: boolean }) {
  const reduced = useReducedMotion() ?? false;
  const dots = useRef<Array<HTMLSpanElement | null>>([]);
  const state = useRef({ park: parked ? 1 : 0, phase: FLOW_MS * 0.3, last: 0 });

  useAnimationFrame((time) => {
    const s = state.current;
    const dt = s.last === 0 ? 0 : Math.min(64, time - s.last);
    s.last = time;
    const target = parked ? 1 : 0;
    s.park = reduced ? target : s.park + Math.sign(target - s.park) * Math.min(Math.abs(target - s.park), dt / PARK_MS);
    if (!reduced) {
      s.phase += dt * (1 - s.park);
    }
    dots.current.forEach((el, i) => {
      if (el) {
        Object.assign(el.style, pose(i, reduced ? FLOW_MS * 0.3 : s.phase, s.park));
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
          style={{ width: DOT, height: DOT, ...pose(i, FLOW_MS * 0.3, parked ? 1 : 0) }}
        />
      ))}
    </span>
  );
}
