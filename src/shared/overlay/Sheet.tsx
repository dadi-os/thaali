import { useEffect, useRef, type ReactNode } from "react";
import { motion } from "motion/react";
import { useDismiss } from "../interaction/dismiss";
import { SHEET } from "../motion";
import { Truncate } from "../ui/Truncate";

/** Props of {@link Sheet}. */
export type SheetProps = {
  /** The heading, and the sheet's accessible name. */
  title: string;
  /** One line under the title. */
  subtitle?: string;
  /** A mark beside the title, such as an icon. */
  mark?: ReactNode;
  children: ReactNode;
  /** The last row, usually the buttons. */
  footer?: ReactNode;
  /** Width in px. */
  width?: number;
  /** A reply is in flight: Escape does not answer it. */
  locked?: boolean;
  /** Asked to go: Escape (and a press outside, with `outside`). */
  onClose: () => void;
  /** A press outside the sheet also closes it, for a sheet that only shows something (shortcuts); a question leaves it out. */
  outside?: boolean;
};

/**
 * The app's one surface for asking or showing something that is not a menu: a sheet hanging from the top edge of the surface
 * it is placed in (its nearest positioned ancestor: a page under its toolbar, the window under its title bar), centred, flush
 * with that edge and rounded below, with what is under it still in view and no scrim. It drops from the edge and goes back
 * up it (SHEET); spread it inside `AnimatePresence` for the exit. It takes the keyboard as it opens (its own autofocus
 * first) and gives it back as it goes; Escape closes it through the dismiss stack, so a menu opened over it closes first.
 */
export function Sheet({ title, subtitle, mark, children, footer, width = 400, locked = false, onClose, outside = false }: SheetProps) {
  const panel = useRef<HTMLDivElement>(null);
  useDismiss({ open: !locked, onDismiss: onClose, surface: panel, outside });
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = requestAnimationFrame(() => {
      if (panel.current !== null && !panel.current.contains(document.activeElement)) {
        panel.current.focus({ preventScroll: true });
      }
    });
    return () => {
      cancelAnimationFrame(frame);
      if (opener?.isConnected === true && (document.activeElement === null || document.activeElement === document.body)) {
        opener.focus({ preventScroll: true });
      }
    };
  }, []);
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-(--z-popover) flex justify-center px-4">
      <motion.div ref={panel} role="dialog" aria-label={title} tabIndex={-1} {...SHEET} className="sheet pointer-events-auto flex max-h-[calc(100%-24px)] flex-col gap-3.5 outline-none" style={{ width, maxWidth: "100%" }}>
        <div className="flex flex-none items-start gap-3">
          {mark === undefined ? null : <span className="mt-0.5 flex flex-none text-ink-muted">{mark}</span>}
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="text-[15px] font-semibold">{title}</span>
            {subtitle ? <Truncate text={subtitle} className="min-w-0 text-[13px] text-ink-muted" /> : null}
          </div>
        </div>
        {children}
        {footer ? <div className="flex flex-none items-center justify-end gap-2">{footer}</div> : null}
      </motion.div>
    </div>
  );
}
