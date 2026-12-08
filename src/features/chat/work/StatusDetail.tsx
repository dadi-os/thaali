import { useEffect, useState } from "react";
import type { AgentPresence, PresenceTarget } from "../../../types/hath";
import { spanWords } from "./words";

/** One thing a waiting agent waits on, in words: another agent, or a helper with its page and what Nas says of it. */
export function targetWords(target: PresenceTarget): string {
  if (target.kind === "agent") {
    return target.agent_id;
  }
  const page = target.host === null ? "" : ` (${target.host})`;
  return `${target.helper} helper${page}${target.status === null ? "" : `, ${target.status}`}`;
}

/** How long the agent has been in its state, in the thread's words, or null before Hath says when it began. */
export function sinceWords(since: string | null, now: number): string | null {
  const began = since === null ? Number.NaN : Date.parse(since);
  return Number.isNaN(began) ? null : spanWords(now - began);
}

/**
 * What the live pill opens onto first: what Hath says the agent is doing now (its one short activity sentence), for how long, and
 * what it waits on. All of it is Hath's presence for the agent; nothing is read from the conversation. A running block's entries
 * follow under it, when there is one (`divided` draws the hairline between them).
 */
export function StatusDetail({ presence, divided = false }: { presence: AgentPresence; divided?: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const elapsed = sinceWords(presence.since, now);
  const rows: Array<[string, string]> = [
    ...(presence.activity === null ? [] : ([["Now", presence.activity]] as Array<[string, string]>)),
    ...(elapsed === null ? [] : ([[presence.state === "waiting" ? "Waiting for" : "Working for", elapsed]] as Array<[string, string]>)),
    ...presence.waiting_on.map((target): [string, string] => ["Waiting on", targetWords(target)]),
  ];
  return rows.length === 0 ? null : (
    <dl data-status-detail className={`m-0 flex flex-col gap-1 ${divided ? "mb-2 border-b border-[var(--sage-line)] pb-2.5" : ""}`}>
      {rows.map(([label, value], index) => (
        <div key={index} className="flex items-baseline justify-between gap-4">
          <dt className="flex-none text-ink-ghost">{label}</dt>
          <dd className="m-0 min-w-0 truncate text-right text-ink-muted tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
