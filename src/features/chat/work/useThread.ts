import { useCallback, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { hath } from "../../../shared/api";
import { thoughtKey, threadKey } from "../../../shared/hooks/useEvents";
import type { HeldThought } from "../../../shared/lib/thought";
import { inFlightOf, mergeNewest, mergeOlder, seedThought, type History } from "./history";

/** How many units a page of `/thread` covers: Hath's default, a message or an entry each. */
const THREAD_PAGE = 100;

/** What {@link useThread} gives: the history held, and how to read the page before it. */
export type ThreadHistory = {
  /** Every page held, merged; undefined until the newest page is read. */
  history: History | undefined;
  /** Why the newest page could not be read; null when it could. */
  error: Error | null;
  /** The page before the oldest held exists. */
  hasOlder: boolean;
  /** The page before is being read. */
  loadingOlder: boolean;
  /** Why the page before could not be read; null when it could. */
  olderError: Error | null;
  /** Read the page before the oldest held and merge it in. */
  loadOlder: () => Promise<void>;
  /** Read the newest page again. */
  refetch: () => void;
};

/**
 * An agent's thread as Hath serves it (`GET /agents/:id/thread`, docs/thread-api.md): the newest page, read again on Hath's
 * `message` and `work_changed` events (see `useEvents`), merged into the pages held by key; older pages on demand. Nothing is
 * read per block: the entries of each block come with it. Each read of the newest page also seeds the held thought of the model
 * call in flight from the running block's `in_flight`.
 */
export function useThread(agentId: string, enabled: boolean): ThreadHistory {
  const queryClient = useQueryClient();
  const [older, setOlder] = useState<{ loading: boolean; error: Error | null }>({ loading: false, error: null });
  const query = useQuery({
    queryKey: threadKey(agentId),
    queryFn: async (): Promise<History> => {
      const page = await hath.getThread(agentId, { limit: THREAD_PAGE });
      queryClient.setQueryData<HeldThought | null>(thoughtKey(agentId), (held) => seedThought(held ?? null, inFlightOf(page)));
      return mergeNewest(queryClient.getQueryData<History>(threadKey(agentId)) ?? null, page);
    },
    enabled,
  });
  const history = query.data;
  const cursor = history?.next_before ?? null;
  const loadOlder = useCallback(async () => {
    if (cursor === null || older.loading) {
      return;
    }
    setOlder({ loading: true, error: null });
    try {
      const page = await hath.getThread(agentId, { limit: THREAD_PAGE, before: cursor });
      // Held state dropped meanwhile (the newest read lost track of it): this page no longer joins it.
      queryClient.setQueryData<History>(threadKey(agentId), (held) => (held !== undefined && held.next_before === cursor ? mergeOlder(held, page) : held));
      setOlder({ loading: false, error: null });
    } catch (error) {
      setOlder({ loading: false, error: error instanceof Error ? error : new Error(String(error)) });
    }
  }, [agentId, cursor, older.loading, queryClient]);
  return { history, error: query.error, hasOlder: cursor !== null, loadingOlder: older.loading, olderError: older.error, loadOlder, refetch: () => void query.refetch() };
}

/** What the agent's model call in flight is thinking, from `agent_thought` and the running block's `in_flight` (see `useEvents`); null when nothing is held. */
export function useThought(agentId: string): HeldThought | null {
  const query = useQuery<HeldThought | null>({
    queryKey: thoughtKey(agentId),
    queryFn: () => null,
    enabled: false,
    staleTime: Infinity,
  });
  return query.data ?? null;
}
