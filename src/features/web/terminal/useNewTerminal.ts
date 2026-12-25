import { useQueryClient } from "@tanstack/react-query";
import { getOpenTab, setOpenTab } from "../../../contexts/webTab";
import { pushToast } from "../../../contexts/toasts";
import type { NasWebTree } from "../../../types/nas";
import { WEB_TREE_KEY } from "../data/keys";
import { failureWords, useWebActions } from "../data/useWebActions";
import { SELECTED_KEY, selectedWorkspace } from "../sidebar/state";
import { folderIdOf } from "../tree";

/**
 * Makes a terminal in your home and opens it. Without a place it goes where the person is: the workspace on show and the folder of the tab on show, else the workspace's root.
 * The tab appears at once (see `createTerminal`); a failure is a toast, since the menu or key that asked has no field to show it in.
 */
export function useNewTerminal(): (place?: { workspace: string; folder: string | null }) => Promise<void> {
  const queryClient = useQueryClient();
  const web = useWebActions();
  return async (place) => {
    try {
      const tree = queryClient.getQueryData<NasWebTree>(WEB_TREE_KEY);
      const workspace = place?.workspace ?? (tree === undefined ? null : selectedWorkspace(tree, localStorage.getItem(SELECTED_KEY)));
      if (tree === undefined || workspace === null) {
        throw new Error("The workspaces have not loaded yet.");
      }
      const opener = tree.tabs.find((tab) => tab.id === getOpenTab() && tab.workspace_id === workspace);
      const made = await web.createTerminal(workspace, { folder: place === undefined ? (opener === undefined ? null : folderIdOf(opener)) : place.folder });
      setOpenTab(made.id);
    } catch (error) {
      pushToast({ key: "terminal-new", tone: "error", title: "Couldn’t open a terminal", body: failureWords(error) });
    }
  };
}
