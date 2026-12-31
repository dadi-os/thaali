/**
 * Desktop input system.
 *
 * Owns: how the window treats selection, scrolling edges, the native context menu, shortcuts, dismissal and dragging,
 * installed once at boot so no component decides any of it alone.
 *
 * Does not own: what a menu or overlay looks like (shared/overlay) or what an action does (each noun's actions).
 */

import { installDrag } from "./drag";
import { installInputModality } from "./modality";
import { installScrollEdges } from "./scrollEdges";
import { installSelectionScope } from "./selection";
import { installTooltips } from "./tooltip";

/** Install every document-level input behavior. Returns the function that removes them all. */
export function installInteraction(): () => void {
  const stops = [installScrollEdges(), installSelectionScope(), installInputModality(), installTooltips(), installDrag()];
  return () => {
    for (const stop of stops) {
      stop();
    }
  };
}
