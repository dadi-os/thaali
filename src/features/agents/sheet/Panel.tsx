import { useState } from "react";
import type { AgentRecord, Reminder } from "../../../types/hath";
import { Button, TextLink } from "../../../shared/ui/Button";
import { Card } from "../../../shared/ui/Card";
import { AnimatePresence, motion } from "motion/react";
import { AgentName } from "../../../shared/ui/AgentName";
import { RISE } from "../../../shared/motion";
import { InsetCard, KeyValue, PopoverBody, PopoverFacts, PopoverHeader } from "../../../shared/components/Module";
import { Charter } from "./Charter";
import { AgentLink } from "./AgentLink";
import { HelperTasks, type SheetTask } from "./HelperTasks";
import { agentFacts, type LatestThreadFeed } from "./facts";
import { ReminderRow } from "./ReminderRow";
import { activeReminders } from "./reminders";
import { useOpenTask } from "../openTask";

/** What a section that is read on its own can be showing. */
export type SheetFeed<T> = { kind: "ready"; items: T } | { kind: "loading" } | { kind: "error"; message: string };


export type AgentSheetPanelProps = {
  agent: AgentRecord;
  /** The agent's newest thread page, for its Last active fact. */
  latest: LatestThreadFeed;
  /** The agent's helper tasks, with the status Nas reports now; an `asking` one is waiting on this agent. */
  tasks: SheetTask[];
  /** Halts a helper task by its address; rejects with Hath's reason. */
  onHaltTask: (taskId: string) => Promise<void>;
  /** The agent's reminders, one-shot and repeating, active and ended. */
  reminders: SheetFeed<Reminder[]>;
  /** Cancels a reminder; reject with Hath's reason. */
  onCancelReminder: (id: string) => Promise<void>;
  /** The agent's parent when it is one of the agents on the page; its name is a link. */
  parent: AgentRecord | null;
  /** Selects another agent: its parent. */
  onSelectAgent: (id: string) => void;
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

/** How many reminders the card lists before Show all. */
const REMINDERS_SHOWN = 5;

/**
 * The agent's popover, on the one anatomy every popover keeps: its name and Open thread, centred and pinned; the facts block;
 * then inset sections: helper tasks, reminders, and what the agent is. Its runs are in the thread, and Stop is a right-click on
 * the agent where agents are listed, never here. It draws what it is given; {@link AgentSheet} reads the agent, its reminders and tasks.
 */
export function AgentSheetPanel({ agent, latest, tasks, onHaltTask, reminders, onCancelReminder, parent, onSelectAgent, onOpenThread, onClose, now }: AgentSheetPanelProps) {
  const openTask = useOpenTask();
  const [allReminders, setAllReminders] = useState(false);
  /** Hath's reason for each cancel it refused, held here because the row leaves while it is asked. */
  const [refusals, setRefusals] = useState<Record<string, string | null>>({});
  const cancelReminder = async (id: string) => {
    setRefusals((held) => ({ ...held, [id]: null }));
    try {
      await onCancelReminder(id);
    } catch (failure) {
      setRefusals((held) => ({ ...held, [id]: failure instanceof Error ? failure.message : String(failure) }));
    }
  };
  const facts = agentFacts({ agent, latest, now, parent });
  const known = reminders.kind === "ready" ? reminders.items : [];
  const active = activeReminders(known);
  const shown = allReminders || active.length <= REMINDERS_SHOWN + 1 ? active : active.slice(0, REMINDERS_SHOWN);
  return (
    <Card className="min-h-0 w-full" style={{ border: "none", background: "transparent", boxShadow: "none", borderRadius: 0 }}>
      <PopoverHeader
        title={<AgentName name={agent.name} />}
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
                {fact.value === null ? (
                  <span className="sk inline-block h-3 w-16" aria-label="Loading" />
                ) : fact.agentId !== undefined ? (
                  <AgentLink agentId={fact.agentId} name={fact.value} onSelect={onSelectAgent} />
                ) : (
                  fact.value
                )}
              </KeyValue>
            ))}
          </PopoverFacts>
        )}
        <HelperTasks
          owner={agent.name}
          tasks={tasks}
          onHalt={onHaltTask}
          now={now}
          onOpenTask={(taskId) => {
            onClose?.();
            openTask(taskId);
          }}
        />
        {reminders.kind === "ready" && active.length === 0 ? null : (
          <InsetCard title="Reminders" count={reminders.kind === "ready" ? String(active.length) : undefined}>
            {reminders.kind !== "ready" ? (
              <FeedState feed={reminders} />
            ) : (
              <div className="flex flex-col gap-1 pt-1">
                <AnimatePresence initial={false}>
                  {shown.map((reminder) => (
                    <motion.div key={reminder.id} {...RISE} layout="position">
                      <ReminderRow reminder={reminder} onCancel={cancelReminder} error={refusals[reminder.id] ?? null} now={now} />
                    </motion.div>
                  ))}
                </AnimatePresence>
                {shown.length === active.length ? null : (
                  <TextLink className="self-start px-1 text-[12.5px]" onClick={() => setAllReminders(true)}>
                    {`Show all ${active.length}`}
                  </TextLink>
                )}
                <span className="px-1 pt-1 text-[12.5px] text-ink-muted">
                  To change or add one, <TextLink onClick={onOpenThread}>message the agent</TextLink>.
                </span>
              </div>
            )}
          </InsetCard>
        )}
        <Charter agent={agent} />
      </PopoverBody>
    </Card>
  );
}
