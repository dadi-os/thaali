import type { AgentRecord } from "../../../types/hath";
import { formatRelativeAge } from "../../../shared/lib/ux/time";

/** One labelled fact of the agent popover's facts block. */
export type Fact = {
  label: string;
  value: string;
  /** The value is this agent's name, drawn as a link that opens it. */
  agentId?: string;
};

/** What the popover's facts block says of the agent. */
export type FactInput = {
  agent: Pick<AgentRecord, "updated_at" | "created_at">;
  /** The agent's parent, when it has one the page knows: the "Reports to" fact. */
  parent?: Pick<AgentRecord, "id" | "name"> | null;
  now: number;
};

/**
 * The agent's facts: only what is true of it whatever it is doing, the same short block for every agent. Who it reports to
 * (when it has a parent), when it was last active ("13d ago", as Khisso's RelativeAge words it) and the day it was created.
 * What it is doing now, its job and what it asked or told are its wakes', below.
 */
export function agentFacts({ agent, parent = null, now }: FactInput): Fact[] {
  const facts: Fact[] = [];
  if (parent !== null) {
    facts.push({ label: "Reports to", value: parent.name, agentId: parent.id });
  }
  facts.push({ label: "Last active", value: formatRelativeAge(agent.updated_at, now) });
  facts.push({ label: "Created", value: new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" }).format(new Date(agent.created_at)) });
  return facts;
}
