import { useInfiniteQuery, useQuery, type QueryClient } from "@tanstack/react-query";
import { hath } from "../../../shared/api";
import { thoughtKey, threadKey, workKey } from "../../../shared/hooks/useEvents";
import type { HeldThought } from "../../../shared/lib/thought";
import type { ThreadPage, WorkPage } from "../../../types/hath";

/** How many thread messages a page of `/thread` covers: Hath's most, so one page usually covers the messages the thread draws. */
const THREAD_PAGE = 100;

/** How many entries a page of a work block holds: Hath's default; a longer block opens on its newest and loads earlier on demand. */
const WORK_PAGE = 100;

/**
 * An agent's thread as Hath groups it (`GET /agents/:id/thread`), newest page first, older pages on demand. Hath's
 * `work_changed` and thread `message` events read it again (see `useEvents`), so it needs no polling.
 */
export function useThread(agentId: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: threadKey(agentId),
    queryFn: ({ pageParam }): Promise<ThreadPage> => hath.getThread(agentId, { limit: THREAD_PAGE, before: pageParam ?? undefined }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_before,
    enabled,
  });
}

/** The options of one work block's entries (`GET /agents/:id/work/:work_id`), its newest page first and earlier ones on demand. */
function workOptions(agentId: string, workId: string) {
  return {
    queryKey: workKey(agentId, workId),
    queryFn: ({ pageParam }: { pageParam: number | null }): Promise<WorkPage> => hath.getWork(agentId, workId, { limit: WORK_PAGE, before: pageParam ?? undefined }),
    initialPageParam: null as number | null,
    getNextPageParam: (page: WorkPage) => page.next_before,
  };
}

/** One work block's entries, read while open. */
export function useWork(agentId: string, workId: string, enabled: boolean) {
  return useInfiniteQuery({ ...workOptions(agentId, workId), enabled });
}

/** Read a block's newest entries ahead of opening it (hover, focus, or the open itself), so it opens on its content and never on a skeleton. Resolves when read or failed; a block already held resolves at once. */
export function prefetchWork(queryClient: QueryClient, agentId: string, workId: string): Promise<void> {
  return queryClient.prefetchInfiniteQuery({ ...workOptions(agentId, workId), staleTime: 30_000 });
}

/** What the agent's model call in flight is thinking, from `agent_thought` and `/work`'s `in_flight` (see `useEvents`); null when nothing is held. */
export function useThought(agentId: string): HeldThought | null {
  const query = useQuery<HeldThought | null>({
    queryKey: thoughtKey(agentId),
    queryFn: () => null,
    enabled: false,
    staleTime: Infinity,
  });
  return query.data ?? null;
}
