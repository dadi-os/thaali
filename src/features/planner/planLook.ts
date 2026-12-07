import type { Plan } from "../../types/planner";
import type { TimeState } from "./timeState";

/**
 * How a plan reads at a glance, from what Ankur said (going, attended) and where it stands in time.
 *
 * - attended: he was there (whether or not he said he was going): a light green tint.
 * - missed: he was not there and did not say he is not going: a light red tint.
 * - declined: voided, greyed with diagonal hatching: he said he is not going.
 * - past: it has passed, he said he was going and said nothing of attending: quiet grey.
 * - unanswered: it has passed and nothing at all was said: bright, with a dashed edge asking for attendance.
 * - now, upcoming: not over, not declined: bright; the one on now has an accent rim.
 */
export type PlanLookKind = "attended" | "missed" | "declined" | "past" | "unanswered" | "now" | "upcoming";

/** Diagonal hairlines for a voided plan, as a background layer to draw above its fill. */
export const HATCH = "repeating-linear-gradient(135deg, var(--slab-hatch) 0 1px, transparent 1px 7px)";

/** The look {@link planLook} picks: CSS color values for a block's fill and border, and the words that go with them. */
export type PlanLook = {
  kind: PlanLookKind;
  /** The fill, a CSS color. */
  fill: string;
  /** The border, a CSS color. */
  border: string;
  /** Whether the border is dashed. */
  dashed: boolean;
  /** Whether the block carries {@link HATCH} over its fill. */
  hatched: boolean;
  /** Whether the block is raised on a shadow. */
  raised: boolean;
  /** The caption a block with room carries, or null. */
  caption: "Attended" | "Didn’t attend" | "Not going" | null;
};

const LOOKS: Record<PlanLookKind, Omit<PlanLook, "kind" | "caption">> = {
  attended: { fill: "var(--slab-attended)", border: "var(--slab-attended-border)", dashed: false, hatched: false, raised: false },
  missed: { fill: "var(--slab-missed)", border: "var(--slab-missed-border)", dashed: false, hatched: false, raised: false },
  declined: { fill: "var(--slab-declined)", border: "var(--slab-declined-border)", dashed: true, hatched: true, raised: false },
  past: { fill: "var(--slab-past)", border: "var(--slab-border)", dashed: false, hatched: false, raised: false },
  unanswered: { fill: "var(--slab)", border: "var(--ink-faint)", dashed: true, hatched: false, raised: false },
  now: { fill: "var(--slab)", border: "var(--slab-now-border)", dashed: false, hatched: false, raised: true },
  upcoming: { fill: "var(--slab)", border: "var(--slab-border)", dashed: false, hatched: false, raised: true },
};

/** The look of a plan's block: the attended answer wins when there is one (see {@link PlanLookKind}), else the going answer, else the clock. */
export function planLook(plan: Pick<Plan, "rsvp" | "attended">, state: TimeState): PlanLook {
  const kind: PlanLookKind =
    plan.attended === true
      ? "attended"
      : plan.attended === false
        ? plan.rsvp === "no"
          ? "declined"
          : "missed"
        : plan.rsvp === "no"
          ? "declined"
          : state === "now"
            ? "now"
            : state === "past"
              ? plan.rsvp === "yes"
                ? "past"
                : "unanswered"
              : "upcoming";
  const caption = kind === "attended" ? "Attended" : plan.attended === false ? "Didn’t attend" : kind === "declined" ? "Not going" : null;
  return { kind, ...LOOKS[kind], caption };
}
