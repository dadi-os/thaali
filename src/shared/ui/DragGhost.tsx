import { createPortal } from "react-dom";
import type { ReactNode } from "react";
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
  /** The dragged thing's own mark, before its label. */
  icon?: ReactNode;
  /** Hang below the pointer instead of above it, for rows whose names are read as they are aimed at; kept inside the window. */
  under?: boolean;
};

/** The card under the pointer while something is dragged with `useDragReorder`: a glass pill above the pointer (or `under` it), dimmed over a target that refuses it. */
export function DragGhost({ label, x, y, blocked, icon, under = false }: DragGhostProps) {
  return createPortal(
    <motion.div
      initial={{ scale: 0.9, opacity: 0 }}
      animate={{ scale: 1.04, opacity: blocked ? 0.6 : 1, rotate: -2 }}
      transition={SPRING}
      className={`pointer-events-none fixed flex max-w-[240px] items-center gap-2 border ${under ? "rounded-[12px] px-3 py-2" : "rounded-[16px] px-4 py-3"}`}
      style={{ left: under ? Math.min(x, window.innerWidth - 132) : x, top: y, translate: under ? "-50% 24px" : "-50% -130%", zIndex: "var(--z-popover)", background: "var(--glass-solid)", borderColor: "var(--glass-border)", boxShadow: "var(--shadow-deep)" }}
    >
      {icon}
      <Truncate text={label} className="text-[14px] font-medium" />
    </motion.div>,
    document.body,
  );
}
