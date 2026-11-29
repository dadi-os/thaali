import type { AgentRecord, PresenceTarget } from "../../../types/hath";
import { formatClock, formatDay } from "../../../shared/lib/ux/time";
import { briefOf } from "./brief";

/** One labelled fact of the agent popover's facts block. */
export type Fact = {
  label: string;
  value: string;
  /** The value is this agent's name, drawn as a link that opens it. */
  agentId?: string;
  /** A quiet second fact after the value. */
  hint?: string;
  tone?: "late";
  /** The value is words (a task) and may take two lines. */
  wrap?: boolean;
  /** A message: a stacked value that may take four lines. */
  long?: boolean;
  /** The value is live: it fades in whenever it changes. */
  live?: boolean;
};

/** How long, in the fewest honest words: `under a minute`, `4 min`, `2 h 10 min`, `3 d`. */
export function duration(ms: number): string {
  const minutes = Math.floor(Math.abs(ms) / 60_000);
  if (minutes < 1) {
    return "under a minute";
  }
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const rest = minutes % 60;
    return hours < 3 && rest > 0 ? `${hours} h ${rest} min` : `${hours} h`;
  }
  const days = Math.floor(hours / 24);
  if (days < 14) {
    return `${days} d`;
  }
  return days < 60 ? `${Math.floor(days / 7)} weeks` : `${Math.floor(days / 30)} months`;
}

/** `4 min ago` or `in 4 min` for an instant against `now`; `just now` inside a minute. */
export function relative(iso: string, now: number): string {
  const ms = Date.parse(iso) - now;
  if (Math.abs(ms) < 60_000) {
    return "just now";
  }
  return ms < 0 ? `${duration(ms)} ago` : `in ${duration(ms)}`;
}

/** The clock time of an instant, with the day when it is not today. */
function clockOf(iso: string, now: number): string {
  const same = new Date(iso).toDateString() === new Date(now).toDateString();
  return same ? formatClock(iso) : `${formatDay(iso)}, ${formatClock(iso)}`;
}

/** What a wait names in words: an agent by name, a helper by its kind and the page it is on (`a browser helper (piazza.com)`), never an address; the Helper tasks card says what each is for. */
export function targetWords(target: PresenceTarget, nameOf: (id: string | null) => string): string {
  if (target.kind === "agent") {
    return nameOf(target.agent_id);
  }
  return `a ${target.helper} helper${target.host === null ? "" : ` (${target.host})`}`;
}

/** The one situation line of the popover: what is true of the agent now, in its tone. */
export type AgentSituation = { tone: "live" | "wait" | "late" | "rest"; text: string };

/**
 * The agent's situation in one line, the most pressing first: it needs Ankur's answer, it is blocked, it was stopped, its answer
 * is overdue, it works (with how long), it waits, or it is idle.
 */
export function situationOf(agent: Pick<AgentRecord, "id" | "running" | "presence">, now: number): AgentSituation {
  const { standing, state, since } = agent.presence;
  if (standing !== null) {
    return standing.status === "blocked" ? { tone: "late", text: "Blocked" } : { tone: "wait", text: "Needs your input" };
  }
  if (state === "stopped") {
    return { tone: "late", text: `Stopped ${relative(since!, now)}` };
  }
  const answerBy = briefOf(agent, now).answerBy;
  if (answerBy?.overdue === true) {
    return { tone: "late", text: answerBy.label };
  }
  if (state === "working") {
    return { tone: "live", text: since === null ? "Working" : `Working · ${duration(now - Date.parse(since))}` };
  }
  return state === "waiting" ? { tone: "wait", text: "Waiting" } : { tone: "rest", text: "Idle" };
}

/** What the popover's facts block says of the agent. */
export type FactInput = {
  agent: Pick<AgentRecord, "id" | "running" | "presence" | "updated_at" | "created_at">;
  /** The agent's parent, when it has one the page knows: the "Reports to" fact. */
  parent?: Pick<AgentRecord, "id" | "name"> | null;
  /** The tail of the thinking of the step in flight, when the agent works and has streamed some. */
  thought?: string | null;
  /** The counts of the wake running now, when one does. */
  counts: { tool_calls: number; messages_sent: number } | undefined;
  nameOf: (id: string | null) => string;
  now: number;
};

/**
 * The agent's facts: each a label and a value that states something true, in the order the popovers keep. Nothing is
 * listed because hath returned it: no ids, no empty rows, a count only when the agent did that much.
 */
export function agentFacts({ agent, counts, nameOf, now, parent = null, thought = null }: FactInput): Fact[] {
  const brief = briefOf(agent, now);
  const { job } = agent.running;
  const { standing, activity, waiting_on: waiting, since } = agent.presence;
  const facts: Fact[] = [];
  if (standing !== null) {
    facts.push({ label: standing.status === "blocked" ? "Stuck on" : "Asked you", value: standing.content.replace(/\s+/g, " ").trim(), hint: relative(standing.at, now), wrap: true, long: true });
  }
  if (brief.tone === "working" && activity !== null) {
    facts.push({ label: "Now", value: activity, live: true });
  }
  if (brief.tone === "working" && thought !== null) {
    facts.push({ label: "Thinking", value: thought, wrap: true, live: true });
  }
  if (job !== null && brief.ask !== null) {
    const routine = brief.ask.routine;
    facts.push({ label: routine ? "Started by" : "Asked by", value: routine ? "Its own routine" : brief.ask.who === "You" ? "You" : nameOf(job.requester), hint: relative(job.opened.at, now) });
    facts.push({ label: routine ? "Procedure" : "Task", value: brief.ask.text.replace(/\s+/g, " ").trim(), wrap: true });
  }
  if (brief.answerBy !== null) {
    const overdue = brief.answerBy.overdue;
    facts.push({ label: overdue ? "Answer was due" : "Answer due", value: relative(job!.answer_by!, now), hint: clockOf(job!.answer_by!, now), ...(overdue ? { tone: "late" as const } : {}) });
  }
  if (brief.tone === "working" && counts !== undefined && (counts.tool_calls > 0 || counts.messages_sent > 0)) {
    const parts = [counts.tool_calls > 0 ? `${counts.tool_calls} tool ${counts.tool_calls === 1 ? "call" : "calls"}` : null, counts.messages_sent > 0 ? `${counts.messages_sent} ${counts.messages_sent === 1 ? "message" : "messages"} sent` : null].filter((part) => part !== null);
    facts.push({ label: "So far", value: parts.join(" · ") });
  }
  if (brief.tone === "waiting" && waiting.length > 0) {
    facts.push({ label: "Waiting on", value: waiting.map((target) => targetWords(target, nameOf)).join(", "), hint: since === null ? undefined : `for ${duration(now - Date.parse(since))}`, wrap: true });
  }
  if (brief.tone === "stopped" && job?.stopped != null) {
    facts.push({ label: "Stopped", value: `by ${job.stopped.by === "ankur" ? "you" : nameOf(job.stopped.by)}`, hint: relative(job.stopped.at, now) });
  }
  for (const ask of brief.asked) {
    facts.push({ label: `Asked ${nameOf(ask.to)}`, value: ask.replied ? "Replied" : "No reply yet" });
  }
  if (brief.told.length > 0) {
    facts.push({ label: brief.ask?.routine === true ? "Sent" : "Told you", value: brief.told[brief.told.length - 1]!.replace(/\s+/g, " ").trim(), hint: brief.told.length > 1 ? `${brief.told.length} messages` : undefined, wrap: true });
  }
  if (brief.stored.length > 0) {
    facts.push({ label: "Saved to memory", value: brief.stored.join(", "), wrap: true });
  }
  if (brief.checkBacks.length > 0) {
    facts.push({ label: "Checks back", value: relative(brief.checkBacks[0]!, now), hint: clockOf(brief.checkBacks[0]!, now) });
  }
  if (parent !== null) {
    facts.push({ label: "Reports to", value: parent.name, agentId: parent.id });
  }
  facts.push({ label: "Last active", value: relative(agent.updated_at, now) });
  facts.push({ label: "Created", value: new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" }).format(new Date(agent.created_at)), hint: relative(agent.created_at, now) });
  return facts;
}
