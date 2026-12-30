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
import { withOp } from "./withOp";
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
  const data = useMemo(() => (query.data === undefined ? undefined : withLocalTree(withQueued(query.data))), [query.data, lit, queued]);
  useEffect(() => {
    if (query.data !== undefined) {
      flash("tree_replaced", `rev ${query.data.rev}`);
    }
  }, [query.data]);
  const seen = { ...query, data } as typeof query;
  const moduleState = useModuleState(seen, (tree: NasWebTree) => workspacesOf(tree).length === 0 && liveAgentWorkspaces(tree).length === 0);
  return { query: seen, state: moduleState };
}

/**
 * What is on screen: what the box last said, folded with what is still on its way to it. Every change the queue has not delivered is applied again, oldest first (see `withOp`), so a tree read or an
 * event from before the box took one cannot take it back. A change the queue gave up on is not applied (it waits for Retry), and with nothing queued the tree is the one given.
 */
export function withQueued(tree: NasWebTree): NasWebTree {
  return webOutbox.shown().reduce(withOp, tree);
}
