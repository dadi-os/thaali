import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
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

/** One work block's entries (`GET /agents/:id/work/:work_id`), its newest page first and earlier ones on demand; read while open. */
export function useWork(agentId: string, workId: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: workKey(agentId, workId),
    queryFn: ({ pageParam }): Promise<WorkPage> => hath.getWork(agentId, workId, { limit: WORK_PAGE, before: pageParam ?? undefined }),
    initialPageParam: null as number | null,
    getNextPageParam: (page) => page.next_before,
    enabled,
  });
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
