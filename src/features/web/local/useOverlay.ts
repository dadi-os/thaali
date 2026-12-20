import { useEffect, useRef } from "react";
import type { Action, ActionList } from "../../../shared/interaction/actions";
import { tidyActions } from "../../../shared/interaction/actions";
import { closeOverlay, onOverlayEvent, openOverlay, overlaysAvailable, sendOverlayReply, type OverlayAction, type OverlayFrame, type OverlaySurface } from "../../../shared/desktop/overlay";
import { replayPageKey } from "./pageKeys";
import type { NasWebFillItem } from "../../../types/nas";

/** What happens when the surface reports something. */
export type OverlayHandlers = {
  /** A menu row was chosen; the surface then asks to be dismissed unless the row keeps it open. */
  action?: (id: string) => void;
  /** The screen share question was answered. */
  answer?: (share: boolean) => void;
  /** A Chaavi item was chosen; a rejection is shown in the popover. */
  fill?: (item: NasWebFillItem, confirmOrigin?: string) => Promise<void>;
  /** A toast in the stack reported a press, a close or a click. */
  toast?: (toast: number, op: "press" | "close" | "activate" | "submit", index?: number, value?: string) => void;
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

/**
 * One surface above the running page of tab `tab`: a menu, the Chaavi popover or the site permissions, each in a view of its own so
 * the page keeps playing under it. `open` shows (or replaces) the surface, `close` removes it, and the surface's reports reach `handlers`.
 */
export function useOverlay(tab: string) {
  const id = `tab-${tab.replace(/[^a-zA-Z0-9-]/g, "-")}`;
  const handlers = useRef<OverlayHandlers | null>(null);
  useEffect(() => {
    if (!overlaysAvailable()) {
      return undefined;
    }
    const stop = onOverlayEvent((event) => {
      if (event.id !== id || handlers.current === null) {
        return;
      }
      const current = handlers.current;
      if (event.type === "action") {
        current.action?.(event.action);
      } else if (event.type === "answer") {
        current.answer?.(event.share);
      } else if (event.type === "dismiss") {
        current.dismiss();
      } else if (event.type === "key") {
        replayPageKey(event.key);
      } else if (event.type === "toast") {
        current.toast?.(event.toast, event.op, event.index, event.value);
      } else if (current.fill !== undefined) {
        void current.fill(event.item, event.confirmOrigin).then(
          () => sendOverlayReply({ id, request: event.request, error: null }),
          (error) => sendOverlayReply({ id, request: event.request, error: error instanceof Error ? error.message : String(error) }),
        );
      }
    });
    return () => {
      void stop.then((off) => off());
      handlers.current = null;
      void closeOverlay(id).catch(() => undefined);
    };
  }, [id]);
  return {
    open: (surface: OverlaySurface, anchor: DOMRect | null, next: OverlayHandlers, pin?: { right: number; top?: number; bottom?: number }) => {
      handlers.current = next;
      const frame: OverlayFrame = { anchor: anchor === null ? null : { top: anchor.top, bottom: anchor.bottom, left: anchor.left }, pin, win: { width: window.innerWidth, height: window.innerHeight } };
      return openOverlay(id, surface, frame, { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight });
    },
    close: () => {
      handlers.current = null;
      return closeOverlay(id);
    },
  };
}
