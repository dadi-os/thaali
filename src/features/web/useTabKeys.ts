import { pushToast } from "../../contexts/toasts";
import { setOpenTab } from "../../contexts/webTab";
import { useMenuAction } from "../../shared/desktop/menu";
import type { NasWebTab, NasWebTree } from "../../types/nas";
import { failureWords, useWebActions } from "./data/useWebActions";
import { takeClosed } from "./local/store";
import { placeAfterOpener, tabAtStep } from "./paging";
import { isSystemOwned, visualTabs } from "./tree";
import { useTabSelect } from "./useTabSelect";

/** The tab menu items that mean the same over a tab of any kind: New Tab opens one right after `tab`, Next, Previous and Select walk its workspace's tabs, and Reopen brings back the last page closed. An agent's tab answers none. */
export function useTabKeys(tab: NasWebTab, tree: NasWebTree): void {
  const web = useWebActions();
  const owned = isSystemOwned(tree, tab.workspace_id);
  const siblings = owned ? [] : visualTabs(tree, tab.workspace_id);
  const opened = (title: string, made: Promise<NasWebTab>) => void made.then((created) => setOpenTab(created.id)).catch((error) => pushToast({ key: "web-new-tab", tone: "error", title, body: failureWords(error) }));
  const step = (by: 1 | -1) => {
    const target = tabAtStep(siblings.map((other) => other.id), tab.id, by);
    if (target !== null) {
      setOpenTab(target);
    }
  };
  useMenuAction("tab.new", () => opened("Couldn’t open a tab", web.createNewTab(tab.workspace_id, placeAfterOpener(tab))), !owned);
  useMenuAction("tab.next", () => step(1), siblings.length > 1);
  useMenuAction("tab.prev", () => step(-1), siblings.length > 1);
  useMenuAction(
    "tab.reopen",
    () => {
      const url = takeClosed(tab.workspace_id);
      if (url !== undefined) {
        opened("Couldn’t reopen the tab", web.createTab(tab.workspace_id, url));
      }
    },
    !owned && (tab.kind === "new" || tab.where === "local"),
  );
  useTabSelect(siblings);
}
