import { useEffect, useMemo, useSyncExternalStore } from "react";
import { flash } from "../../../shared/diagnostics/flash";
import { useQuery } from "@tanstack/react-query";
import { isMeshOnline, nas } from "../../../shared/api";
import { ApiError } from "../../../shared/api/errors";
import { useConnection } from "../../../shared/hooks/useConnection";
import { useModuleState } from "../../../shared/hooks/useModuleState";
import type { NasWebTree } from "../../../types/nas";
import { liveAgentWorkspaces, workspacesOf } from "../tree";
import { webOutbox } from "./webOutbox";
import { localVersion, subscribeLocal, withLocalTree } from "../local/store";
import { WEB_TREE_KEY } from "./keys";

/** Whether a failure says the box has no browsing tree: a Nas older than this client answers its `/web/tree` with a 404 or 405. */
export function isUnsupported(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.status === 405);
}

/** Nas's browsing tree and what to show for it: loading, offline, module-offline, error, empty (no workspace of his and no live agent workspace) or the tree, stale when a later read failed. */
export function useWebTree() {
  const { state } = useConnection();
  const query = useQuery({ queryKey: WEB_TREE_KEY, queryFn: () => nas.web.tree(), enabled: isMeshOnline(state) });
  const lit = useSyncExternalStore(subscribeLocal, localVersion);
  const queued = useSyncExternalStore(webOutbox.subscribe.bind(webOutbox), webOutbox.snapshot.bind(webOutbox));
  // Local tabs are seen through what this device knows of their pages: lit while a page runs here, a dim pointer otherwise.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const data = useMemo(() => (query.data === undefined ? undefined : withLocalTree(withoutDeleting(query.data))), [query.data, lit, queued]);
  useEffect(() => {
    if (query.data !== undefined) {
      flash("tree_replaced", `rev ${query.data.rev}`);
    }
  }, [query.data]);
  const seen = { ...query, data } as typeof query;
  const moduleState = useModuleState(seen, (tree: NasWebTree) => workspacesOf(tree).length === 0 && liveAgentWorkspaces(tree).length === 0);
  return { query: seen, state: moduleState };
}

/** The tree without the tabs whose deletion is queued (a read of the tree before Nas has applied it must not bring them back) and with the tabs whose creation is queued. */
function withoutDeleting(tree: NasWebTree): NasWebTree {
  const deleting = webOutbox.deleting();
  const held = deleting.size === 0 || !tree.tabs.some((tab) => deleting.has(tab.id)) ? tree : { ...tree, tabs: tree.tabs.filter((tab) => !deleting.has(tab.id)) };
  // A tab the device opened and the box has not been told of yet stays where it was put, whatever the box's tree says meanwhile.
  const unsent = webOutbox.creating().filter((tab) => !held.tabs.some((other) => other.id === tab.id));
  const withTabs = unsent.length === 0 ? held : { ...held, tabs: [...held.tabs, ...unsent] };
  const unsentFolders = webOutbox.creatingFolders().filter((folder) => !withTabs.folders.some((other) => other.id === folder.id));
  const withFolders = unsentFolders.length === 0 ? withTabs : { ...withTabs, folders: [...withTabs.folders, ...unsentFolders] };
  // Likewise a workspace the device made and the box has not answered for: it is last among the user's workspaces.
  const making = webOutbox.creatingWorkspaces();
  return making.length === 0 ? withFolders : { ...withFolders, workspaces: [...withFolders.workspaces, ...making.map((entry, at) => ({ ...entry.workspace, order: workspacesOf(withTabs).length + at }))] };
}
