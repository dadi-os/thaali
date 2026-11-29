import type { AgentRecord, JobLedger, PresenceState } from "../../../types/hath";
import { formatSpan } from "../../../shared/lib/ux/time";

/** Where the answer stands against its due time. */
export type AnswerBy = { overdue: boolean; label: string };

/** Who gave the agent the job, as the sheet words it. */
export type BriefAsk = {
  /** `You`, an agent id, or `Routine` when the agent started the run itself. */
  who: string;
  at: string;
  text: string;
  routine: boolean;
};

/** The job ledger as the sheet's top card reads it: the ask, the clock, and what the agent has done for it. */
export type Brief = {
  /** What the agent is doing: Hath's presence state. */
  tone: PresenceState;
  ask: BriefAsk | null;
  /** Null once the requester has been told, and for jobs that carry no answer time. */
  answerBy: AnswerBy | null;
  /** The agents it asked, and whether each has answered. */
  asked: { to: string; replied: boolean }[];
  /** The helper tasks it steered in the job. */
  helpers: string[];
  /** What it told the requester, oldest first. */
  told: string[];
  /** What it saved to memory. */
  stored: string[];
  /** When it will check back, soonest first (ISO). */
  checkBacks: string[];
};

/** The answer-by clock: `Answer due in 3m`, or `Answer 2m overdue` once it passed. */
export function answerByOf(job: JobLedger, now: number): AnswerBy | null {
  if (job.answer_by === null || job.told.length > 0) {
    return null;
  }
  const ms = Date.parse(job.answer_by) - now;
  return ms >= 0 ? { overdue: false, label: `Answer due in ${formatSpan(ms)}` } : { overdue: true, label: `Answer ${formatSpan(-ms)} overdue` };
}

/** The ask of a job: whose message opened it, and what it said. */
export function askOf(job: JobLedger, agentId: string): BriefAsk {
  const routine = job.requester === agentId;
  return { who: routine ? "Routine" : job.requester === null ? "You" : job.requester, at: job.opened.at, text: job.opened.content, routine };
}

/**
 * The agent's job ledger as copy for the sheet's facts. The tone is Hath's presence state: stopped wins over a wait and a running
 * loop wins over a stopped job it has moved past, as Hath ranks them. The ledger's rows read as given, never as a count of what needs Ankur.
 */
export function briefOf(agent: Pick<AgentRecord, "id" | "running" | "presence">, now: number): Brief {
  const { job } = agent.running;
  const tone = agent.presence.state;
  return {
    tone,
    ask: job === null ? null : askOf(job, agent.id),
    answerBy: job === null || tone === "stopped" ? null : answerByOf(job, now),
    asked: job?.asks.map((ask) => ({ to: ask.to, replied: ask.answered_seq !== null })) ?? [],
    helpers: job?.helpers ?? [],
    told: job?.told.map((entry) => entry.preview) ?? [],
    stored: job?.stored ?? [],
    checkBacks: job?.reminders ?? [],
  };
}
