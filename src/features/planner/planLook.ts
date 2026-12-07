import type { Plan } from "../../types/planner";
import type { TimeState } from "./timeState";

/**
 * How a plan reads at a glance, from what Ankur said (going, attended) and where it stands in time.
 *
 * - attended: he was there (whether or not he said he was going): a light green tint.
 * - missed: he said he was going and was not there: a light red tint.
 * - declined: voided, greyed with diagonal hatching: he said he is not going, or says he was not there having not said he was going.
 * - past: it has passed and nothing was said of attending (going or not said): quiet.
 * - now, upcoming: not over, not declined: bright.
 */
export type PlanLookKind = "attended" | "missed" | "declined" | "past" | "now" | "upcoming";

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
  now: { fill: "var(--slab)", border: "var(--slab-now-border)", dashed: false, hatched: false, raised: true },
  upcoming: { fill: "var(--slab)", border: "var(--slab-border)", dashed: false, hatched: false, raised: true },
};

/** The look of a plan's block: the attended answer wins when there is one (see {@link PlanLookKind}), else the going answer, else the clock. */
export function planLook(plan: Pick<Plan, "rsvp" | "attended">, state: TimeState): PlanLook {
  const kind: PlanLookKind =
    plan.attended === true
      ? "attended"
      : plan.attended === false
        ? plan.rsvp === "yes"
          ? "missed"
          : "declined"
        : plan.rsvp === "no"
          ? "declined"
          : state === "now"
            ? "now"
            : state === "past"
              ? "past"
              : "upcoming";
  const caption = kind === "attended" ? "Attended" : kind === "missed" || (kind === "declined" && plan.attended === false) ? "Didn’t attend" : kind === "declined" ? "Not going" : null;
  return { kind, ...LOOKS[kind], caption };
}
