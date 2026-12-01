import type { AgentRunning, PresenceState } from "../../types/hath";

/** What an agent is doing, as Hath's `presence.state` says it. Nothing here derives it. */
export type AgentState = PresenceState;

/** The words each state is shown as. */
export const STATE_LABEL: Record<AgentState, string> = {
  working: "working",
  waiting: "waiting",
  stopped: "stopped",
  idle: "idle",
};

/** True while the agent's loop runs. */
export function isLive(state: AgentState): boolean {
  return state === "working";
}

/** What the job ledger adds to the state: the answer-by time passed and nothing has been sent to the requester. */
export type AgentMark = "overdue";

/** `overdue` for an agent whose job's answer-by time passed with nothing told, unless it was stopped; null otherwise. */
export function agentMark(running: AgentRunning, state: AgentState, now: number): AgentMark | null {
  const job = running.job;
  if (job === null || state === "stopped") {
    return null;
  }
  return job.answer_by !== null && job.told.length === 0 && Date.parse(job.answer_by) < now ? "overdue" : null;
}
