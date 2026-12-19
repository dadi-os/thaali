import { useQueryClient } from "@tanstack/react-query";
import { nas } from "../../../shared/api";
import { pushToast } from "../../../contexts/toasts";
import { webErrorType } from "../../../shared/api/nas/web";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { afterOf, tabName, tabsOf, withTabIn, withWorkspaceAt, type Tier } from "../tree";
import { updatePinnedTab } from "../pin";
import { findOpenTab } from "../resolveOpen";
import { browserEngine, localEngineAvailable } from "../../../shared/desktop/browser";
import { dropReport, litPage, markDim, rememberClosed } from "../local/store";
import { WEB_TREE_KEY } from "./keys";

/** The words of a failure that a person can read: Nas's own message when it sent one, with its code. */
export function failureWords(error: unknown): string {
  const code = webErrorType(error);
  const message = error instanceof Error ? error.message.replace(/^HTTP \d+: /, "") : String(error);
  const text = /"message"\s*:\s*"([^"]*)"/.exec(message)?.[1] ?? message;
  return code === null ? text : `${text} (${code})`;
}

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
      return optimistic(title, (current) => withTabIn(current, id, tier, index), () => nas.web.patchTab(id, change));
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
    createTab: (workspace: string, url: string, after?: string) => waited(() => nas.web.createTab(workspace, localEngineAvailable() ? { url, where: "local", after } : { url, after })),
    /** Opens a page in a workspace: the tab already showing that page when there is one, else a new tab. Resolves with the tab to show. */
    open: async (workspace: string, url: string): Promise<NasWebTab> => {
      const tree = held();
      return (tree === undefined ? null : findOpenTab(tree, workspace, url)) ?? waited(() => nas.web.createTab(workspace, localEngineAvailable() ? { url, where: "local" } : { url }));
    },
    /**
     * Closes a tab: its page is unloaded and the tab stays as a pointer (a pinned one back at its bookmark). A tab that is already only a pointer is left alone: deleting is
     * {@link deleteTab}. A box tab is closed on the box. Resolves true when it closed, false when the page kept it open to ask something (its prompt is waiting in the tab).
     */
    closeTab: async (id: string): Promise<boolean> => {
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
          await waited(() => nas.web.patchLocal(id, local.pinned ? { url: home, history: [{ url: home }], history_index: 0 } : { url: home, title: page.title }));
        } else {
          void settle();
        }
        return true;
      }
      return (await waited(() => nas.web.closeTab(id))) === null;
    },
    /** Deletes a tab for good, after unloading its page. A local tab can be had back for a few seconds: the toast's Undo makes it again where it was. */
    deleteTab: async (tab: NasWebTab): Promise<void> => {
      if (tab.where !== "local") {
        await waited(() => nas.web.closeTab(tab.id));
        return;
      }
      if (litPage(tab.id) !== undefined) {
        dropReport(tab.id);
        await browserEngine().close(tab.id).catch(() => undefined);
        markDim(tab.id);
      }
      const siblings = held() === undefined ? [] : tabsOf(held()!, tab.workspace_id)[tab.pinned ? "pinned" : "temporary"];
      const before = siblings[siblings.findIndex((other) => other.id === tab.id) - 1];
      await waited(() => nas.web.deleteTab(tab.id));
      pushToast({
        key: `web-deleted-${tab.id}`,
        tone: "info",
        title: `Deleted ${tabName(tab)}`,
        visibleMs: 6_000,
        action: {
          label: "Undo",
          run: () =>
            void waited(() => nas.web.createTab(tab.workspace_id, { url: tab.url === "" ? "about:blank" : tab.url, where: "local", pinned: tab.pinned, after: before?.id })).catch((error) =>
              pushToast({ key: `web-deleted-${tab.id}`, tone: "error", title: "Couldn’t bring the tab back", body: failureWords(error) }),
            ),
        },
      });
    },
    /** Reopens a tab in another workspace; resolves with the tab's new id. */
    moveTab: (id: string, workspace: string) => waited(() => nas.web.moveTab(id, { workspace_id: workspace })),
  };
}

/** What {@link useWebActions} returns. */
export type WebActions = ReturnType<typeof useWebActions>;
