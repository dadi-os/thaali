import { usable } from "../actions";
import { folderIdOf } from "../tree";
import type { Action, ActionList } from "../../../shared/interaction/actions";
import type { NasWebTab } from "../../../types/nas";

/** What the viewer's menus ask of the viewer. */
export type ViewerActionDeps = {
  /** Why the page cannot be navigated now (a helper works in it, it is frozen, a question is waiting), or null. */
  blocked: string | null;
  navigate: (action: "back" | "forward" | "reload" | "stop") => void;
  copyAddress: () => void;
  /** Zoom the picture a step; absent at the end of its range. */
  zoomIn?: () => void;
  zoomOut?: () => void;
  /** Back to the fitted picture; absent while it is fitted. */
  fit?: () => void;
  /** Absent for a tab of an agent's workspace, which cannot be pinned or closed from here. */
  pin?: (pinned: boolean) => void;
  close?: () => void;
  /** Update pinned tab; absent when the tab is not pinned or is already at its bookmark. */
  updatePinned?: () => void;
  /** Full screen for this tab, and whether it is on; absent for a tab that cannot have it (a page on the box, a new tab with no page yet). */
  fullScreen?: { on: boolean; toggle: () => void };
};

/** The few things a right click over the page offers: history, reload and the address. The page keeps the rest; a richer menu waits for Nas to describe the page's own. */
export function pageActions(tab: NasWebTab, deps: ViewerActionDeps): ActionList {
  const step = (id: Action["id"], label: string, enabled: boolean, action: "back" | "forward" | "reload", shortcut?: string): Action => ({
    id,
    label,
    shortcut,
    icon: action === "reload" ? "retry" : action === "forward" ? "chevron" : "back",
    disabledReason: deps.blocked ?? (enabled ? undefined : action === "back" ? "No earlier page" : "No later page"),
    run: () => deps.navigate(action),
  });
  return usable([
    step("back", "Back", tab.can_back, "back", "mod+["),
    step("forward", "Forward", tab.can_forward, "forward", "mod+]"),
    step("reload", "Reload", true, "reload", "mod+r"),
    "separator",
    { id: "copy-address", label: "Copy address", icon: "copy", disabledReason: tab.url === "" ? "This tab has no address" : undefined, run: deps.copyAddress },
  ]);
}

/** The page menu on the toolbar: the right-click list with what can be done to the tab itself. */
export function menuActions(tab: NasWebTab, deps: ViewerActionDeps): ActionList {
  return usable([
    ...pageActions(tab, deps),
    "separator" as const,
    { id: "zoom-in", label: "Zoom in", shortcut: "mod+=", disabledReason: deps.zoomIn === undefined ? "Already as close as it goes" : undefined, run: () => deps.zoomIn?.() },
    { id: "zoom-out", label: "Zoom out", shortcut: "mod+-", disabledReason: deps.zoomOut === undefined ? "Already fitted to the width" : undefined, run: () => deps.zoomOut?.() },
    { id: "zoom-fit", label: "Fit to width", shortcut: "mod+0", disabledReason: deps.fit === undefined ? "Already fitted" : undefined, run: () => deps.fit?.() },
    ...(deps.fullScreen === undefined ? [] : [{ id: "full-screen", label: deps.fullScreen.on ? "Exit full screen" : "Full screen", icon: deps.fullScreen.on ? ("restore" as const) : ("expand" as const), shortcut: "mod+shift+f", run: deps.fullScreen.toggle }]),
    ...(deps.pin === undefined || deps.close === undefined
      ? []
      : [
          "separator" as const,
          tab.pinned
            ? { id: "unpin", label: "Unpin tab", detail: "It will close after 36 hours unused", icon: "thumbtack" as const, disabledReason: folderIdOf(tab) === null ? undefined : "A tab in a folder stays pinned", run: () => deps.pin?.(false) }
            : { id: "pin", label: "Pin tab", detail: "A pinned tab never closes on its own", icon: "thumbtack" as const, run: () => deps.pin?.(true) },
          ...(deps.updatePinned === undefined ? [] : [{ id: "update-pinned", label: "Update pinned tab", detail: "The page it is on becomes its bookmark", icon: "thumbtack" as const, run: deps.updatePinned }]),
          { id: "close", label: "Close tab", icon: "close" as const, shortcut: "mod+w", destructive: true, run: deps.close },
        ]),
  ]);
}
