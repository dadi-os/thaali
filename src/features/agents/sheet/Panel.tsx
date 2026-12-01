import { useState } from "react";
import type { AgentRecord, Reminder, Routine } from "../../../types/hath";
import { Button, TextLink } from "../../../shared/ui/Button";
import { Card } from "../../../shared/ui/Card";
import { AnimatePresence, motion } from "motion/react";
import { AgentName } from "../../../shared/ui/AgentName";
import { RISE } from "../../../shared/motion";
import { countNoun } from "../../../shared/lib/ux/plural";
import { InsetCard, KeyValue, PopoverBody, PopoverFacts, PopoverHeader } from "../../../shared/components/Module";
import { Charter } from "./Charter";
import { AgentLink } from "./AgentLink";
import { Activity } from "./Activity";
import { HelperTasks, type SheetTask } from "./HelperTasks";
import { agentFacts } from "./facts";
import { RoutineRow } from "./RoutineRow";
import { activeRoutines } from "./routines";
import { StopConfirm, type StopState } from "./StopRow";
import { useContextActions } from "../../../shared/interaction/contextMenu";
import { copyText } from "../../../shared/desktop/clipboard";
import { setTakeover } from "../../../contexts/takeover";

/** What a section that is read on its own can be showing. */
export type SheetFeed<T> = { kind: "ready"; items: T } | { kind: "loading" } | { kind: "error"; message: string };

export type { StopState };

export type AgentSheetPanelProps = {
  agent: AgentRecord;
  stop: StopState;
  /** Stops the agent's run and job; hath halts the job's helper tasks. */
  onStop: () => void;
  /** The agent's helper tasks, with the status Nas reports now; an `asking` one is waiting on this agent. */
  tasks: SheetTask[];
  /** Halts a helper task by its address; rejects with Hath's reason. */
  onHaltTask: (taskId: string) => Promise<void>;
  /** The agent's routines and reminders. */
  routines: SheetFeed<{ routines: Routine[]; reminders: Reminder[] }>;
  /** Cancels a routine or a reminder; reject with Hath's reason. */
  onCancelRoutine: (id: string) => Promise<void>;
  onCancelReminder: (id: string) => Promise<void>;
  /** The agent's parent when it is one of the agents on the page; its name is a link. */
  parent: AgentRecord | null;
  /** Selects another agent: the parent, or one a wake's reason names. */
  onSelectAgent: (id: string) => void;
  /** An agent's display name by id; null is Ankur. */
  nameOf: (id: string | null) => string;
  /** Whether Hath can be reached; the wakes are not read while it cannot. */
  connected: boolean;
  /** Opens the agent's chat in the rail. */
  onOpenThread: () => void;
  /** Closes the card it sits in; no close control is drawn without it. */
  onClose?: () => void;
  /** The time the sheet's relative words are measured from. */
  now: number;
};

/** What a feed shows in place of its content while it loads or fails: bars the size of rows, or the error's own message. */
function FeedState({ feed }: { feed: SheetFeed<unknown> }) {
  if (feed.kind === "error") {
    return <span data-selectable className="text-[13px] text-error">{feed.message}</span>;
  }
  return (
    <div className="flex flex-col gap-2">
      <span className="sk h-3 w-full" />
      <span className="sk h-3 w-[70%]" />
    </div>
  );
}

/** The summary of the routines section: what it holds once read, none while it loads. */
/** How many routines (or reminders) the schedules card lists before Show all. */
const SCHEDULES_SHOWN = 5;

/**
 * The schedules card's heading and count: "Routines and reminders" with both counts while both kinds are there (each group
 * then has its own label), else "Routines" or "Reminders" with its count; "Routines and reminders" while they load.
 */
export function schedulesHeading(feed: SheetFeed<{ routines: Routine[]; reminders: Reminder[] }>): { title: string; count: string | undefined } {
  if (feed.kind !== "ready") {
    return { title: "Routines and reminders", count: undefined };
  }
  const routines = activeRoutines(feed.items.routines).length;
  const reminders = feed.items.reminders.length;
  if (routines > 0 && reminders > 0) {
    return { title: "Routines and reminders", count: `${routines} ${countNoun(routines, "routine")} · ${reminders} ${countNoun(reminders, "reminder")}` };
  }
  return routines > 0 ? { title: "Routines", count: String(routines) } : { title: "Reminders", count: String(reminders) };
}

/**
 * The agent's popover, on the one anatomy every popover keeps: its name and primary action, centred and pinned; the facts block (what it was
 * asked, when the answer is due, who it asked, what it told and saved, when it checks back); Open thread in the header, whose orb and name offer Stop agent (while it works, asking first), Open thread and Copy agent name on right-click, with no Stop button;
 * then inset sections: what the thread waits on, helper tasks, wakes, routines and reminders, and what the agent is. It draws what
 * it is given; {@link AgentSheet} reads the agent, routines and tasks, and the timeline reads its own wakes.
 */
export function AgentSheetPanel({ agent, stop, onStop, tasks, onHaltTask, routines, onCancelRoutine, onCancelReminder, parent, onSelectAgent, nameOf, connected, onOpenThread, onClose, now }: AgentSheetPanelProps) {
  const [confirming, setConfirming] = useState(false);
  const [allSchedules, setAllSchedules] = useState(false);
  const facts = agentFacts({ agent, now, parent });
  const stoppable = agent.presence.state === "working";
  const names = routines.kind === "ready" ? routines.items : { routines: [], reminders: [] };
  const hasRoutines = routines.kind !== "ready" || activeRoutines(routines.items.routines).length > 0 || routines.items.reminders.length > 0;
  const stopShown = confirming || stop.pending || stop.result !== null || stop.error !== null;
  const headerMenu = useContextActions(() => [
    ...(stoppable && !stop.pending ? [{ id: "agent.stop", label: "Stop agent", icon: "power" as const, destructive: true, run: () => setConfirming(true) }, "separator" as const] : []),
    { id: "agent.open-thread", label: "Open thread", icon: "chat" as const, run: onOpenThread },
    { id: "agent.copy-name", label: "Copy agent name", icon: "copy" as const, run: () => copyText(agent.name) },
  ]);
  return (
    <Card className="min-h-0 w-full flex-1" style={{ border: "none", background: "transparent", boxShadow: "none", borderRadius: 0 }}>
      <PopoverHeader
        title={
          <span {...headerMenu} tabIndex={0} aria-label={`${agent.name}: right-click or Shift+F10 for its actions`} className="inline-flex min-w-0 rounded-[12px] outline-offset-2">
            <AgentName name={agent.name} icon={agent.icon} avatarSize={40} />
          </span>
        }
        action={
          <Button tone="sage" size="sm" onClick={onOpenThread}>
            Open thread
          </Button>
        }
        onClose={onClose}
      />
      <PopoverBody>
        {facts.length === 0 ? null : (
          <PopoverFacts>
            {facts.map((fact) => (
              <KeyValue key={fact.label} label={fact.label} selectable>
                {fact.agentId !== undefined ? (
                  <AgentLink agentId={fact.agentId} name={fact.value} onSelect={onSelectAgent} />
                ) : (
                  fact.value
                )}
              </KeyValue>
            ))}
          </PopoverFacts>
        )}
        {stopShown ? (
          <StopConfirm stop={stop} confirming={confirming} setConfirming={setConfirming} onStop={onStop} />
        ) : null}
        <HelperTasks
          owner={agent.name}
          tasks={tasks}
          onHalt={onHaltTask}
          now={now}
          onOpenTask={(taskId) => {
            onClose?.();
            setTakeover(taskId);
          }}
        />
        {hasRoutines ? (
          <InsetCard title={schedulesHeading(routines).title} count={schedulesHeading(routines).count}>
            {routines.kind !== "ready" ? (
              <FeedState feed={routines} />
            ) : (
              <div className="flex flex-col gap-1 pt-1">
                {[
                  { label: "Reminders", items: [...routines.items.reminders].sort((a, b) => Date.parse(a.run_at) - Date.parse(b.run_at)).map((reminder) => ({ key: reminder.id, item: { kind: "reminder" as const, reminder }, cancel: onCancelReminder })) },
                  { label: "Routines", items: activeRoutines(routines.items.routines).map((routine) => ({ key: routine.id, item: { kind: "routine" as const, routine }, cancel: onCancelRoutine })) },
                ].map((group, _index, groups) =>
                  group.items.length === 0 ? null : (
                    <div key={group.label} className="flex flex-col gap-1">
                      {groups.every((other) => other.items.length > 0) ? (
                        <span className="ui-label flex items-baseline gap-1.5 px-1 pt-1">
                          {group.label}
                          <span className="text-ink-faint tabular-nums">{group.items.length}</span>
                        </span>
                      ) : null}
                      <AnimatePresence initial={false}>
                        {(allSchedules || group.items.length <= SCHEDULES_SHOWN + 1 ? group.items : group.items.slice(0, SCHEDULES_SHOWN)).map(({ key, item, cancel }) => (
                          <motion.div key={key} {...RISE} layout="position">
                            <RoutineRow item={item} onCancel={cancel} now={now} />
                          </motion.div>
                        ))}
                      </AnimatePresence>
                      {allSchedules || group.items.length <= SCHEDULES_SHOWN + 1 ? null : (
                        <TextLink className="self-start px-1 text-[12.5px]" onClick={() => setAllSchedules(true)}>
                          {`Show all ${group.items.length}`}
                        </TextLink>
                      )}
                    </div>
                  ),
                )}
                <span className="px-1 pt-1 text-[12.5px] text-ink-muted">
                  To change or add one, <TextLink onClick={onOpenThread}>message the agent</TextLink>.
                </span>
              </div>
            )}
          </InsetCard>
        ) : null}
        <Activity agentId={agent.id} connected={connected} nameOf={nameOf} schedules={names} onSelectAgent={onSelectAgent} now={now} />
        <Charter agent={agent} />
      </PopoverBody>
    </Card>
  );
}
