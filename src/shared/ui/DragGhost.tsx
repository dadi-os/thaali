import { createPortal } from "react-dom";
import { motion } from "motion/react";
import { SPRING } from "../motion";
import { Truncate } from "./Truncate";

/** Props of {@link DragGhost}. */
export type DragGhostProps = {
  /** What is being dragged, in a few words. */
  label: string;
  /** The pointer's position in the window. */
  x: number;
  y: number;
  /** The target under the pointer refuses it: the ghost is dimmed. */
  blocked: boolean;
};

/** The card under the pointer while something is dragged with `useDragReorder`: a glass pill above the pointer, dimmed over a target that refuses it. */
export function DragGhost({ label, x, y, blocked }: DragGhostProps) {
  return createPortal(
    <motion.div
      initial={{ scale: 0.9, opacity: 0 }}
      animate={{ scale: 1.04, opacity: blocked ? 0.6 : 1, rotate: -2 }}
      transition={SPRING}
      className="pointer-events-none fixed flex max-w-[240px] items-center gap-2 rounded-[16px] border px-4 py-3"
      style={{ left: x, top: y, translate: "-50% -130%", zIndex: "var(--z-popover)", background: "var(--glass-solid)", borderColor: "var(--glass-border)", boxShadow: "var(--shadow-deep)" }}
    >
      <Truncate text={label} className="text-[14px] font-medium" />
    </motion.div>,
    document.body,
  );
}
