import { useRef } from "react";
import { NOTE_MS, note } from "../../../contexts/note";
import { pushToast } from "../../../contexts/toasts";
import { openBlankPage, setOpenTab } from "../../../contexts/webTab";
import { useMenuAction } from "../../../shared/desktop/menu";
import { shortcutLabel } from "../../../shared/interaction/shortcuts";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { DELETE_TAB_CHORD, UNLOAD_TAB_CHORD, deleteAsks } from "../actions";
import { mintTabId } from "../data/newTab";
import { failureWords, useWebActions } from "../data/useWebActions";
import { places } from "../file/places";
import { takeClosed } from "../local/store";
import { leaveBlank, leaveTab, placeAfterOpener, tabAtStep } from "../paging";
import { isSystemOwned, visualTabs } from "../tree";
import { useTabSelect } from "./useTabSelect";
import { composedBusy, deleteComposed, unloadComposed } from "../composed/menu";
import { isComposed } from "../composed/model";

/** Ctrl+W is the shell's delete-word where Ctrl is the chord key, so off a Mac a terminal gives Hide Tab no key and no menu item: the press stays the shell's wherever it lands. */
const isMac = navigator.platform.startsWith("Mac");

/**
 * The tab menu items that mean the same over a tab of any kind. Blank Tab goes to the blank page, whose tab is made right after `tab`; Next, Previous and Select walk its workspace's tabs; Reopen
 * brings back the last page closed. Hide Tab leaves the tab as it is, loaded and running; where the region goes then, and after an unload or a delete, is {@link leaveTab}'s one rule: the tab on show before, else the blank page. Unload Tab is each
 * surface's own (a page unloads, a file tab is unloaded here, a terminal's shell is ended); here it only hides, for a tab with nothing of its own to unload and for an agent's, whose work is never
 * stopped from a key. Delete Tab deletes the tab as its row's menu does; a terminal that is running something is deleted only by a second press while the note that
 * asks for it stands, and an agent's tab is never deleted.
 */
export function useTabKeys(tab: NasWebTab, tree: NasWebTree): void {
  const web = useWebActions();
  const asked = useRef<{ tab: string; at: number } | null>(null);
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
  const hide = () => leaveTab(tab, tree, true);
  useMenuAction("tab.hide", hide, isMac || tab.kind !== "terminal");
  const composed = isComposed(tab);
  /** A second press, made while the note that asks for it stands, is what ends something that is running. */
  const confirmed = (chord: string, running: string | undefined): boolean => {
    const now = Date.now();
    if (asked.current?.tab === `${chord}${tab.id}` && now - asked.current.at < NOTE_MS) {
      asked.current = null;
      return true;
    }
    asked.current = { tab: `${chord}${tab.id}`, at: now };
    note(`${shortcutLabel(chord)} again to end ${running ?? "what is running"}`);
    return false;
  };
  // A composed tab is unloaded and deleted whole, every pane with it; a shell running in one of them is ended only by a second press.
  useMenuAction("tab.close", composed && !owned ? () => (composedBusy(tree, tab) && !confirmed(UNLOAD_TAB_CHORD, undefined) ? undefined : unloadComposed(tree, tab, web, true)) : hide);
  useMenuAction("tab.pin", () => void web.placeTab(tab.id, tab.pinned ? "temporary" : "pinned", tab.pinned ? 0 : visualTabs(tree, tab.workspace_id).filter((other) => other.pinned && other.folder_id === undefined).length, null), composed && !owned);
  useMenuAction(
    "tab.delete",
    () => {
      if (composed) {
        if (!composedBusy(tree, tab) || confirmed(DELETE_TAB_CHORD, undefined)) {
          deleteComposed(tree, tab, web, true);
        }
        return;
      }
      if (deleteAsks(tab) !== undefined && !confirmed(DELETE_TAB_CHORD, tab.terminal?.command)) {
        return;
      }
      asked.current = null;
      leaveTab(tab, tree);
      void web.deleteTab(tab).catch((error) => pushToast({ key: "web-delete-tab", tone: "error", title: tab.kind === "terminal" ? "Couldn’t end the shell" : "Couldn’t delete the tab", body: failureWords(error) }));
    },
    !owned,
  );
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
 * Hide Tab, Next, Previous and Reopen over the blank page, which is no tab: Hide Tab goes back to the tab that was on show before it and does nothing when there is none; it steps as from the place the tab made there would take (after `after`, first of the temporary tabs when that is `""`, else last).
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
  useMenuAction("tab.hide", () => leaveBlank(tree));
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
