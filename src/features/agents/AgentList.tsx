import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import type { AgentPresence, AgentRecord } from "../../types/hath";
import { Card } from "../../shared/ui/Card";
import { ListRow } from "../../shared/ui/ListRow";
import { AgentName } from "../../shared/ui/AgentName";
import { Truncate } from "../../shared/ui/Truncate";
import { useContextActions } from "../../shared/interaction/contextMenu";
import { useSize } from "../../shared/hooks/useSize";
import { RISE, SPRING_REFLOW } from "../../shared/motion";
import { Caret } from "../../shared/ui/Caret";
import { nextSort, sortAgents, type AgentSort, type SortKey } from "./agentSort";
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

/** A column head that sorts: a button with the shared caret, `aria-sort` on its column header. */
function SortHead({ label, column, sort, onSort, className, alignEnd = false }: { label: string; column: SortKey; sort: AgentSort; onSort: (sort: AgentSort) => void; className: string; alignEnd?: boolean }) {
  const active = sort?.key === column ? sort.dir : null;
  return (
    <span role="columnheader" aria-sort={active === "asc" ? "ascending" : active === "desc" ? "descending" : "none"} className={`flex ${alignEnd ? "justify-end" : ""} ${className}`}>
      <button
        type="button"
        data-sorted={active === null ? undefined : ""}
        onClick={() => onSort(nextSort(sort, column))}
        className={`sort-head ui-trans ui-hover-fill -mx-1.5 inline-flex h-7 min-w-0 items-center gap-1 rounded-[8px] px-1.5 ${HEAD} ${active === null ? "" : "text-ink"} ${alignEnd ? "flex-row-reverse" : ""}`}
      >
        <span className="truncate leading-4">{label}</span>
        <Caret points={active === "desc" ? "down" : "up"} line="head" />
      </button>
    </span>
  );
}

export type AgentListProps = {
  agents: AgentRecord[];
  /** What each agent is doing: its presence, live. */
  presenceOf: (agent: AgentRecord) => AgentPresence;
  /** The agent whose row is marked. */
  selectedId: string | null;
  /** The agents a search leaves out, drawn faint. */
  dimmed: ReadonlySet<string> | null;
  /** The column order, or null for the tree order. */
  sort: AgentSort;
  onSort: (sort: AgentSort) => void;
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
  const reduced = useReducedMotion() ?? false;
  const ref = useRef<HTMLButtonElement>(null);
  const context = useContextActions(() => agentActions(agent, { onShowDetails: () => onPick(agent, ref.current!.getBoundingClientRect()) }));
  const tasks = agent.sessions.tasks.length;
  const { state } = presence;
  const mark = agentMark(agent.running, state, now);
  return (
    <motion.div {...RISE} {...context} layout="position" transition={{ ...RISE.transition, layout: reduced ? { duration: 0 } : SPRING_REFLOW }}>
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

/**
 * Every agent as a row: in tree order (each under its parent), or sorted by a column (click a head: its first direction,
 * the other, then back to the tree). Each row says its state (flagged when the job ledger shows an answer overdue), what it
 * is doing when the card is wide enough, how many helpers it has and when it was last active. While the pointer is over the
 * rows a live change does not reorder them under it (new agents join at the end); the order catches up when it leaves, rows
 * gliding to their places (at once under reduced motion).
 */
export function AgentList({ agents, presenceOf, selectedId, dimmed, sort, onSort, onPick }: AgentListProps) {
  const [card, { width }] = useSize<HTMLDivElement>();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  const showNow = width > NOW_COLUMN_FROM;
  const [held, setHeld] = useState(false);
  const shown = useRef<{ sort: AgentSort; ids: string[] }>({ sort, ids: [] });
  const fresh: AgentRow[] = sort === null ? agentRows(agents) : sortAgents(agents, presenceOf, sort).map((agent) => ({ agent, depth: 0 }));
  let rows = fresh;
  if (held && shown.current.sort === sort) {
    const byId = new Map(fresh.map((row) => [row.agent.id, row]));
    const kept = shown.current.ids.flatMap((id) => byId.get(id) ?? []);
    rows = [...kept, ...fresh.filter((row) => !shown.current.ids.includes(row.agent.id))];
  }
  shown.current = { sort, ids: rows.map((row) => row.agent.id) };
  return (
    <Card ref={card} style={{ flex: 1, minHeight: 0 }}>
      <div role="row" className="flex h-10 flex-none items-center gap-3.5 border-b border-rule px-[18px]">
        <SortHead label="Agent" column="name" sort={sort} onSort={onSort} className="w-0 flex-1" />
        <SortHead label="State" column="state" sort={sort} onSort={onSort} className="w-[124px] flex-none" />
        {showNow ? <SortHead label="Now" column="now" sort={sort} onSort={onSort} className="w-0 flex-1" /> : null}
        <SortHead label="Helpers" column="helpers" sort={sort} onSort={onSort} className="w-16 flex-none" alignEnd />
        <SortHead label="Active" column="active" sort={sort} onSort={onSort} className="w-16 flex-none" alignEnd />
      </div>
      <div className="scroll min-h-0 flex-1" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}>
        {rows.map((row) => (
          <AgentListRow key={row.agent.id} row={row} presence={presenceOf(row.agent)} selected={row.agent.id === selectedId} dimmed={dimmed?.has(row.agent.id) ?? false} showNow={showNow} now={now} onPick={onPick} />
        ))}
      </div>
    </Card>
  );
}
