import type { AgentPresence, AgentRunning, PresenceState } from "../../types/hath";
import type { Thought } from "../../contexts/presence";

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

/**
 * The one quiet line a surface shows under an agent's name: the step's live thought while it works (when it has one), else Hath's activity sentence (the tool in flight, or what a waiting agent waits on).
 * Null when there is nothing true to say.
 */
export function quietLine(presence: AgentPresence, thought: Thought | undefined): string | null {
  return presence.state === "working" && thought !== undefined ? thought.text : presence.activity;
}

/** `quietLine`, or the state's own word (`Idle`, `Stopped`, `Working`) when there is no line: a surface that always has room for one says something true. */
export function statusLine(presence: AgentPresence, thought: Thought | undefined): string {
  const word = STATE_LABEL[presence.state];
  return quietLine(presence, thought) ?? `${word[0]!.toUpperCase()}${word.slice(1)}`;
}

/** The chips that narrow the agents by what they are doing, and the states each one keeps. */
export const STATE_FILTERS = {
  All: ["working", "waiting", "stopped", "idle"],
  Working: ["working"],
  Waiting: ["waiting"],
  Stopped: ["stopped"],
  Idle: ["idle"],
} as const satisfies Record<string, readonly AgentState[]>;

/** The name of one filter chip. */
export type StateFilter = keyof typeof STATE_FILTERS;

/** Whether a filter keeps an agent that is in `state`. */
export function keepsState(filter: StateFilter, state: AgentState): boolean {
  return (STATE_FILTERS[filter] as readonly AgentState[]).includes(state);
}
