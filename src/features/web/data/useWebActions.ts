import { useQueryClient } from "@tanstack/react-query";
import { nas } from "../../../shared/api";
import { pushToast } from "../../../contexts/toasts";
import { webErrorType } from "../../../shared/api/nas/web";
import type { NasWebTree } from "../../../types/nas";
import { afterOf, tabsOf, withGroupAt, withTabAt, withWorkspaceAt } from "../tree";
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
    placeGroup: (id: string, index: number) => optimistic("Couldn’t move the group", (tree) => withGroupAt(tree, id, index), () => nas.web.patchGroup(id, { order: index })),
    placeWorkspace: (id: string, group: string | null, index: number) =>
      optimistic("Couldn’t move the workspace", (tree) => withWorkspaceAt(tree, id, group, index), () => nas.web.patchWorkspace(id, { group_id: group, order: index })),
    placeTab: (id: string, pinned: boolean, index: number) => {
      const tree = held();
      const tab = tree?.tabs.find((candidate) => candidate.id === id);
      const section = tree === undefined || tab === undefined ? [] : tabsOf(tree, tab.workspace_id)[pinned ? "pinned" : "temporary"].map((other) => other.id);
      return optimistic(pinned ? "Couldn’t pin the tab" : "Couldn’t place the tab", (current) => withTabAt(current, id, pinned, index), () => nas.web.patchTab(id, { pinned, after: afterOf(section, id, index) ?? "" }));
    },
    createGroup: (name: string) => waited(() => nas.web.createGroup(name)),
    renameGroup: (id: string, name: string) => waited(() => nas.web.patchGroup(id, { name })),
    deleteGroup: (id: string) => waited(() => nas.web.deleteGroup(id)),
    createWorkspace: (body: { name: string; group_id?: string | null; url?: string }) => waited(() => nas.web.createWorkspace(body)),
    renameWorkspace: (id: string, name: string) => waited(() => nas.web.patchWorkspace(id, { name })),
    deleteWorkspace: (id: string) => waited(() => nas.web.deleteWorkspace(id)),
    moveWorkspaceToGroup: (id: string, group: string | null) => waited(() => nas.web.patchWorkspace(id, { group_id: group })),
    createTab: (workspace: string, url: string) => waited(() => nas.web.createTab(workspace, { url })),
    /** Closes a tab as its page allows; resolves true when it closed, false when the page kept it open to ask something (its prompt is waiting in the tab). */
    closeTab: async (id: string): Promise<boolean> => (await waited(() => nas.web.closeTab(id))) === null,
    /** Reopens a tab in another workspace; resolves with the tab's new id. */
    moveTab: (id: string, workspace: string) => waited(() => nas.web.moveTab(id, { workspace_id: workspace })),
  };
}

/** What {@link useWebActions} returns. */
export type WebActions = ReturnType<typeof useWebActions>;
