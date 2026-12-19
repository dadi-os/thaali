import { useQueryClient } from "@tanstack/react-query";
import { nas } from "../../../shared/api";
import { pushToast } from "../../../contexts/toasts";
import { webErrorType } from "../../../shared/api/nas/web";
import type { NasWebDeleteResult, NasWebTab, NasWebTree } from "../../../types/nas";
import { afterOf, favoritesOf, tabsOf, withTabIn, withWorkspaceAt, type Tier } from "../tree";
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

/** Says how many favorites a delete took with it, when it took any: the confirm named them, and this is Nas's count of what went. */
function toldOfFavorites(result: NasWebDeleteResult): NasWebDeleteResult {
  if (result.favorites_removed > 0) {
    pushToast({ key: "web-favorites-removed", tone: "info", title: `${result.favorites_removed} ${result.favorites_removed === 1 ? "favorite" : "favorites"} removed` });
  }
  return result;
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
      const section = tree === undefined || tab === undefined ? [] : (tier === "favorites" ? favoritesOf(tree) : tabsOf(tree, tab.workspace_id)[tier]).map((other) => other.id);
      const after = afterOf(section, id, index) ?? "";
      const title = tier === "favorites" ? "Couldn’t favorite the tab" : tier === "pinned" ? "Couldn’t pin the tab" : "Couldn’t place the tab";
      const change = tier === "favorites" ? { favorite: true, favorite_after: after === "" ? null : after } : tab?.favorite === true && tier === "pinned" ? { favorite: false } : { pinned: tier === "pinned", favorite: false, after };
      return optimistic(title, (current) => withTabIn(current, id, tier, index), () => nas.web.patchTab(id, change));
    },
    createWorkspace: (body: { name: string; url?: string }) => waited(() => nas.web.createWorkspace(body)),
    renameWorkspace: (id: string, name: string) => waited(() => nas.web.patchWorkspace(id, { name })),
    deleteWorkspace: (id: string) => waited(() => nas.web.deleteWorkspace(id)).then(toldOfFavorites),
    /** A tab of Ankur's runs on this device when it has the local engine, else on the box. */
    createTab: (workspace: string, url: string) => waited(() => nas.web.createTab(workspace, localEngineAvailable() ? { url, where: "local" } : { url })),
    /** Opens a page in a workspace: the tab already showing that page when there is one, else a new tab. Resolves with the tab to show. */
    open: async (workspace: string, url: string): Promise<NasWebTab> => {
      const tree = held();
      return (tree === undefined ? null : findOpenTab(tree, workspace, url)) ?? waited(() => nas.web.createTab(workspace, localEngineAvailable() ? { url, where: "local" } : { url }));
    },
    /** Closes a tab as its page allows; resolves true when it closed, false when the page kept it open to ask something (its prompt is waiting in the tab). */
    closeTab: async (id: string): Promise<boolean> => {
      const local = held()?.tabs.find((tab) => tab.id === id);
      if (local?.where === "local") {
        // A local page has nothing to ask the box: the page on this device goes, then the pointer.
        rememberClosed(local.workspace_id, litPage(id)?.url ?? local.url);
        dropReport(id);
        await browserEngine().close(id).catch(() => undefined);
        markDim(id);
        await waited(() => nas.web.deleteTab(id));
        return true;
      }
      return (await waited(() => nas.web.closeTab(id))) === null;
    },
    /** Reopens a tab in another workspace; resolves with the tab's new id. */
    moveTab: (id: string, workspace: string) => waited(() => nas.web.moveTab(id, { workspace_id: workspace })),
  };
}

/** What {@link useWebActions} returns. */
export type WebActions = ReturnType<typeof useWebActions>;
