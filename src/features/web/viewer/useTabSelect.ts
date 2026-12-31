import { setOpenTab } from "../../../contexts/webTab";
import { useMenuActions } from "../../../shared/desktop/menu";
import type { NasWebTab } from "../../../types/nas";

/** The Select Tab items, in the menu's order: Cmd/Ctrl+1 to 8 open that tab of the workspace, and 9 the last. */
const SELECT_TAB_IDS = ["tab.select.1", "tab.select.2", "tab.select.3", "tab.select.4", "tab.select.5", "tab.select.6", "tab.select.7", "tab.select.8", "tab.select.last"] as const;

/** Which tab of `tabs` a Select Tab item opens, or undefined when the workspace has no such tab. */
export function tabForSelect(id: string, tabs: readonly NasWebTab[]): NasWebTab | undefined {
  const at = SELECT_TAB_IDS.indexOf(id as (typeof SELECT_TAB_IDS)[number]);
  return at === SELECT_TAB_IDS.length - 1 ? tabs[tabs.length - 1] : tabs[at];
}

/** Opens the tab a Select Tab item names, among the open tab's workspace's `tabs`. */
export function useTabSelect(tabs: readonly NasWebTab[]): void {
  useMenuActions(SELECT_TAB_IDS, (id) => {
    const target = tabForSelect(id, tabs);
    if (target !== undefined) {
      setOpenTab(target.id);
    }
  }, tabs.length > 0);
}
