import { useLayoutEffect, useSyncExternalStore } from "react";
import { useWindowWidth } from "../../shared/hooks/useWindowWidth";
import { getPaneWidth, setPaneWidth, subscribePanes } from "../../contexts/panes";
import { useSplit, type SplitBounds, type SplitState } from "../../shared/ui/Splitter";
import { MAIN_MIN_PX, RAIL_DEFAULT_PX, RAIL_DEFAULT_SHARE, RAIL_KEY_STEP_PX, RAIL_KEY_STEP_SHIFT_PX, RAIL_MAX_PX, RAIL_MIN_PX, RAIL_WIDTH_KEY } from "./constants";

/** The rail's bounds in a window: between 260 and 560 px, never so wide that the main area keeps less than 640 px, and before any choice the default share of the window up to 300 px. */
export function railBounds(windowWidth: number): SplitBounds {
  return { min: RAIL_MIN_PX, max: Math.max(RAIL_MIN_PX, Math.min(RAIL_MAX_PX, windowWidth - MAIN_MIN_PX)), fallback: Math.min(RAIL_DEFAULT_PX, Math.round(windowWidth * RAIL_DEFAULT_SHARE)) };
}

/**
 * The rail's width in a window: the width the user chose, or before any choice the default share of the window up to 300 px,
 * held between 260 and 560 px and never so wide that the main area keeps less than 640 px.
 */
export function railWidthFor(windowWidth: number, chosen: number | null): number {
  const { min, max, fallback } = railBounds(windowWidth);
  return Math.max(min, Math.min(chosen ?? fallback, max));
}

/** The conversation rail's width: the saved choice held to the window less the least the browsing sidebar keeps, so the two panes never answer each other's width. */
export function useRailWidth(): SplitState {
  const windowWidth = useWindowWidth();
  const web = useSyncExternalStore(subscribePanes, () => getPaneWidth("web"));
  const split = useSplit({ storageKey: RAIL_WIDTH_KEY, container: windowWidth - web, bounds: railBounds, step: RAIL_KEY_STEP_PX, stepShift: RAIL_KEY_STEP_SHIFT_PX });
  useLayoutEffect(() => {
    setPaneWidth("rail", split.width);
  }, [split.width]);
  useLayoutEffect(() => () => setPaneWidth("rail", 0), []);
  return split;
}
