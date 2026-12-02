import type { PresenceState } from "../../types/hath";

/** What an agent is doing, as Hath's `presence.state` says it. Nothing here derives it. */
export type AgentState = PresenceState;

/** The words each state is shown as. */
export const STATE_LABEL: Record<AgentState, string> = {
  working: "working",
  waiting: "waiting",
  idle: "idle",
};

/** True while the agent's loop runs. */
export function isLive(state: AgentState): boolean {
  return state === "working";
}
