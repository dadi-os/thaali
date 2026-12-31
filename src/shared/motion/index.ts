/**
 * Motion: the one place a duration, easing, spring or enter/exit shape is chosen. Components spread a preset
 * or import a token; none writes a number. The CSS counterparts (`--ease`, `--fast`, `--slow`, `--slower`,
 * `--breath` in the theme tokens) carry the same values for styles that animate in CSS.
 */

/** The easing every interface transition shares: quick off the mark, a long soft landing. */
export const EASE = [0.22, 0.61, 0.36, 1] as const;

/** A leading status slot opening or closing beside an agent's name: the name slides over as the slot's width moves. */
export const SLOT_SLIDE = { duration: 0.18, ease: EASE } as const;

/** An ease-in for things leaving: they pick up speed instead of braking. */
export const EASE_OUT = [0.4, 0, 1, 1] as const;

/** Hover, press and focus changes, in seconds. */
export const FAST_S = 0.18;

/** Interactive UI motion, snappy but readable, in seconds. */
export const SLOW_S = 0.32;

/** Longer transitions for content arriving or leaving a region, in seconds. */
export const SLOWER_S = 0.55;

/** One slow ambient pulse (a live marker breathing), in seconds. */
export const BREATH_S = 2.4;

/** How long a dismissed overlay takes to leave: faster than it arrived, in seconds. */
export const LEAVE_S = 0.16;

/** A spring for things that follow the pointer or settle into place: lively, no overshoot beyond a hair. */
export const SPRING = { type: "spring", stiffness: 520, damping: 42, mass: 0.8 } as const;

/** The Now grid reflowing as agents start, finish and are read: tiles entering, leaving and gliding to new places (Khisso's 0.6 s response, 0.8 damping). */
export const SPRING_REFLOW = { type: "spring", stiffness: 110, damping: 17, mass: 1 } as const;

/** A softer spring for a selection indicator sliding between options. */
export const SPRING_GLIDE = { type: "spring", stiffness: 420, damping: 38, mass: 0.85 } as const;

/**
 * Presence preset for content that arrives after its container is on screen (loaded
 * sections, new log rows): it eases open in height while fading in, and closes the
 * same way, so the surrounding panel grows and shrinks smoothly instead of jumping.
 * Spread onto a `motion` element that has `overflow: hidden`.
 */
export const REVEAL = {
  initial: { opacity: 0, height: 0 },
  animate: { opacity: 1, height: "auto" },
  exit: { opacity: 0, height: 0 },
  transition: {
    height: { duration: SLOWER_S, ease: EASE },
    opacity: { duration: SLOWER_S, ease: EASE, delay: 0.06 },
  },
} as const;

/** A thing arriving in place: fades and rises a few pixels. For list rows, cards and sections. */
export const RISE = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: 4, transition: { duration: LEAVE_S, ease: EASE_OUT } },
  transition: { duration: SLOW_S, ease: EASE },
} as const;

/** A thing arriving as a plain fade, for content that must not move. */
export const FADE = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0, transition: { duration: LEAVE_S, ease: EASE_OUT } },
  transition: { duration: SLOW_S, ease: EASE },
} as const;

/** How long a page takes to settle in, in ms: the native page view waits for it, so it appears on a page that has stopped moving. */
export const PAGE_IN_MS = 240;

/** A page taking over the middle view and giving it back: a calm settle, fading while it lifts a few pixels in, and fading with the smallest drop out. */
export const PAGE = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: 4, transition: { duration: LEAVE_S, ease: EASE_OUT } },
  transition: { duration: PAGE_IN_MS / 1000, ease: EASE },
} as const;

/** The dim layer behind a dialog or sheet. */
export const SCRIM = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0, transition: { duration: LEAVE_S, ease: EASE_OUT } },
  transition: { duration: 0.22, ease: EASE },
} as const;

/** A tooltip arriving: a soft fade with the smallest rise (the rise is the caller's, none under reduced motion), and a quicker fade away. */
export const TOOLTIP_IN = { duration: 0.18, ease: [0.16, 1, 0.3, 1] } as const;
export const TOOLTIP_OUT = { duration: 0.11, ease: EASE_OUT } as const;

/** A dialog panel: scales up from slightly small and leaves a little quicker. */
export const DIALOG = {
  initial: { opacity: 0, scale: 0.96, y: 8 },
  animate: { opacity: 1, scale: 1, y: 0 },
  exit: { opacity: 0, scale: 0.98, y: 4, transition: { duration: LEAVE_S, ease: EASE_OUT } },
  transition: { duration: SLOW_S, ease: EASE },
} as const;

/** A side sheet: slides in from its edge. `from` is the side it enters from. */
export function sheetMotion(from: "left" | "right") {
  const sign = from === "right" ? 1 : -1;
  return {
    initial: { opacity: 0, x: 28 * sign },
    animate: { opacity: 1, x: 0 },
    exit: { opacity: 0, x: 20 * sign, transition: { duration: LEAVE_S, ease: EASE_OUT } },
    transition: { duration: SLOW_S, ease: EASE },
  } as const;
}

/** A floating sheet: lifts off the edge it enters from, growing from slightly small to full size. */
export function floatingSheetMotion(from: "left" | "right") {
  const sign = from === "right" ? 1 : -1;
  return {
    initial: { opacity: 0, x: 48 * sign, scale: 0.97 },
    animate: { opacity: 1, x: 0, scale: 1, transition: { type: "spring", stiffness: 380, damping: 34, mass: 0.9 } },
    exit: { opacity: 0, x: 32 * sign, scale: 0.98, transition: { duration: LEAVE_S, ease: EASE_OUT } },
  } as const;
}

/**
 * A list replaced by another beside it (a workspace's tabs when another workspace is chosen), as variants: `initial="enter" animate="show" exit="leave"` with `custom` the {@link ListSwitch} (also given to the
 * enclosing `AnimatePresence`, so the list that is leaving reads it too). The new list slides in from the side it lies on and the old one slips away the other way.
 */
export type ListSwitch = { direction: 1 | -1 };
export const listSwitchVariants = {
  enter: ({ direction }: ListSwitch) => ({ opacity: 0, x: 14 * direction }),
  show: { opacity: 1, x: 0, transition: { duration: SLOW_S, ease: EASE } },
  leave: ({ direction }: ListSwitch) => ({ opacity: 0, x: -10 * direction, transition: { duration: LEAVE_S, ease: EASE_OUT } }),
} as const;

/** A row of a list that can be reordered gliding to its new place; spread on a `motion` element with `layout="position"`. */
export const REORDER = { layout: "position", transition: SPRING } as const;

/**
 * A row of a live list (tabs, workspaces) arriving or leaving: it fades in with a hair of rise and fades out quickly, while its siblings glide to their new places on the reorder spring.
 * Spread on a `motion` element that is a direct child of an `AnimatePresence initial={false}` with `mode="popLayout"`, so the first draw of a list is still.
 */
export const ROW = {
  layout: "position",
  initial: { opacity: 0, y: -4 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, transition: { duration: LEAVE_S, ease: EASE_OUT } },
  transition: { layout: SPRING, opacity: { duration: SLOW_S, ease: EASE }, y: { duration: SLOW_S, ease: EASE } },
} as const;

/** A small mark appearing or going (the loaded dot): it grows from nothing and shrinks away. */
export const DOT = {
  initial: { scale: 0 },
  animate: { scale: 1 },
  exit: { scale: 0 },
  transition: { duration: FAST_S, ease: EASE },
} as const;

/** A section appearing or going as a whole (the Agents folder): it opens in height and fades, and closes the same way, quicker than a disclosure. */
export const SECTION = {
  initial: { opacity: 0, height: 0 },
  animate: { opacity: 1, height: "auto" },
  exit: { opacity: 0, height: 0, transition: { duration: LEAVE_S, ease: EASE_OUT } },
  transition: { duration: SLOW_S, ease: EASE },
} as const;

/**
 * A menu or popover surface opening at its anchor, in the command bar's mechanical language: it drops the last few px into place on the bar's curve as it
 * fades in, and only fades as it goes. The curve is `MECH` below and the times are `--cmd-move` and `--cmd-fade`.
 */
export const MENU = {
  initial: { opacity: 0, y: -5 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, transition: { duration: 0.14, ease: EASE_OUT } },
  transition: { y: { duration: 0.26, ease: [0.6, 0, 0.15, 1] }, opacity: { duration: 0.14, ease: EASE } },
} as const;

/** A sheet hanging from the edge it belongs to (a page's question under its toolbar): it drops down from that edge and goes back up it. */
export const SHEET = {
  initial: { opacity: 0, y: -18 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -12, transition: { duration: LEAVE_S, ease: EASE_OUT } },
  transition: { duration: SLOW_S * 0.85, ease: EASE },
} as const;

/** A toast entering from the corner it is anchored to and leaving sideways. */
export const TOAST = {
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, transition: { duration: LEAVE_S, ease: EASE_OUT } },
  transition: { duration: SLOW_S, ease: EASE },
} as const;

/** A name that has become editable: the line under the text draws out from its start while the text holds still. Spread on the underline, with `transform-origin` at its left. */
export const NAME_LINE = {
  initial: { opacity: 0, scaleX: 0 },
  animate: { opacity: 1, scaleX: 1 },
  exit: { opacity: 0, transition: { duration: LEAVE_S, ease: EASE_OUT } },
  transition: { duration: 0.22, ease: EASE },
} as const;

/** A refusal felt in the hand: a short, damped side-to-side shake (reduced motion keeps it still and lets the tint say it). */
export const SHAKE = { x: [0, -5, 5, -3, 3, -1, 0], transition: { duration: 0.32, ease: "easeOut" } } as const;

/** A short line that rises under a field or row and goes: an error under a name being typed, an Undo under a row that went. */
export const HINT = {
  initial: { opacity: 0, y: -3, scale: 0.98 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: -2, transition: { duration: LEAVE_S, ease: EASE_OUT } },
  transition: { duration: FAST_S, ease: EASE },
} as const;

/** How long a row that asks before it runs stays armed after its first press, in ms, before it quietly lets go. */
export const ARM_MS = 4_000;

/** A row armed by its first press: a tint that sweeps in from its start, quick enough to read as the press's answer. */
export const ARM = {
  initial: { opacity: 0, scaleX: 0.2 },
  animate: { opacity: 1, scaleX: 1 },
  exit: { opacity: 0, transition: { duration: LEAVE_S, ease: EASE_OUT } },
  transition: { scaleX: { duration: 0.26, ease: EASE }, opacity: { duration: FAST_S, ease: EASE } },
} as const;

/** One line of words replaced by another in the same place (a label becoming its question): the old drops away as the new rises in. */
export const SWAP = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -6, transition: { duration: LEAVE_S, ease: EASE_OUT } },
  transition: { duration: FAST_S, ease: EASE },
} as const;

/** Delay in seconds between the entries of a list that arrives together, capped so a long list does not drag. */
export function stagger(index: number, step = 0.03, max = 0.3): number {
  return Math.min(index * step, max);
}

/** The command bar's machinery: slow to leave, quick through the middle, a firm stop. The CSS counterpart is `--mech`. */
export const MECH = [0.6, 0, 0.15, 1] as const;

/** How long the bar travels between the blank page and the header, in ms (`--travel`), and how long after it the header's parts and the tab's content have arrived. */
export const TRAVEL_MS = 500;
export const ARRIVE_MS = 1000;

/** The bar's sheet unrolling from under it by its height, for a sheet that is a view of its own above a running page (in the page it unrolls by a clip, in CSS). */
export const UNROLL = {
  initial: { height: 0 },
  animate: { height: "auto" },
  exit: { height: 0, transition: { duration: LEAVE_S, ease: EASE_OUT } },
  transition: { duration: 0.26, ease: MECH },
} as const;

/**
 * The address bar's progress line. Work must have lasted `waitMs` before the line shows, so an answer that comes at once draws nothing. Where the work reports no figure the line starts at `from`
 * and every `stepMs` covers `gain` of what is left to `ceiling`, which it nears and never reaches; a figure that is reported is shown as it is. When the work ends the line fills, and `doneMs`
 * later it is gone. The CSS counterparts are `--progress-step` and `--progress-done`.
 */
export const PROGRESS = { waitMs: 300, stepMs: 200, from: 0.08, gain: 0.09, ceiling: 0.92, doneMs: 360 } as const;
