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
import { Activity } from "./Activity";
import { HelperTasks, type SheetTask } from "./HelperTasks";
import { agentFacts } from "./facts";
import { ReminderRow } from "./ReminderRow";
import { activeReminders } from "./reminders";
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
  /** The agent's reminders, one-shot and repeating, active and ended. */
  reminders: SheetFeed<Reminder[]>;
  /** Cancels a reminder; reject with Hath's reason. */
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

/** How many reminders the card lists before Show all. */
const REMINDERS_SHOWN = 5;

/**
 * The agent's popover, on the one anatomy every popover keeps: its name and primary action, centred and pinned; the facts block (what it was
 * asked, when the answer is due, who it asked, what it told and saved, when it checks back); Open thread in the header, whose orb and name offer Stop agent (while it works, asking first), Open thread and Copy agent name on right-click, with no Stop button;
 * then inset sections: what the thread waits on, helper tasks, reminders, wakes, and what the agent is. It draws what
 * it is given; {@link AgentSheet} reads the agent, its reminders and tasks, and the timeline reads its own wakes.
 */
export function AgentSheetPanel({ agent, stop, onStop, tasks, onHaltTask, reminders, onCancelReminder, parent, onSelectAgent, nameOf, connected, onOpenThread, onClose, now }: AgentSheetPanelProps) {
  const [confirming, setConfirming] = useState(false);
  const [allReminders, setAllReminders] = useState(false);
  const facts = agentFacts({ agent, now, parent });
  const stoppable = agent.presence.state === "working" || agent.presence.state === "waiting";
  const known = reminders.kind === "ready" ? reminders.items : [];
  const active = activeReminders(known);
  const shown = allReminders || active.length <= REMINDERS_SHOWN + 1 ? active : active.slice(0, REMINDERS_SHOWN);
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
        {reminders.kind === "ready" && active.length === 0 ? null : (
          <InsetCard title="Reminders" count={reminders.kind === "ready" ? String(active.length) : undefined}>
            {reminders.kind !== "ready" ? (
              <FeedState feed={reminders} />
            ) : (
              <div className="flex flex-col gap-1 pt-1">
                <AnimatePresence initial={false}>
                  {shown.map((reminder) => (
                    <motion.div key={reminder.id} {...RISE} layout="position">
                      <ReminderRow reminder={reminder} onCancel={onCancelReminder} now={now} />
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
        <Activity agentId={agent.id} connected={connected} nameOf={nameOf} reminders={known} onSelectAgent={onSelectAgent} now={now} />
        <Charter agent={agent} />
      </PopoverBody>
    </Card>
  );
}
