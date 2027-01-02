import { useEffect, useRef } from "react";
import type { NasWebTab, NasWebViewState } from "../../../types/nas";
import { useWebActions } from "../data/useWebActions";

/** How long the view must be quiet before it is sent. */
export const SAVE_AFTER_MS = 1500;

/**
 * Remembers where the tab's own file was left (scroll, cursor, mode) in the box's view state: changes merge with what the tab holds, and one write follows a quiet moment, never one per scroll event.
 * A change sent with `now` (the view turned to, which a pin made a moment later must find on the box) is written at once with whatever was waiting.
 */
export function useViewStateSaver(tab: NasWebTab): (change: Partial<NasWebViewState>, now?: boolean) => void {
  const web = useWebActions();
  const held = useRef(tab.view_state);
  held.current = tab.view_state;
  const pending = useRef<NasWebViewState>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const send = useRef(web.setViewState);
  send.current = web.setViewState;
  const flush = () => {
    timer.current = null;
    const next = { ...held.current, ...pending.current };
    pending.current = {};
    send.current(tab.id, next);
  };
  useEffect(
    () => () => {
      if (timer.current !== null) {
        clearTimeout(timer.current);
        flush();
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tab.id],
  );
  return (change, now = false) => {
    pending.current = { ...pending.current, ...change };
    if (now) {
      if (timer.current !== null) {
        clearTimeout(timer.current);
      }
      flush();
      return;
    }
    timer.current ??= setTimeout(flush, SAVE_AFTER_MS);
  };
}
