import type { ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { AgentPresence } from "../../../types/hath";
import { SLOT_SLIDE } from "../../../shared/motion";
import { ProcessingMark } from "./ProcessingMark";

/** The leading slot's width in px: the mark, then a gap before the name. */
export const STATUS_SLOT_PX = 31;

/** Props of {@link NameStatus}. */
export type NameStatusProps = {
  /** What Hath says the agent is doing; the slot is there only while it works or waits. */
  presence: AgentPresence | undefined;
  /** The agent's name (an {@link AgentName}), which fills the rest of the line. */
  children: ReactNode;
  className?: string;
};

/**
 * An agent's name with its status in a slot before it. Idle, there is no slot and the name is flush left. When the agent starts
 * working the slot opens and the name slides right to make room for the flowing dots; waiting always follows working, so the same
 * dots come to rest there. Reduced motion opens the slot at once and holds the dots still: working as a pass in flight, waiting
 * parked in a row.
 */
export function NameStatus({ presence, children, className = "" }: NameStatusProps) {
  const reduced = useReducedMotion() ?? false;
  const state = presence?.state === "working" || presence?.state === "waiting" ? presence.state : null;
  return (
    <span className={`flex min-w-0 items-start ${className}`}>
      <AnimatePresence initial={false}>
        {state === null ? null : (
          <motion.span
            key="slot"
            data-status-slot={state}
            aria-hidden="true"
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: STATUS_SLOT_PX, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={reduced ? { duration: 0 } : SLOT_SLIDE}
            className="flex h-[19px] flex-none items-center overflow-hidden"
          >
            <ProcessingMark parked={state === "waiting"} />
          </motion.span>
        )}
      </AnimatePresence>
      {children}
      {state === null ? null : <span className="sr-only">, {state}</span>}
    </span>
  );
}
