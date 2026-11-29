import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import type { AgentPresence, AgentRecord } from "../../types/hath";
import { Card } from "../../shared/ui/Card";
import { ListRow } from "../../shared/ui/ListRow";
import { AgentName } from "../../shared/ui/AgentName";
import { Truncate } from "../../shared/ui/Truncate";
import { useContextActions } from "../../shared/interaction/contextMenu";
import { useSize } from "../../shared/hooks/useSize";
import { RISE } from "../../shared/motion";
import { formatAge } from "../../shared/lib/ux/time";
import { agentActions } from "./actions";
import { agentMark, isLive, STATE_LABEL } from "./agentState";

/** How often the ages in the list are read again. */
const TICK_MS = 30_000;
/** The card is this wide before the column that says what each agent is doing on its own has room. */
const NOW_COLUMN_FROM = 760;
/** What each indent step moves a child under its parent. */
const INDENT = 16;

/** One row of the list: an agent and how many parents it sits under. */
export type AgentRow = { agent: AgentRecord; depth: number };

/**
 * The agents in tree order, each under its parent and in the order the list gave them. An agent whose parent is not in the list is a root,
 * as in the graph.
 */
export function agentRows(agents: AgentRecord[]): AgentRow[] {
  const ids = new Set(agents.map((agent) => agent.id));
  const children = new Map<string | null, AgentRecord[]>();
  for (const agent of agents) {
    const parent = agent.parent_agent_id !== null && ids.has(agent.parent_agent_id) ? agent.parent_agent_id : null;
    children.set(parent, [...(children.get(parent) ?? []), agent]);
  }
  const rows: AgentRow[] = [];
  const walk = (agent: AgentRecord, depth: number) => {
    rows.push({ agent, depth });
    for (const child of children.get(agent.id) ?? []) {
      walk(child, depth + 1);
    }
  };
  for (const root of children.get(null) ?? []) {
    walk(root, 0);
  }
  return rows;
}

const HEAD = "min-w-0 text-[12.5px] font-semibold text-ink-muted";

export type AgentListProps = {
  agents: AgentRecord[];
  /** What each agent is doing: its presence, live. */
  presenceOf: (agent: AgentRecord) => AgentPresence;
  /** The agent whose row is marked. */
  selectedId: string | null;
  /** The agents a filter leaves out, drawn faint. */
  dimmed: ReadonlySet<string> | null;
  onPick: (agent: AgentRecord, anchor: DOMRect) => void;
};

type AgentListRowProps = {
  row: AgentRow;
  presence: AgentPresence;
  selected: boolean;
  dimmed: boolean;
  showNow: boolean;
  now: number;
  onPick: (agent: AgentRecord, anchor: DOMRect) => void;
};

/** One agent's row; right-click offers its thread, its Hath sheet and its name and id. */
function AgentListRow({ row: { agent, depth }, presence, selected, dimmed, showNow, now, onPick }: AgentListRowProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const context = useContextActions(() => agentActions(agent, { onShowDetails: () => onPick(agent, ref.current!.getBoundingClientRect()) }));
  const tasks = agent.sessions.tasks.length;
  const { state } = presence;
  const mark = agentMark(agent.running, state, now);
  return (
    <motion.div {...RISE} {...context}>
      <ListRow
        ref={ref}
        className={`agent-row min-h-[46px] !gap-3.5 !rounded-none border-b border-rule !px-[18px] !py-1.5 ${dimmed ? "opacity-40" : ""}`}
        aria-current={selected}
        onClick={(event) => onPick(agent, event.currentTarget.getBoundingClientRect())}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2 text-left" style={{ paddingLeft: depth * INDENT }}>
          {depth > 0 ? <span className="-mt-1 size-2.5 flex-none rounded-bl-[4px] border-b border-l border-sage-line" /> : null}
          <span className={`size-2 flex-none rounded-full ${isLive(state) ? "bg-sage" : "bg-ink-ghost"}`} />
          <AgentName name={agent.name} icon={agent.icon} avatarSize={24} selectable={false} className={`text-[14px] ${depth > 0 ? "font-medium" : "font-semibold"}`} />
        </div>
        <span className="w-[124px] flex-none text-left">
          {state === "idle" || state === "stopped" ? <span className="text-[13px] text-ink-muted">{STATE_LABEL[state]}</span> : <span className="text-[13px] font-medium text-sage-text">{STATE_LABEL[state]}</span>}
          {mark === null ? null : <span className="ml-1.5 text-[13px] font-medium text-[var(--late-ink)]">{mark}</span>}
        </span>
        {showNow ? <Truncate text={presence.activity ?? ""} className="min-w-0 flex-1 text-[13px] text-ink-muted" /> : null}
        <span className="w-16 flex-none text-right text-[13px] text-ink-muted tabular-nums">{tasks === 0 ? "–" : tasks}</span>
        <span className="w-16 flex-none text-right text-[13px] text-ink-muted">{formatAge(agent.updated_at, now)}</span>
      </ListRow>
    </motion.div>
  );
}

/** Every agent as a row in tree order: its state (flagged when the job ledger shows an answer overdue), what it is doing or waiting on when the card is wide enough, how many helpers it has and when it was last active. */
export function AgentList({ agents, presenceOf, selectedId, dimmed, onPick }: AgentListProps) {
  const [card, { width }] = useSize<HTMLDivElement>();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  const showNow = width > NOW_COLUMN_FROM;
  return (
    <Card ref={card} style={{ flex: 1, minHeight: 0 }}>
      <div className="flex h-10 flex-none items-center gap-3.5 border-b border-rule px-[18px]">
        <span className={`${HEAD} w-0 flex-1`}>Agent</span>
        <span className={`${HEAD} w-[124px] flex-none`}>State</span>
        {showNow ? <span className={`${HEAD} w-0 flex-1`}>Now</span> : null}
        <span className={`${HEAD} w-16 flex-none text-right`}>Helpers</span>
        <span className={`${HEAD} w-16 flex-none text-right`}>Active</span>
      </div>
      <div className="scroll min-h-0 flex-1">
        {agentRows(agents).map((row) => (
          <AgentListRow key={row.agent.id} row={row} presence={presenceOf(row.agent)} selected={row.agent.id === selectedId} dimmed={dimmed?.has(row.agent.id) ?? false} showNow={showNow} now={now} onPick={onPick} />
        ))}
      </div>
    </Card>
  );
}
