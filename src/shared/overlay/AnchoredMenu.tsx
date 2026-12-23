import { getPageLayer } from "../desktop/layers";
import { clearOf } from "./avoid";
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence } from "motion/react";
import { tidyActions, type ActionList } from "../interaction/actions";
import { useDismiss } from "../interaction/dismiss";
import { MenuSurface } from "./Menu";

/** Props of {@link AnchoredMenu}. */
export type AnchoredMenuProps = {
  /** What the menu offers. */
  actions: ActionList;
  /** The element the menu opens from, in window coordinates; `null` keeps the menu shut. */
  anchor: DOMRect | null;
  /** Asked to close: Escape, a press outside, a scroll or a resize, or after a row is chosen. */
  onClose: () => void;
  /** Lines of context drawn above the rows, such as what the menu is about. */
  header?: ReactNode;
  /** Panel width in px. */
  width?: number;
};

/** The gap between the anchor and the panel, the room kept from the window's edge, and the height of one row plus the panel's padding, in px. */
const GAP = 6;
const EDGE = 8;
const ROW = 36;
const PAD = 10;
/** The room a header takes above the rows, to place the panel before it has been measured. */
const HEADER = 64;

/** Where a menu panel of `rows` rows opens for `anchor` inside a window of `win`: under the anchor, above it when there is no room, kept inside the window. */
export function menuPlacement(anchor: { top: number; bottom: number; left: number }, height: number, width: number, win: { width: number; height: number }, avoid: { x: number; y: number; width: number; height: number }[] = []): { left: number; top: number; flip: boolean } {
  const flip = anchor.bottom + GAP + height > win.height - EDGE;
  const at = (up: boolean) => ({ flip: up, left: Math.max(EDGE, Math.min(anchor.left, win.width - width - EDGE)), top: up ? Math.max(EDGE, anchor.top - GAP - height) : anchor.bottom + GAP, width, height });
  const { flip: chosen, left, top } = clearOf([at(flip), at(!flip)], avoid);
  return { flip: chosen, left, top };
}

/**
 * The click form of a context menu: the same {@link MenuSurface} the right-click menu uses, opened under the
 * element it belongs to (above it when there is no room under), flush with its left edge, kept inside the window.
 */
export function AnchoredMenu({ actions, anchor, onClose, header, width = 220 }: AnchoredMenuProps) {
  const surface = useRef<HTMLDivElement>(null);
  const open = anchor !== null;
  useDismiss({ open, onDismiss: onClose, surface, outside: true });

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    window.addEventListener("resize", onClose);
    window.addEventListener("scroll", onClose, true);
    return () => {
      window.removeEventListener("resize", onClose);
      window.removeEventListener("scroll", onClose, true);
    };
  }, [open, onClose]);

  const height = tidyActions(actions).length * ROW + PAD + (header === undefined ? 0 : HEADER);
  const { flip, left, top } = anchor === null ? { flip: false, left: 0, top: 0 } : menuPlacement(anchor, height, width, { width: window.innerWidth, height: window.innerHeight }, getPageLayer() === null ? [] : [getPageLayer()!]);

  return createPortal(
    <AnimatePresence>
      {anchor === null ? null : (
        <div key="menu" ref={surface} style={{ position: "fixed", left, top, width, zIndex: "var(--z-menu)", display: "flex", flexDirection: "column", gap: 6 }}>
          {header === undefined ? null : (
            <div data-selectable className="floating" style={{ display: "flex", flexDirection: "column", gap: 2, padding: "8px 12px", fontSize: 12, color: "var(--ink-muted)", minWidth: 0 }}>
              {header}
            </div>
          )}
          <MenuSurface actions={actions} onChosen={onClose} origin={`${flip ? "bottom" : "top"} left`} width={width} />
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
