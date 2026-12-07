import type { Plan } from "../../types/planner";
import { meetingLink, placeIsOnlyLink } from "./meeting";

/** One extra line a plan card can carry under its title and time. */
export type PlanFact = { kind: "place" | "agent"; text: string };

/** Where a plan happens as one line, "Engineering Building · room 1345"; null with no place, or when the place is only the video link (the call glyph says that). */
export function placeLine(plan: Pick<Plan, "place" | "title" | "join_url" | "body" | "notes">): string | null {
  if (plan.place === null) {
    return null;
  }
  const call = meetingLink(plan as Plan);
  if (call !== null && placeIsOnlyLink(plan, call)) {
    return null;
  }
  return `${plan.place.title}${plan.place.room === null ? "" : ` · room ${plan.place.room}`}`;
}

/**
 * What a card can show beyond its title and time, most useful first: where, then the agent that keeps it. `agentName` is the
 * keeping agent's name, or null for a plan no agent keeps. A card takes as many as its height allows (`slice(0, n)`), so the
 * order is the order they appear as blocks grow.
 */
export function planFacts(plan: Plan, agentName: string | null): PlanFact[] {
  const place = placeLine(plan);
  return [...(place === null ? [] : [{ kind: "place" as const, text: place }]), ...(agentName === null ? [] : [{ kind: "agent" as const, text: agentName }])];
}

/** The hover title of a card: every fact it has, whatever is drawn, so a clipped line is never the only place a fact lives. */
export function factsTitle(facts: PlanFact[]): string {
  return facts.map((fact) => fact.text).join(" · ");
}
