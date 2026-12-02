import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { hath } from "../../../shared/api";
import { runKey, runsKey, runThoughtKey, type RunThought } from "../../../shared/hooks/useEvents";
import type { RunCursor, RunInFlight } from "../../../types/hath";
import type { HeldThought } from "../../../shared/lib/thought";

/** How many runs one page of the timeline reads. */
const RUNS_PAGE = 20;

/**
 * An agent's runs, newest first, a page at a time; `fetchNextPage` reads the page before the last one held. Hath's run events
 * refetch it (see `useEvents`), so it needs no polling.
 */
export function useRunList(agentId: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: runsKey(agentId),
    queryFn: ({ pageParam }) => hath.listRuns(agentId, { limit: RUNS_PAGE, ...(pageParam === null ? {} : { before: pageParam }) }),
    initialPageParam: null as RunCursor | null,
    getNextPageParam: (page) => page.next_before,
    enabled,
  });
}

/** One run with its entries; read while `runId` is given, and refetched by Hath's run events. */
export function useRun(agentId: string, runId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: runKey(agentId, runId ?? ""),
    queryFn: () => hath.getRun(agentId, runId!),
    enabled: enabled && runId !== null,
  });
}

/**
 * What the running run's step in flight is thinking: the newest of Hath's `agent_thought` (see `useEvents`) and the run's own
 * `in_flight` (what a client opening mid-thought reads first), for this run only; null when it is not running or nothing came.
 */
export function useRunThought(agentId: string, runId: string, running: boolean, inFlight: RunInFlight | null): HeldThought | null {
  const query = useQuery<RunThought | null>({
    queryKey: runThoughtKey(agentId),
    queryFn: () => null,
    enabled: false,
    staleTime: Infinity,
  });
  if (!running) {
    return null;
  }
  const live = query.data?.runId === runId ? query.data : null;
  const read = inFlight === null ? null : { step: inFlight.step, text: inFlight.thinking, startedAt: inFlight.started_at, at: inFlight.started_at, seq: 0 };
  if (live === null) {
    return read;
  }
  return read !== null && read.step > live.step ? read : live;
}
