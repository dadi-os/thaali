import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { planner } from "../../shared/api";
import { failureTarget, pushToast } from "../../contexts/toasts";
import { recordUndo } from "../../contexts/undo";
import type { Plan } from "../../types/planner";
import { hasEnded } from "./layout";

/** Query key prefix of every cached plan list, so one write reaches the day, week, month and widget lists. */
export const PLANS_KEY = ["yaad", "planner", "plans"] as const;

/** What Ankur's tap on one of the two answers writes: the same answer again clears it. */
export function answerAfter(current: boolean | null, tapped: boolean): boolean | null {
  return current === tapped ? null : tapped;
}

/**
 * Sets a plan's attended answer in every cached plan list at once, then writes it. A failed write puts every list back as
 * it was and rethrows, so the caller can say so. Lists refetch afterwards either way.
 */
export function setAttendedOptimistic(client: QueryClient, write: (planId: string, attended: boolean | null) => Promise<unknown>, planId: string, attended: boolean | null): Promise<void> {
  return patchPlanOptimistic(client, planId, { attended }, () => write(planId, attended));
}

/** Shows `patch` on one plan in every cached plan list at once, then runs `write`; a failed write puts every list back and rethrows, and lists refetch either way. */
export async function patchPlanOptimistic(client: QueryClient, planId: string, patch: Partial<Plan>, write: () => Promise<unknown>): Promise<void> {
  await client.cancelQueries({ queryKey: PLANS_KEY });
  const before = client.getQueriesData<Plan[]>({ queryKey: PLANS_KEY });
  client.setQueriesData<Plan[]>({ queryKey: PLANS_KEY }, (plans) => (Array.isArray(plans) ? plans.map((plan) => (plan.id === planId ? { ...plan, ...patch } : plan)) : plans));
  try {
    await write();
  } catch (error) {
    for (const [key, plans] of before) client.setQueryData(key, plans);
    throw error;
  } finally {
    void client.invalidateQueries({ queryKey: PLANS_KEY });
  }
}

/** Says whether Ankur was at a plan, or clears the answer: shown at once everywhere, put back with a toast when the write fails. Cmd+Z takes it back. */
export function useSetAttended(): (plan: Pick<Plan, "id" | "attended" | "title">, attended: boolean | null) => void {
  const client = useQueryClient();
  return (plan, attended) => {
    const write = (next: boolean | null) => setAttendedOptimistic(client, (id, value) => planner.setAttended({ plan_id: id, attended: value }), plan.id, next);
    const sent = write(attended);
    const forget = recordUndo({ label: `attendance for ${plan.title}`, undo: () => sent.then(() => write(plan.attended)) });
    sent.catch((error: unknown) => {
      forget();
      pushToast({ key: "planner:attended", tone: "error", title: "Couldn’t save attendance", body: error instanceof Error ? error.message : String(error), target: failureTarget(error) });
    });
  };
}

/** The freshest copy of `plan` any cached plan list holds, so a card left open shows an answer written from its own buttons or a menu. */
export function useLivePlan(plan: Plan): Plan {
  const client = useQueryClient();
  const cache = client.getQueryCache();
  return useSyncExternalStore(
    (notify) => cache.subscribe(notify),
    () => {
      for (const [, plans] of client.getQueriesData<Plan[]>({ queryKey: PLANS_KEY })) {
        const found = Array.isArray(plans) ? plans.find((candidate) => candidate.id === plan.id) : undefined;
        if (found !== undefined) return found;
      }
      return plan;
    },
  );
}

/** Whether the plan has begun. */
export function hasStarted(plan: Plan, now: Date): boolean {
  return Date.parse(plan.start_at) <= now.getTime();
}

/** Whether "Were you there?" is asked: the plan has passed (a plan with no end, once it has begun) and is not all-day. */
export function asksAttended(plan: Plan, now: Date): boolean {
  return !plan.all_day && (plan.end_at === null ? hasStarted(plan, now) : hasEnded(plan, now));
}
