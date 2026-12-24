import { useQueryClient } from "@tanstack/react-query";
import { planner } from "../../shared/api";
import { failureTarget, pushToast } from "../../contexts/toasts";
import { recordUndo } from "../../contexts/undo";
import type { Plan } from "../../types/planner";
import { patchPlanOptimistic } from "./attended";
import { hasEnded } from "./layout";

/** What Ankur can say of a plan: he is going or not. */
export type RsvpAnswer = "yes" | "no";

/** What his tap on one of the two answers writes: the same answer again clears it. */
export function rsvpAfter(current: Plan["rsvp"], tapped: RsvpAnswer): Plan["rsvp"] {
  return current === tapped ? null : tapped;
}

/** Whether Going / Not going is asked: until the plan ends (Yaad refuses an answer after, and a plan with no end never ends). */
export function asksRsvp(plan: Plan, now: Date): boolean {
  return !hasEnded(plan, now);
}

/** The choice that matches the plan's RSVP as Yaad holds it; "" while it holds none, so neither is selected. */
export function rsvpChoice(plan: Plan): RsvpAnswer | "" {
  return plan.rsvp ?? "";
}

/**
 * Records whether Ankur is going, or clears the answer: shown at once everywhere, put back with a toast when Yaad refuses
 * (a plan that has ended answers 409 plan_ended), refetched after. It tells no agent; attendance is a separate answer. Cmd+Z takes it back.
 */
export function useSetRsvp(): (plan: Pick<Plan, "id" | "rsvp" | "title">, rsvp: Plan["rsvp"]) => void {
  const client = useQueryClient();
  return (plan, rsvp) => {
    const write = (next: Plan["rsvp"]) => patchPlanOptimistic(client, plan.id, { rsvp: next }, () => planner.setRsvp({ plan_id: plan.id, rsvp: next }));
    const sent = write(rsvp);
    const forget = recordUndo({ label: `answer for ${plan.title}`, undo: () => sent.then(() => write(plan.rsvp)) });
    sent.catch((error: unknown) => {
      forget();
      pushToast({ key: "planner:rsvp", tone: "error", title: "Couldn’t save your answer", body: error instanceof Error ? error.message : String(error), target: failureTarget(error) });
    });
  };
}
