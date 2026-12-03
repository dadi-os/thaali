import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { useDismiss } from "../interaction/dismiss";
import { DIALOG, SCRIM } from "../motion";

/** The default panel: near the window's size, for work that needs room. */
export const MODAL_LARGE = "h-[min(780px,calc(100%-96px))] w-[min(1120px,calc(100%-96px))]";

/** The helper's live view: most of the window (up to 1400 by 1000 px), keeping at least 32 px at the sides and 48 px above and below, clear of the title bar. */
export const MODAL_HELPER = "h-[min(1000px,88vh,calc(100%-96px))] w-[min(1400px,92vw,calc(100%-64px))]";

/** The file explorer: nearly the whole window (up to 1800 by 1200 px), 32 px from the sides and 48 px above and below, clear of the title bar, so a folder tree, a listing and a preview each have room. */
export const MODAL_FILES = "h-[min(1200px,calc(100%-96px))] w-[min(1800px,calc(100%-64px))]";

/** Props of {@link Modal}. */
export type ModalProps = {
  /** Whether the modal is showing. Closing plays the exit animation. */
  open: boolean;
  /** Asked to close: Escape, or a press outside the panel. */
  onClose: () => void;
  /** The modal's accessible name. */
  label: string;
  /** Escape and presses outside do not close it, for a surface that is being driven or work in flight. */
  locked?: boolean;
  /** Classes that size the panel; defaults to {@link MODAL_LARGE}. */
  panelClassName?: string;
  /** Inline styles for the panel, such as a dialog's width. */
  panelStyle?: CSSProperties;
  /** Draw over the nearest positioned ancestor instead of the whole window: a dialog over a modal's panel, or the design gallery framing a modal in a window of a set size. */
  scoped?: boolean;
  /** The panel's content, laid out as a column that fills it. */
  children: ReactNode;
};

/**
 * The one modal every dialog and panel in the app is drawn with, always centred: a scrim that frosts what is
 * behind it (a tinted dim and a strong blur) and a panel that grows in. Unless `scoped`, it is portaled to the
 * body above the app. Escape and presses outside the panel close it through the shared dismiss stack, so only the
 * topmost overlay answers; menus, popovers and dialogs opened from inside it stack above it (see the layers in
 * `theme/tokens.css`), so a right-click menu or a popover over a modal draws over it and closes first.
 */
export function Modal({ open, onClose, label, locked = false, panelClassName = MODAL_LARGE, panelStyle, scoped = false, children }: ModalProps) {
  const panel = useRef<HTMLDivElement>(null);
  useDismiss({ open: open && !locked, onDismiss: onClose, surface: panel, outside: true });
  // The focus moves into the panel as it opens (unless something in it took it), and back to what opened it as it closes, while that is still there.
  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = requestAnimationFrame(() => {
      if (panel.current !== null && !panel.current.contains(document.activeElement)) {
        panel.current.focus({ preventScroll: true });
      }
    });
    return () => {
      cancelAnimationFrame(frame);
      if (opener?.isConnected === true && (document.activeElement === null || document.activeElement === document.body || panel.current?.contains(document.activeElement) === true)) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [open]);
  const scrimStyle = scoped ? ({ position: "absolute" } as const) : undefined;
  const layer = (
    <AnimatePresence>
      {open ? (
        <motion.div key="modal" className="modal-scrim" style={scrimStyle} {...SCRIM}>
          <motion.div ref={panel} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} className={`modal-panel outline-none ${panelClassName}`} style={{ animation: "none", ...panelStyle }} {...DIALOG}>
            {children}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
  return scoped ? layer : createPortal(layer, document.body);
}
