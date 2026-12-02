import type { AgentRecord, ThreadPage } from "../../../types/hath";
import { formatRelativeAge } from "../../../shared/lib/ux/time";

/** One labelled fact of the agent popover's facts block. */
export type Fact = {
  label: string;
  /** The words shown; null while they are still being read, drawn as a bar the size of the words. */
  value: string | null;
  /** The value is this agent's name, drawn as a link that opens it. */
  agentId?: string;
};

/** The newest page of the agent's thread with one message (`GET /agents/:id/thread?limit=1`), as the popover reads it. */
export type LatestThreadFeed = { kind: "ready"; page: ThreadPage } | { kind: "loading" } | { kind: "error" };

/** What the popover's facts block says of the agent. */
export type FactInput = {
  agent: Pick<AgentRecord, "id" | "created_at">;
  latest: LatestThreadFeed;
  /** The agent's parent, when it has one the page knows: the "Reports to" fact. */
  parent?: Pick<AgentRecord, "id" | "name"> | null;
  now: number;
};

/**
 * When the agent was last active, from its newest thread page (the agent record's `updated_at` moves only when the agent is
 * changed, and presence has no time while idle): `Working now` while it works, else the later of when its latest work ended and
 * its newest message to Ankur ("13d ago", as Khisso's RelativeAge words it), `Never` when there is neither.
 */
export function lastActive(agentId: string, feed: LatestThreadFeed, now: number): string | null {
  if (feed.kind === "loading") {
    return null;
  }
  if (feed.kind === "error") {
    return "Could not read";
  }
  if (feed.page.items.some((item) => item.type === "work" && item.running)) {
    return "Working now";
  }
  const times = feed.page.items.flatMap((item) =>
    item.type === "work" ? (item.to_at === null ? [] : [Date.parse(item.to_at)]) : item.message.from_agent_id === agentId ? [Date.parse(item.message.created_at)] : [],
  );
  return times.length === 0 ? "Never" : formatRelativeAge(new Date(Math.max(...times)).toISOString(), now);
}

/**
 * The agent's facts: only what is true of it whatever it is doing, the same short block for every agent. Who it reports to
 * (when it has a parent), when it was last active and the day it was created. What it is doing now, and what it asked or told,
 * are in its thread.
 */
export function agentFacts({ agent, latest, parent = null, now }: FactInput): Fact[] {
  const facts: Fact[] = [];
  if (parent !== null) {
    facts.push({ label: "Reports to", value: parent.name, agentId: parent.id });
  }
  facts.push({ label: "Last active", value: lastActive(agent.id, latest, now) });
  facts.push({ label: "Created", value: new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" }).format(new Date(agent.created_at)) });
  return facts;
}
