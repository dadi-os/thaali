import { useEffect, useRef } from "react";
import type { NasWebTab, NasWebViewState } from "../../../types/nas";

const SAVE_AFTER_MS = 600;
const key = (tab: string) => `thaali.fileView.${tab}`;

// BRIDGE: Nas takes `view_state` when a file tab is created but has no way to change it afterwards (`TabPatch` has no such field), so this device keeps
// where each file tab was left. Once `PATCH /web/tabs/{id}` takes `view_state`, send it through the outbox's `patch` op instead and delete this storage.
/** Where a file tab was left: the box's copy, else this device's. */
export function readViewState(tab: Pick<NasWebTab, "id" | "view_state">): NasWebViewState | undefined {
  if (tab.view_state !== undefined) {
    return tab.view_state;
  }
  const saved = localStorage.getItem(key(tab.id));
  return saved === null ? undefined : (JSON.parse(saved) as NasWebViewState);
}

/** Remembers a file tab's scroll, cursor and mode: changes merge, and one write follows a quiet moment, never one per scroll event. */
export function useViewStateSaver(tab: string): (change: Partial<NasWebViewState>) => void {
  const pending = useRef<NasWebViewState>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flush = () => {
    timer.current = null;
    const held = localStorage.getItem(key(tab));
    localStorage.setItem(key(tab), JSON.stringify({ ...(held === null ? {} : (JSON.parse(held) as NasWebViewState)), ...pending.current }));
    pending.current = {};
  };
  useEffect(
    () => () => {
      if (timer.current !== null) {
        clearTimeout(timer.current);
        flush();
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tab],
  );
  return (change) => {
    pending.current = { ...pending.current, ...change };
    timer.current ??= setTimeout(flush, SAVE_AFTER_MS);
  };
}
