import type { QueryClient } from "@tanstack/react-query";
import type { NasWebTree } from "../../../types/nas";
import { WEB_TREE_KEY } from "./keys";
import { applyWebEvent, isWebEvent } from "./reducer";
import { reduceTabEvent } from "./tabEvents";

/**
 * Take a Nas event if it is a browsing one: patch the cached tree in place, or read it again when the event says the tree moved on without
 * this client. Returns whether the event was a browsing one, so the caller does not also refetch what it never changed.
 */
export function reduceWebEvent(queryClient: QueryClient, event: unknown): boolean {
  if (reduceTabEvent(queryClient, event)) {
    return true;
  }
  if (!isWebEvent(event)) {
    return false;
  }
  const held = queryClient.getQueryData<NasWebTree>(WEB_TREE_KEY);
  if (held === undefined) {
    return true;
  }
  const { tree, refetch } = applyWebEvent(held, event);
  if (tree !== held) {
    queryClient.setQueryData(WEB_TREE_KEY, tree);
  }
  if (refetch) {
    void queryClient.refetchQueries({ queryKey: WEB_TREE_KEY }, { cancelRefetch: false });
  }
  return true;
}
