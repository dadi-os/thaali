import type { NasHelperState, NasWebTab } from "../../../types/nas";

/** What each state of a helper's shell is called where it is shown quietly: the card, the tab's strip. */
export const HELPER_WORD: Record<NasHelperState, string> = { working: "Working", paused: "You have it", idle: "Waiting", asking: "Asking its agent" };

/** The state of the helper that owns this tab's shell; null for a page, a file or a shell of Ankur's own. */
export function helperOf(tab: NasWebTab): NasHelperState | null {
  return tab.kind === "terminal" ? (tab.terminal?.helper ?? null) : null;
}

/** Whether a helper is acting in the tab now: a browser run on a page, or a terminal helper in its shell. This is what makes a row pulse. */
export function isWorking(tab: NasWebTab): boolean {
  return tab.driving !== undefined || helperOf(tab) === "working";
}

/** A helper shell's task id from its tab id (`t-<task id>`); null for a shell of Ankur's. */
export function helperTask(tab: NasWebTab): string | null {
  return helperOf(tab) === null ? null : tab.id.slice(2);
}
