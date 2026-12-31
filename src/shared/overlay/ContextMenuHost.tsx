import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { AnimatePresence } from "motion/react";
import { splitStrip, tidyActions, type ActionList } from "../interaction/actions";
import { installContextMenu, type ContextRequest } from "../interaction/contextMenu";
import { useDismiss } from "../interaction/dismiss";
import { MenuSurface, menuHeight } from "./Menu";

/** The panel's width: 200 px, wider (to 320) for a long label such as "Return to canvas.example.edu", so the row that names something is read whole. */
const MIN_WIDTH = 200;
const MAX_WIDTH = 320;
/** About what one character of a row's 13.5 px label takes, and what the leaf's room, a count or check and the padding around it take. */
const CHAR = 7.1;
const CHROME = 64;
/** How wide the panel is for these actions. */
export function contextMenuWidth(listed: ActionList): number {
  const longest = Math.max(0, ...splitStrip(listed).rows.map((entry) => (entry === "separator" ? 0 : entry.label.length)));
  return Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, longest * CHAR + CHROME)));
}

const EDGE = 8;

/**
 * The window's one context menu: mounted once in the shell, it takes over the native menu and shows the menu
 * of whatever is right-clicked, at the pointer, kept inside the window. It closes on Escape, a press outside,
 * a scroll, a resize or the window losing focus.
 */
export function ContextMenuHost() {
  const [request, setRequest] = useState<ContextRequest | null>(null);
  const surface = useRef<HTMLDivElement>(null);

  useEffect(() => installContextMenu(setRequest), []);

  const close = () => setRequest(null);
  const { pathname } = useLocation();
  useEffect(close, [pathname]);
  useDismiss({ open: request !== null, onDismiss: close, surface, outside: true });

  useEffect(() => {
    if (request === null) {
      return undefined;
    }
    window.addEventListener("blur", close);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("blur", close);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [request]);

  const listed = request === null ? [] : tidyActions(request.actions);
  const WIDTH = contextMenuWidth(listed);
  const height = menuHeight(listed);
  const flipX = request !== null && request.x + WIDTH + EDGE > window.innerWidth;
  const flipY = request !== null && request.y + height + EDGE > window.innerHeight;
  const left = request === null ? 0 : Math.max(EDGE, flipX ? request.x - WIDTH : request.x);
  const top = request === null ? 0 : Math.max(EDGE, flipY ? request.y - height : request.y);

  return createPortal(
    <AnimatePresence>
      {request === null ? null : (
        <div key={`${request.x}:${request.y}`} ref={surface} style={{ position: "fixed", left, top, zIndex: "var(--z-menu)" }}>
          <MenuSurface actions={request.actions} onChosen={close} origin={`${flipY ? "bottom" : "top"} ${flipX ? "right" : "left"}`} width={WIDTH} />
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
