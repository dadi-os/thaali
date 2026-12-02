import { useQuery } from "@tanstack/react-query";
import { hath } from "../../../shared/api";
import { runKey, runsKey, runThoughtKey, type RunThought } from "../../../shared/hooks/useEvents";
import type { RunInFlight } from "../../../types/hath";
import type { HeldThought } from "../../../shared/lib/thought";

/** How many of an agent's newest runs the thread reads: enough to cover the messages it draws at first. */
const THREAD_RUNS = 40;

/**
 * An agent's newest runs, for the thread's "Worked for" rows. Hath's run events read it again (see `useEvents`), so it needs no
 * polling.
 */
export function useThreadRuns(agentId: string, enabled: boolean) {
  return useQuery({
    queryKey: runsKey(agentId),
    queryFn: () => hath.listRuns(agentId, { limit: THREAD_RUNS }).then((list) => list.runs),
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
