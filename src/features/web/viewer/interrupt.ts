import { useEffect, useRef, useState } from "react";
import { pushToast } from "../../../contexts/toasts";
import { nas } from "../../../shared/api";
import { webErrorType } from "../../../shared/api/nas/web";
import type { NasWebTab } from "../../../types/nas";
import { failureWords } from "../data/useWebActions";

/**
 * How an open tab answers the pointer. With no helper working it is `interactive`: his clicks and keys reach the page (a captcha, a form). While a helper works it only
 * `watching`s; hovering it is `armed` (the page grays and shows the interrupt sign, which is the interrupt); once the sign is pressed it is `stopping` until the tab says the run ended.
 */
export type InterruptState = "interactive" | "watching" | "armed" | "stopping";

/** The state of a tab's page for what the helper and the pointer are doing. */
export function interruptState({ working, hovering, stopping }: { working: boolean; hovering: boolean; stopping: boolean }): InterruptState {
  if (!working) {
    return "interactive";
  }
  return stopping ? "stopping" : hovering ? "armed" : "watching";
}

/** How long a pressed interrupt waits for the tab to say the run ended before the sign can be pressed again. */
export const STOPPING_PATIENCE_MS = 10_000;

/** What {@link useInterrupt} gives a viewer. */
export type TabInterrupt = {
  state: InterruptState;
  /** Spread on the element the pointer hovers. */
  hover: { onPointerEnter: () => void; onPointerLeave: () => void };
  /** Presses the sign: asks Nas to stop the run after the action it is in. */
  interrupt: () => void;
};

/** The interrupt of one tab: hover and pressed state over `tab.driving`, which Nas keeps in the tree and in `tab_state`. */
export function useInterrupt(tab: Pick<NasWebTab, "id" | "driving">): TabInterrupt {
  const run = tab.driving?.task ?? null;
  const [hovering, setHovering] = useState(false);
  const [stopping, setStopping] = useState<string | null>(null);
  const pressed = useRef(stopping);
  pressed.current = stopping;
  useEffect(() => {
    if (stopping === null) {
      return undefined;
    }
    const timer = setTimeout(() => setStopping(null), STOPPING_PATIENCE_MS);
    return () => clearTimeout(timer);
  }, [stopping]);
  useEffect(() => setHovering(false), [tab.id]);
  return {
    state: interruptState({ working: run !== null, hovering, stopping: run !== null && stopping === run }),
    hover: { onPointerEnter: () => setHovering(true), onPointerLeave: () => setHovering(false) },
    interrupt: () => {
      if (run === null || pressed.current === run) {
        return;
      }
      setStopping(run);
      nas.web.interrupt(run).catch((error) => {
        setStopping(null);
        if (webErrorType(error) !== "conflict") {
          pushToast({ key: "web-interrupt", tone: "error", title: "Couldn’t interrupt the helper", body: failureWords(error) });
        }
      });
    },
  };
}
