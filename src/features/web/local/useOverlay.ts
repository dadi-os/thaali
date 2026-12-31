import { useEffect, useRef } from "react";
import { logLine } from "../../../shared/lib/log";
import type { Action, ActionList } from "../../../shared/interaction/actions";
import { tidyActions } from "../../../shared/interaction/actions";
import { closeOverlay, onOverlayEvent, openOverlay, overlaysAvailable, type OverlayAction, type OverlayFrame, type OverlaySurface } from "../../../shared/desktop/overlay";
import { replayPageKey } from "./pageKeys";
import type { CommandEvent } from "../command/stage";

/** What happens when the surface reports something. */
export type OverlayHandlers = {
  /** A menu row was chosen; the surface then asks to be dismissed unless the row keeps it open. */
  action?: (id: string) => void;
  /** The screen share question was answered. */
  answer?: (share: boolean) => void;
  /** A Chaavi item was chosen to fill the page with, by id; the list has already asked to go. */
  fill?: (item: string) => void;
  /** A toast in the stack reported a press, a close or a click. */
  toast?: (toast: number, op: "press" | "close" | "activate" | "submit", index?: number, value?: string) => void;
  /** The last toast has left the stack. */
  idle?: () => void;
  /** The command bar's sheet reported something. */
  command?: (event: CommandEvent) => void;
  /** The surface asked to go: Escape, a press outside, or a finished choice. */
  dismiss: () => void;
};

/** A menu's rows without their `run`, and the table that runs them. */
export function describeActions(list: ActionList): { rows: OverlayAction[]; run: (id: string) => void } {
  const table = new Map<string, Action>();
  const rows = tidyActions(list).map((entry): OverlayAction => {
    if (entry === "separator") {
      return entry;
    }
    table.set(entry.id, entry);
    const { run: _run, ...plain } = entry;
    void _run;
    return plain;
  });
  return { rows, run: (id) => void Promise.resolve(table.get(id)?.run()) };
}

/** How long after it is first wanted a surface's view is made ahead of time, in ms: after the page it will sit over has had its turn. */
const WARM_AFTER_MS = 1_500;

/**
 * One surface above the running page: a menu, the Chaavi popover, the site permissions or the toasts, in a view of its own (named by `name`) so the page keeps
 * playing under it. `open` shows (or replaces) the surface, `close` puts it away, and the surface's reports reach `handlers`. The view is made once and kept
 * (`overlay.rs`); with `warm` it is made ahead of the first surface, so that one opens as fast as the rest. Each opening logs `overlay_open <ms> <kind>
 * warm|cold` (`tab_timing`): the time from the request to the surface being on screen.
 */
export function useOverlay(name: string, warm = false) {
  const id = `tab-${name.replace(/[^a-zA-Z0-9-]/g, "-")}`;
  const handlers = useRef<OverlayHandlers | null>(null);
  const timing = useRef<{ at: number; kind: string; made: boolean } | null>(null);
  // The app runs each call when it gets to it, so two sent together may run in either order: a surface replaced and then closed at once could be closed first and then drawn again, left over the page.
  // Each call is sent when the one before it has been answered, so the view ends as the last call left it.
  const sent = useRef<Promise<unknown>>(Promise.resolve());
  const inOrder = useRef(<T,>(call: () => Promise<T>): Promise<T> => {
    const next = sent.current.then(call, call);
    sent.current = next.catch(() => undefined);
    return next;
  }).current;
  useEffect(() => {
    if (!overlaysAvailable()) {
      return undefined;
    }
    const stop = onOverlayEvent((event) => {
      if (event.id !== id) {
        return;
      }
      if (event.type === "placed") {
        const asked = timing.current;
        timing.current = null;
        if (asked !== null) {
          logLine("info", `overlay_open ${Math.round(performance.now() - asked.at)} ms ${asked.kind} ${asked.made ? "cold" : "warm"}`, "tab_timing");
        }
        return;
      }
      if (handlers.current === null) {
        return;
      }
      const current = handlers.current;
      if (event.type === "action") {
        current.action?.(event.action);
      } else if (event.type === "answer") {
        current.answer?.(event.share);
      } else if (event.type === "dismiss") {
        current.dismiss();
      } else if (event.type === "idle") {
        current.idle?.();
      } else if (event.type === "key") {
        replayPageKey(event.key);
      } else if (event.type === "command") {
        current.command?.(event.event);
      } else if (event.type === "toast") {
        current.toast?.(event.toast, event.op, event.index, event.value);
      } else {
        current.fill?.(event.item);
      }
    });
    return () => {
      void stop.then((off) => off());
      handlers.current = null;
      void inOrder(() => closeOverlay(id)).catch(() => undefined);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => {
    if (!warm || !overlaysAvailable()) {
      return undefined;
    }
    const timer = setTimeout(() => {
      if (handlers.current === null) {
        const win = { width: window.innerWidth, height: window.innerHeight };
        void inOrder(() => openOverlay(id, { kind: "idle" }, { anchor: null, win }, { x: 0, y: 0, ...win })).catch(() => undefined);
      }
    }, WARM_AFTER_MS);
    return () => clearTimeout(timer);
  }, [id, warm]);
  return {
    open: (surface: OverlaySurface, anchor: DOMRect | null, next: OverlayHandlers, pin?: { right: number; top?: number; bottom?: number }, at?: { left: number; top: number }, point?: { x: number; y: number }) => {
      handlers.current = next;
      const asked = { at: performance.now(), kind: surface.kind, made: false };
      // A surface replaced while it shows (the toasts, the popover's states) is not an opening.
      timing.current = timing.current ?? asked;
      const frame: OverlayFrame = { anchor: anchor === null ? null : { top: anchor.top, bottom: anchor.bottom, left: anchor.left }, pin, at, point, win: { width: window.innerWidth, height: window.innerHeight } };
      const room = { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
      return inOrder(() => openOverlay(id, surface, frame, room)).then((made) => {
        asked.made = made === true;
      });
    },
    close: () => {
      handlers.current = null;
      timing.current = null;
      return inOrder(() => closeOverlay(id));
    },
  };
}
