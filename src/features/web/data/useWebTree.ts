import { useQuery } from "@tanstack/react-query";
import { isMeshOnline, nas } from "../../../shared/api";
import { ApiError } from "../../../shared/api/errors";
import { useConnection } from "../../../shared/hooks/useConnection";
import { useModuleState } from "../../../shared/hooks/useModuleState";
import type { NasWebTree } from "../../../types/nas";
import { liveAgentWorkspaces, workspacesOf } from "../tree";
import { WEB_TREE_KEY } from "./keys";

/** Whether a failure says the box has no browsing tree: a Nas older than this client answers its `/web/tree` with a 404 or 405. */
export function isUnsupported(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.status === 405);
}

/** Nas's browsing tree and what to show for it: loading, offline, module-offline, error, empty (no workspace of his and no live agent workspace) or the tree, stale when a later read failed. */
export function useWebTree() {
  const { state } = useConnection();
  const query = useQuery({ queryKey: WEB_TREE_KEY, queryFn: () => nas.web.tree(), enabled: isMeshOnline(state) });
  const moduleState = useModuleState(query, (tree: NasWebTree) => workspacesOf(tree).length === 0 && liveAgentWorkspaces(tree).length === 0);
  return { query, state: moduleState };
}
