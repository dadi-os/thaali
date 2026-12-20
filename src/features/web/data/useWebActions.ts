import { useQueryClient } from "@tanstack/react-query";
import { nas } from "../../../shared/api";
import { pushToast } from "../../../contexts/toasts";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { afterOf, tabName, tabsOf, withTabIn, withWorkspaceAt, type Tier } from "../tree";
import { updatePinnedTab } from "../pin";
import { findOpenTab } from "../resolveOpen";
import { browserEngine, localEngineAvailable } from "../../../shared/desktop/browser";
import { dropReport, litPage, markDim, rememberClosed } from "../local/store";
import { WEB_TREE_KEY } from "./keys";
import { timed } from "../../../shared/diagnostics/flash";
import { failureWords } from "./failure";
import { webOutbox } from "./webOutbox";
import type { OutboxOp } from "./outbox";

/**
 * Every change the sidebar can make to the browsing tree. Pinning and reordering are optimistic: the tree on screen moves first and goes back,
 * with a toast carrying Nas's reason, when Nas refuses. Creating, renaming, moving a tab to another workspace and deleting are not: they wait for
 * Nas, because a move reopens the page signed out and a delete erases a profile, and they throw so the dialog that asked can show why. Either
 * way the tree is read again afterwards, so what is shown is what Nas holds.
 */
export function useWebActions() {
  const queryClient = useQueryClient();
  const held = () => queryClient.getQueryData<NasWebTree>(WEB_TREE_KEY);
  const settle = () => queryClient.invalidateQueries({ queryKey: WEB_TREE_KEY });

  /**
   * A tab Nas has just made is put into the held tree before anyone is told to open it. Its own event and the read after it arrive later, and until then the page
   * region would find no such tab and report it closed.
   */
  const adopt = async (made: () => Promise<NasWebTab>): Promise<NasWebTab> => {
    const tab = await timed("tab_create", () => waited(made));
    await queryClient.cancelQueries({ queryKey: WEB_TREE_KEY });
    queryClient.setQueryData<NasWebTree>(WEB_TREE_KEY, (tree) => (tree === undefined || tree.tabs.some((held) => held.id === tab.id) ? tree : { ...tree, tabs: [...tree.tabs, tab] }));
    void settle();
    return tab;
  };

  const optimistic = async (title: string, apply: (tree: NasWebTree) => NasWebTree, send: () => Promise<unknown>): Promise<void> => {
    await queryClient.cancelQueries({ queryKey: WEB_TREE_KEY });
    const before = held();
    if (before !== undefined) {
      queryClient.setQueryData(WEB_TREE_KEY, apply(before));
    }
    try {
      await send();
    } catch (error) {
      if (before !== undefined) {
        queryClient.setQueryData(WEB_TREE_KEY, before);
      }
      pushToast({ key: `web:${title}`, tone: "error", title, body: failureWords(error) });
    } finally {
      void settle();
    }
  };

  /** A change that is applied on screen at once and reaches Nas through the retry queue: it is never taken back, only reported when it finally cannot be sent. */
  const queued = async (label: string, apply: (tree: NasWebTree) => NasWebTree, op: OutboxOp): Promise<void> => {
    await queryClient.cancelQueries({ queryKey: WEB_TREE_KEY });
    const before = held();
    if (before !== undefined) {
      queryClient.setQueryData(WEB_TREE_KEY, apply(before));
    }
    webOutbox.enqueue(op, label, () => void settle(), () => void settle());
  };

  const waited = async <T>(send: () => Promise<T>): Promise<T> => {
    try {
      return await send();
    } finally {
      void settle();
    }
  };

  return {
    placeWorkspace: (id: string, index: number) => optimistic("Couldn’t move the workspace", (tree) => withWorkspaceAt(tree, id, index), () => nas.web.patchWorkspace(id, { order: index })),
    placeTab: (id: string, tier: Tier, index: number) => {
      const tree = held();
      const tab = tree?.tabs.find((candidate) => candidate.id === id);
      const section = tree === undefined || tab === undefined ? [] : tabsOf(tree, tab.workspace_id)[tier].map((other) => other.id);
      const after = afterOf(section, id, index) ?? "";
      const title = tier === "pinned" ? "Couldn’t pin the tab" : "Couldn’t place the tab";
      const change = { pinned: tier === "pinned", after };
      return queued(title === "Couldn’t pin the tab" ? "pin the tab" : "move the tab", (current) => withTabIn(current, id, tier, index), { kind: "patch", id, body: change });
    },
    /** Changes a pinned tab's bookmark; the page it is on is left alone. */
    setPinnedUrl: (id: string, url: string) => waited(() => nas.web.patchTab(id, { pinned_url: url })),
    /** Double-clicking a pinned tab: the page running here goes back to the bookmark. A tab not running here is already at it when opened, so nothing is done. */
    goHome: async (tab: NasWebTab): Promise<void> => {
      if (tab.pinned_url !== undefined && tab.pinned_url !== "" && litPage(tab.id) !== undefined) {
        await browserEngine().control(tab.id, { op: "navigate", url: tab.pinned_url });
      }
    },
    /** Update pinned tab, in whichever of its cases the tab is in. */
    updatePinned: (tab: NasWebTab) => updatePinnedTab(tab, { setPinnedUrl: (id, url) => waited(() => nas.web.patchTab(id, { pinned_url: url })), failure: failureWords }),
    createWorkspace: (body: { name: string; url?: string }) => waited(() => nas.web.createWorkspace(body)),
    renameWorkspace: (id: string, name: string) => waited(() => nas.web.patchWorkspace(id, { name })),
    deleteWorkspace: (id: string) => waited(() => nas.web.deleteWorkspace(id)),
    /** A tab of Ankur's runs on this device when it has the local engine, else on the box. */
    createTab: (workspace: string, url: string, after?: string) => adopt(() => nas.web.createTab(workspace, localEngineAvailable() ? { url, where: "local", after } : { url, after })),
    /** Opens a page in a workspace: the tab already showing that page when there is one, else a new tab. Resolves with the tab to show. */
    open: async (workspace: string, url: string): Promise<NasWebTab> => {
      const tree = held();
      return (tree === undefined ? null : findOpenTab(tree, workspace, url)) ?? adopt(() => nas.web.createTab(workspace, localEngineAvailable() ? { url, where: "local" } : { url }));
    },
    /**
     * Closes a tab: its page is unloaded and the tab stays as a pointer (a pinned one back at its bookmark). A tab that is already only a pointer is left alone: deleting is
     * {@link deleteTab}. A box tab is closed on the box. Resolves true when it closed, false when the page kept it open to ask something (its prompt is waiting in the tab).
     */
    closeTab: (id: string): Promise<boolean> => timed("tab_close", async () => {
      const local = held()?.tabs.find((tab) => tab.id === id);
      if (local?.where === "local") {
        const page = litPage(id);
        if (page === undefined) {
          return true;
        }
        rememberClosed(local.workspace_id, page.url);
        dropReport(id);
        await browserEngine().close(id).catch(() => undefined);
        markDim(id);
        // Nas has no close route for a local tab, so the device reports where the pointer now stands: its bookmark for a pinned tab, else the page it was on.
        const home = local.pinned && local.pinned_url !== undefined && local.pinned_url !== "" ? local.pinned_url : page.url;
        if (home !== "" && home !== local.url) {
          await queued("close the tab", (tree) => ({ ...tree, tabs: tree.tabs.map((tab) => (tab.id === id ? { ...tab, url: home } : tab)) }), { kind: "local", id, body: local.pinned ? { url: home, history: [{ url: home }], history_index: 0 } : { url: home, title: page.title } });
        } else {
          void settle();
        }
        return true;
      }
      return (await waited(() => nas.web.closeTab(id))) === null;
    }),
    /** Deletes a tab for good, after unloading its page. A local tab can be had back for a few seconds: the toast's Undo makes it again where it was. */
    deleteTab: (tab: NasWebTab): Promise<void> => timed("tab_delete", async () => {
      const gone = (tree: NasWebTree): NasWebTree => ({ ...tree, tabs: tree.tabs.filter((other) => other.id !== tab.id) });
      if (tab.where !== "local") {
        await queued("delete the tab", gone, { kind: "close", id: tab.id });
        return;
      }
      if (litPage(tab.id) !== undefined) {
        dropReport(tab.id);
        await browserEngine().close(tab.id).catch(() => undefined);
        markDim(tab.id);
      }
      const siblings = held() === undefined ? [] : tabsOf(held()!, tab.workspace_id)[tab.pinned ? "pinned" : "temporary"];
      const before = siblings[siblings.findIndex((other) => other.id === tab.id) - 1];
      await queued("delete the tab", gone, { kind: "delete", id: tab.id });
      pushToast({
        key: `web-deleted-${tab.id}`,
        tone: "info",
        title: `Deleted ${tabName(tab)}`,
        visibleMs: 6_000,
        action: {
          label: "Undo",
          run: () => {
            // Still waiting in the queue: taking it out is the whole undo.
            if (webOutbox.cancelDelete(tab.id)) {
              void settle();
              return;
            }
            void waited(() => nas.web.createTab(tab.workspace_id, { url: tab.url === "" ? "about:blank" : tab.url, where: "local", pinned: tab.pinned, after: before?.id })).catch((error) =>
              pushToast({ key: `web-deleted-${tab.id}`, tone: "error", title: "Couldn’t bring the tab back", body: failureWords(error) }),
            );
          },
        },
      });
    }),
    /** Reopens a tab in another workspace; resolves with the tab's new id. */
    moveTab: (id: string, workspace: string) => waited(() => nas.web.moveTab(id, { workspace_id: workspace })),
  };
}

/** What {@link useWebActions} returns. */
export type WebActions = ReturnType<typeof useWebActions>;

export { failureWords };
