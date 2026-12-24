/** How long the wheel is quiet before a two-finger swipe counts as lifted, in ms (momentum events arrive closer than this). */
export const SWIPE_IDLE_MS = 130;
/** How much more horizontal than vertical the first movement of a gesture must be for it to be a swipe through workspaces rather than a scroll of the list. */
export const SWIPE_DOMINANCE = 1.5;

/** Where a wheel gesture stands: which way it was decided to go (and so which the other is ignored), how far the content has been pulled (px, positive to the right), and when it last moved. */
export type Gesture = { axis: "none" | "x" | "y"; pulled: number; at: number };

export const REST: Gesture = { axis: "none", pulled: 0, at: Number.NEGATIVE_INFINITY };

/**
 * One wheel event of a gesture. The first movement of a burst decides its axis and it keeps it until the wheel falls quiet: a gesture that began vertical never turns into a swipe, and a
 * swipe never scrolls the list. In a swipe the content follows the fingers (a finger moving right is a negative `dx` on a trackpad with natural scrolling), starting from `from`, where it
 * rests at that moment (it may still be settling from the last swipe).
 */
export function stepWheel(gesture: Gesture, event: { dx: number; dy: number; at: number }, from: number): Gesture {
  const fresh = event.at - gesture.at > SWIPE_IDLE_MS;
  const base: Gesture = fresh ? { axis: "none", pulled: from, at: event.at } : gesture;
  const axis = base.axis !== "none" ? base.axis : Math.abs(event.dx) > Math.abs(event.dy) * SWIPE_DOMINANCE ? "x" : Math.abs(event.dx) + Math.abs(event.dy) === 0 ? "none" : "y";
  return { axis, pulled: axis === "x" ? base.pulled - event.dx : base.pulled, at: event.at };
}

/** What a pull of `pulled` px looks like on screen: free while there is a workspace that way, resisted (and bounded) where there is none, like a list pulled past its end. */
export function shown(pulled: number, width: number, hasPrev: boolean, hasNext: boolean): number {
  const blocked = (pulled > 0 && !hasPrev) || (pulled < 0 && !hasNext);
  if (!blocked) {
    return Math.max(-width, Math.min(width, pulled));
  }
  const reach = width * 0.22;
  return Math.sign(pulled) * reach * (1 - Math.exp(-Math.abs(pulled) / (width * 0.6)));
}

/** How far a pull must go to count, in px: a short, deliberate swipe of a narrow list. */
export function threshold(width: number): number {
  return Math.min(90, Math.max(48, width * 0.28));
}

/** Where a released pull goes: on to the next workspace (pulled left), back to the previous (pulled right), or stays. */
export function settle(pulled: number, width: number, hasPrev: boolean, hasNext: boolean): "next" | "prev" | "stay" {
  if (pulled <= -threshold(width) && hasNext) return "next";
  if (pulled >= threshold(width) && hasPrev) return "prev";
  return "stay";
}
