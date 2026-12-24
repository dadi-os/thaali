import { animate, useMotionValue, useReducedMotion, type MotionValue } from "motion/react";
import { useEffect, useRef, useState, type RefObject } from "react";
import { EASE, FAST_S, SPRING } from "../../../shared/motion";
import { REST, SWIPE_IDLE_MS, settle, shown, stepWheel, threshold, type Gesture } from "./swipe";

/** Which neighbour a swipe is heading for while it is held past the threshold. */
export type Peek = "next" | "prev" | null;

/**
 * Two-finger horizontal swiping over a list, to step through the workspaces. The list follows the fingers (`x`), resisted at either end; lifting past the threshold slides it off, `onStep`
 * chooses the neighbour, and the new list settles in from the side it lies on (the caller draws it without its own entrance, see `swiped`); lifting short of it springs back. A new gesture takes
 * over from wherever the list is, so a swipe can be caught mid-flight. Vertical movement is never taken: a gesture that starts as a scroll stays one. Under reduced motion nothing follows the
 * fingers: a swipe past the threshold changes workspace and the caller's own crossfade is the whole motion. `peek` says which neighbour a held swipe would choose, for the header to show.
 */
export function useSwipe({ target, active, hasPrev, hasNext, onStep }: { target: RefObject<HTMLElement | null>; active: boolean; hasPrev: boolean; hasNext: boolean; onStep: (direction: "next" | "prev") => void }): { x: MotionValue<number>; peek: Peek; swiping: boolean; swiped: RefObject<boolean> } {
  const reduced = useReducedMotion() ?? false;
  const x = useMotionValue(0);
  const [peek, setPeek] = useState<Peek>(null);
  const [swiping, setSwiping] = useState(false);
  const swiped = useRef(false);
  const live = useRef({ hasPrev, hasNext, onStep, reduced });
  live.current = { hasPrev, hasNext, onStep, reduced };

  useEffect(() => {
    const element = target.current;
    if (element === null || !active) {
      return undefined;
    }
    let gesture: Gesture = REST;
    let timer = 0;
    let motion: { stop: () => void } | null = null;
    let held: Peek = null;
    let visible = false;
    const width = () => element.clientWidth || 264;
    const end = () => {
      const { hasPrev: prev, hasNext: next, onStep: step, reduced: still } = live.current;
      const wide = width();
      const go = gesture.axis === "x" ? settle(gesture.pulled, wide, prev, next) : "stay";
      gesture = REST;
      held = null;
      setPeek(null);
      if (go === "stay") {
        motion = animate(x, 0, SPRING);
        timer = window.setTimeout(() => setSwiping(false), 500);
        visible = false;
        return;
      }
      const sign = go === "next" ? -1 : 1;
      const arrive = () => {
        swiped.current = !still;
        step(go);
        x.set(-sign * wide * 0.35);
        motion = animate(x, 0, SPRING);
        window.setTimeout(() => (swiped.current = false), 600);
        timer = window.setTimeout(() => setSwiping(false), 900);
        visible = false;
      };
      if (still) {
        arrive();
        return;
      }
      motion = animate(x, sign * wide, { duration: FAST_S, ease: EASE, onComplete: arrive });
    };
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.deltaMode !== 0) {
        return;
      }
      const next = stepWheel(gesture, { dx: event.deltaX, dy: event.deltaY, at: event.timeStamp }, live.current.reduced ? 0 : x.get());
      if (next.axis !== "x") {
        gesture = next;
        return;
      }
      event.preventDefault();
      if (gesture.axis !== "x") {
        motion?.stop();
        motion = null;
      }
      window.clearTimeout(timer);
      gesture = next;
      const { hasPrev: prev, hasNext: following, reduced: still } = live.current;
      const wide = width();
      if (!still) {
        x.set(shown(gesture.pulled, wide, prev, following));
      }
      const over = Math.abs(gesture.pulled) >= threshold(wide);
      const heading: Peek = !over ? null : gesture.pulled < 0 ? (following ? "next" : null) : prev ? "prev" : null;
      if (heading !== held) {
        held = heading;
        setPeek(heading);
      }
      if (!visible) {
        visible = true;
        setSwiping(true);
      }
      timer = window.setTimeout(end, SWIPE_IDLE_MS);
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      element.removeEventListener("wheel", onWheel);
      window.clearTimeout(timer);
      motion?.stop();
    };
  }, [target, x, active]);

  return { x, peek, swiping, swiped };
}
