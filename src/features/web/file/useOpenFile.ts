import { useQueryClient } from "@tanstack/react-query";
import { getOpenTab, setOpenTab } from "../../../contexts/webTab";
import { pushToast } from "../../../contexts/toasts";
import { WEB_TREE_KEY } from "../data/keys";
import { failureWords, useWebActions } from "../data/useWebActions";
import { SELECTED_KEY, selectedWorkspace } from "../sidebar/state";
import type { NasWebTree } from "../../../types/nas";
import type { LineRange } from "../../../shared/lib/content/fileLink";
import { fileHref } from "../../../shared/lib/content/fileLink";
import { placeFileTab } from "./open";
import { places } from "./places";

/** How a `file://` link is opened: a plain click goes to the tab, a modified click (Cmd or Ctrl) makes the tab and stays where the person is, so several links can be queued from a message. */
export type OpenFileOptions = { background?: boolean; /** The lines to show, carried in the new tab's path (`#L40-L52`); a tab already open at the file is asked to show them. */ line?: LineRange };

/**
 * Opens a path of the box as a tab of the workspace on show: the tab already pointing at it is focused, else one is made beside the tab it was opened from (see {@link placeFileTab}).
 * A failure reaches the person as a toast, since a click has no field to show it in.
 */
export function useOpenFile(): (path: string, folder: boolean, options?: OpenFileOptions) => Promise<void> {
  const queryClient = useQueryClient();
  const web = useWebActions();
  return async (path, folder, options = {}) => {
    try {
      const tree = queryClient.getQueryData<NasWebTree>(WEB_TREE_KEY);
      const workspace = tree === undefined ? null : selectedWorkspace(tree, localStorage.getItem(SELECTED_KEY));
      if (tree === undefined || workspace === null) {
        throw new Error("The workspaces have not loaded yet.");
      }
      const target = { path, folder, ...(options.line === undefined ? {} : { line: options.line }) };
      const placed = placeFileTab(tree, workspace, target, getOpenTab());
      const tab = placed.tab ?? (await web.createFileTab(workspace, target, { folder: placed.folder }));
      if (placed.tab !== null && options.line !== undefined && !folder) {
        places.ask(tab.id, fileHref(path, false, options.line));
      }
      if (options.background !== true) {
        setOpenTab(tab.id);
      }
    } catch (error) {
      pushToast({ key: `open-box:${path}`, tone: "error", title: "Couldn’t open that", body: failureWords(error) });
    }
  };
}
