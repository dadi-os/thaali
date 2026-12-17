import type { Action, ActionList } from "../../../shared/interaction/actions";
import type { NasWebTab } from "../../../types/nas";

/** What the viewer's menus ask of the viewer. */
export type ViewerActionDeps = {
  /** Why the page cannot be navigated now (a helper works in it, it is frozen, a question is waiting), or null. */
  blocked: string | null;
  navigate: (action: "back" | "forward" | "reload" | "stop") => void;
  copyAddress: () => void;
  /** Absent for a tab of an agent's workspace, which cannot be pinned or closed from here. */
  pin?: (pinned: boolean) => void;
  close?: () => void;
  /** Leaves the page region for what was behind it; absent where the tab is not a page region. */
  leave?: () => void;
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
  return [
    step("back", "Back", tab.can_back, "back", "mod+["),
    step("forward", "Forward", tab.can_forward, "forward", "mod+]"),
    step("reload", "Reload", true, "reload", "mod+r"),
    "separator",
    { id: "copy-address", label: "Copy address", icon: "copy", disabledReason: tab.url === "" ? "This tab has no address" : undefined, run: deps.copyAddress },
  ];
}

/** The page menu on the toolbar: the right-click list with what can be done to the tab itself. */
export function menuActions(tab: NasWebTab, deps: ViewerActionDeps): ActionList {
  return [
    ...pageActions(tab, deps),
    ...(deps.pin === undefined || deps.close === undefined
      ? []
      : [
          "separator" as const,
          tab.pinned
            ? { id: "unpin", label: "Unpin tab", detail: "It will close after 36 hours unused", icon: "thumbtack" as const, run: () => deps.pin?.(false) }
            : { id: "pin", label: "Pin tab", detail: "A pinned tab never closes on its own", icon: "thumbtack" as const, run: () => deps.pin?.(true) },
          { id: "close", label: "Close tab", icon: "close" as const, shortcut: "mod+w", destructive: true, run: deps.close },
        ]),
    ...(deps.leave === undefined ? [] : ["separator" as const, { id: "leave", label: "Back to Dadi", detail: "The tab stays open in the sidebar", icon: "home" as const, run: deps.leave }]),
  ];
}
