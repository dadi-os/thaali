import { useEffect, useState } from "react";
import type { AgentPresence, PresenceTarget } from "../../../types/hath";
import { targetLink } from "./links";
import { WorkLinkView } from "./WorkLinkView";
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

/** What a target is, as a name and a quieter line under it: an agent is its id; a helper its kind, then its page and what Nas says of it. */
export function targetParts(target: PresenceTarget): { name: string; detail: string } {
  if (target.kind === "agent") {
    return { name: target.agent_id, detail: "" };
  }
  return { name: `${target.helper} helper`, detail: [target.host, target.status].filter((part): part is string => part !== null && part !== "").join(" · ") };
}

/**
 * The live pill's pinned top section: what Hath says the agent is doing now, for how long, and what it waits on. It stays in view
 * while the body under it scrolls. Working reads "Now" with the activity sentence; waiting reads "Waiting on" with each agent or
 * helper on its own row (its name a link to that agent's thread or the helper's tab or terminal, then its page and status); the time spent in the state sits on the right of the first line. All of
 * it is Hath's presence for the agent; nothing is read from the conversation.
 */
export function StatusDetail({ presence }: { presence: AgentPresence }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const elapsed = sinceWords(presence.since, now);
  const waiting = presence.state === "waiting";
  const targets = presence.waiting_on.map((target) => ({ ...targetParts(target), link: targetLink(target) }));
  const lines = waiting ? (targets.length > 0 ? null : presence.activity) : presence.activity;
  if (!waiting && presence.activity === null && elapsed === null) {
    return null;
  }
  return (
    <section data-status-detail aria-label={waiting ? "Waiting" : "Working"} className="work-status">
      <div className="work-status__head">
        <span>{waiting ? (targets.length > 0 ? "Waiting on" : "Waiting") : presence.activity === null ? "Working" : "Now"}</span>
        {elapsed === null ? null : <span className="tabular-nums">{elapsed}</span>}
      </div>
      {lines === null || lines === "" ? null : <p className="work-status__line">{lines}</p>}
      {waiting && targets.length > 0 ? (
        <ul className="work-status__targets">
          {targets.map((target, index) => (
            <li key={index}>
              <span className="work-status__name">
                <WorkLinkView link={target.link} label={target.name} />
              </span>
              {target.detail === "" ? null : <span className="work-status__detail">{target.detail}</span>}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
