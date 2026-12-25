import type { ButtonHTMLAttributes } from "react";
import { useContextActions } from "../../shared/interaction/contextMenu";
import type { Plan } from "../../types/planner";
import { usePlanActions } from "./planActions";

/** Props of {@link PlanButton}. */
export type PlanButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  /** The plan the button stands for; a right-click on it offers that plan's actions. */
  plan: Plan;
};

/** A plan drawn as a button: it takes every button attribute, and a right-click on it opens the plan's {@link planActions}. */
export function PlanButton({ plan, type = "button", ...rest }: PlanButtonProps) {
  const actionsFor = usePlanActions();
  const context = useContextActions(() => actionsFor(plan));
  return <button type={type} {...context} {...rest} />;
}
