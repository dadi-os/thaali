import { useQueryClient } from "@tanstack/react-query";
import { setOpenTab } from "../../../contexts/webTab";
import { pushToast } from "../../../contexts/toasts";
import type { NasWebTree } from "../../../types/nas";
import { WEB_TREE_KEY } from "../data/keys";
import { failureWords, useWebActions } from "../data/useWebActions";
import { useOpenFile } from "../file/useOpenFile";
import { SELECTED_KEY, selectedWorkspace } from "../sidebar/state";
import type { TerminalLink } from "./links";

/** How a link in terminal output opens: a page as a tab of the workspace on show, a path of the box as a file tab, a `tab://` link as that tab. A failure is a toast, since a click has no field to show it in. */
export function useLinkOpener(): (link: TerminalLink) => void {
  const queryClient = useQueryClient();
  const web = useWebActions();
  const openFile = useOpenFile();
  return (link) => {
    if (link.kind === "file") {
      void openFile(link.path, false);
      return;
    }
    const tree = queryClient.getQueryData<NasWebTree>(WEB_TREE_KEY);
    if (link.kind === "tab") {
      if (tree?.tabs.some((tab) => tab.id === link.id)) {
        setOpenTab(link.id);
      } else {
        pushToast({ key: `terminal-link:${link.id}`, tone: "info", title: "That tab was closed" });
      }
      return;
    }
    const workspace = tree === undefined ? null : selectedWorkspace(tree, localStorage.getItem(SELECTED_KEY));
    if (workspace === null) {
      pushToast({ key: "terminal-link", tone: "error", title: "Couldn’t open that", body: "The workspaces have not loaded yet." });
      return;
    }
    web.open(workspace, link.url).then(
      (tab) => setOpenTab(tab.id),
      (error: unknown) => pushToast({ key: `terminal-link:${link.url}`, tone: "error", title: "Couldn’t open that", body: failureWords(error) }),
    );
  };
}
