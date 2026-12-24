import { useEffect, useRef } from "react";
import { AnimatePresence, motion } from "motion/react";
import { SPRING, TOAST } from "../motion";
import { Toast, type ToastProps } from "./Toast";

/** One toast of a stack: its id and what the toast shows. */
export type StackedToast = { id: number } & Omit<ToastProps, "style" | "leaving" | "onLeft">;

export type ToastStackProps = {
  toasts: StackedToast[];
  /** False where the stack cannot be seen moving (an overlay view that is a plain opaque rectangle): toasts then appear and go at once. */
  animated?: boolean;
  /** Called when the stack is empty and the last toast has finished leaving. */
  onEmpty?: () => void;
};

/**
 * The toasts of a stack, moving: one arriving rises from the edge the stack is anchored to as it fades in, one leaving fades out, and the others glide to their
 * new places as one comes or goes. Under reduced motion they only fade. The stack's own box and where it is anchored are the caller's: this must stay mounted
 * while the stack is empty, or the first toast would have no entrance and the last no exit.
 */
export function ToastStack({ toasts, animated = true, onEmpty }: ToastStackProps) {
  const latest = useRef({ count: toasts.length, onEmpty });
  latest.current = { count: toasts.length, onEmpty };
  const empty = toasts.length === 0;
  useEffect(() => {
    if (!animated && empty) {
      latest.current.onEmpty?.();
    }
  }, [animated, empty]);
  if (!animated) {
    return (
      <>
        {toasts.map(({ id, ...toast }) => (
          <Toast key={id} {...toast} style={{ animation: "none" }} />
        ))}
      </>
    );
  }
  return (
    <AnimatePresence mode="popLayout" onExitComplete={() => (latest.current.count === 0 ? latest.current.onEmpty?.() : undefined)}>
      {toasts.map(({ id, ...toast }) => (
        <motion.div key={id} layout data-toast="" style={{ pointerEvents: "auto" }} {...TOAST} transition={{ ...TOAST.transition, layout: SPRING }}>
          <Toast {...toast} style={{ animation: "none" }} />
        </motion.div>
      ))}
    </AnimatePresence>
  );
}
