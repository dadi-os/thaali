import { pushToast } from "../../../contexts/toasts";
import { openBlankPage, setOpenTab } from "../../../contexts/webTab";
import { useMenuAction } from "../../../shared/desktop/menu";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { mintTabId } from "../data/newTab";
import { failureWords, useWebActions } from "../data/useWebActions";
import { places } from "../file/places";
import { takeClosed } from "../local/store";
import { placeAfterOpener, tabAtStep } from "../paging";
import { isSystemOwned, visualTabs } from "../tree";
import { useTabSelect } from "./useTabSelect";

/** The tab menu items that mean the same over a tab of any kind: Blank Tab goes to the blank page, whose tab is made right after `tab`, Next, Previous and Select walk its workspace's tabs, and Reopen brings back the last page closed. An agent's tab answers none. */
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
  useMenuAction("tab.new", () => openBlankPage(mintTabId(), tab.workspace_id, placeAfterOpener(tab)), !owned);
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
    !owned && tab.where === "local",
  );
  useTabSelect(siblings);
}

/**
 * Next, Previous and Reopen over the blank page, which is no tab: it steps as from the place the tab made there would take (after `after`, first of the temporary tabs when that is `""`, else last).
 * Reopen brings back the last page closed, else the file or terminal the sidebar would, whose own item this one answers over. An agent's workspace answers none.
 */
export function useBlankKeys(blank: { id: string; workspace: string; after?: string }, tree: NasWebTree): void {
  const web = useWebActions();
  const owned = isSystemOwned(tree, blank.workspace);
  const siblings = owned ? [] : visualTabs(tree, blank.workspace);
  const step = (by: 1 | -1) => {
    const order = siblings.map((tab) => tab.id);
    const temporary = siblings.findIndex((tab) => !tab.pinned);
    const after = blank.after === undefined ? -1 : order.indexOf(blank.after);
    const at = after >= 0 ? after + 1 : blank.after === "" && temporary >= 0 ? temporary : order.length;
    order.splice(at, 0, blank.id);
    const target = tabAtStep(order, blank.id, by);
    if (target !== null) {
      setOpenTab(target);
    }
  };
  useMenuAction("tab.next", () => step(1), siblings.length > 0);
  useMenuAction("tab.prev", () => step(-1), siblings.length > 0);
  useMenuAction(
    "tab.reopen",
    () => {
      const url = takeClosed(blank.workspace);
      if (url !== undefined) {
        void web
          .createTab(blank.workspace, url)
          .then((created) => setOpenTab(created.id))
          .catch((error) => pushToast({ key: "web-new-tab", tone: "error", title: "Couldn’t reopen the tab", body: failureWords(error) }));
        return;
      }
      const hidden = places.lastClosed(new Set(siblings.filter((tab) => tab.kind !== "web").map((tab) => tab.id)));
      if (hidden !== undefined) {
        places.show(hidden);
        setOpenTab(hidden);
      }
    },
    !owned,
  );
}
