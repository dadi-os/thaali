import type { AgentRecord, RunRecord } from "../../../types/hath";
import { formatRelativeAge } from "../../../shared/lib/ux/time";

/** One labelled fact of the agent popover's facts block. */
export type Fact = {
  label: string;
  /** The words shown; null while they are still being read, drawn as a bar the size of the words. */
  value: string | null;
  /** The value is this agent's name, drawn as a link that opens it. */
  agentId?: string;
};

/** The agent's newest run as the popover reads it (`GET /agents/:id/runs?limit=1`): null when it has never run. */
export type LastRunFeed = { kind: "ready"; run: RunRecord | null } | { kind: "loading" } | { kind: "error" };

/** What the popover's facts block says of the agent. */
export type FactInput = {
  agent: Pick<AgentRecord, "created_at">;
  lastRun: LastRunFeed;
  /** The agent's parent, when it has one the page knows: the "Reports to" fact. */
  parent?: Pick<AgentRecord, "id" | "name"> | null;
  now: number;
};

/**
 * When the agent last worked, from its newest run (the agent record's `updated_at` moves only when the agent is changed):
 * `Working now` while that run is open, when it ended ("13d ago", as Khisso's RelativeAge words it), `Never` with no run.
 */
function lastActive(feed: LastRunFeed, now: number): string | null {
  if (feed.kind === "loading") {
    return null;
  }
  if (feed.kind === "error") {
    return "Could not read";
  }
  if (feed.run === null) {
    return "Never";
  }
  return feed.run.ended_at === null ? "Working now" : formatRelativeAge(feed.run.ended_at, now);
}

/**
 * The agent's facts: only what is true of it whatever it is doing, the same short block for every agent. Who it reports to
 * (when it has a parent), when it was last active and the day it was created. What it is doing now, and what it asked or told,
 * are in its thread.
 */
export function agentFacts({ agent, lastRun, parent = null, now }: FactInput): Fact[] {
  const facts: Fact[] = [];
  if (parent !== null) {
    facts.push({ label: "Reports to", value: parent.name, agentId: parent.id });
  }
  facts.push({ label: "Last active", value: lastActive(lastRun, now) });
  facts.push({ label: "Created", value: new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" }).format(new Date(agent.created_at)) });
  return facts;
}
