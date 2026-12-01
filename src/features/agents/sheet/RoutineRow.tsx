import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { Reminder, Routine } from "../../../types/hath";
import { MarkdownBody } from "../../../shared/components/Markdown";
import { KeyValue } from "../../../shared/components/Module";
import { useContextActions } from "../../../shared/interaction/contextMenu";
import { FADE } from "../../../shared/motion";
import { formatDay } from "../../../shared/lib/ux/time";
import { Button } from "../../../shared/ui/Button";
import { Expandable } from "../../../shared/ui/Expandable";
import { routineActions } from "../actions";
import { formatRelativeAge } from "../../../shared/lib/ux/time";
import { cadenceOf, daysLabel, reminderWhen, runsLine } from "./routines";

export type RoutineRowProps = {
  /** A routine, or a reminder (a one-shot "check back at" that belongs to a job). */
  item: { kind: "routine"; routine: Routine } | { kind: "reminder"; reminder: Reminder };
  /** Cancels it; rejects with Hath's reason, which the card shows. */
  onCancel: (id: string) => Promise<void>;
  /** The time the card's relative words are measured from. */
  now: number;
};

/**
 * One routine or reminder as a card on the shared expandable. Shut it says what it is and when: the title, the cadence
 * ("Weekdays at 9:00 AM") and "Next Mon 9:00 AM · last ran 2 h ago". Open it shows the whole procedure as formatted text, the days
 * it runs and when it was made. There is no editor: a routine is its agent's to change. Right-click (or Shift+F10) offers its
 * actions; Cancel is only there, and asks once in the open card.
 */
export function RoutineRow({ item, onCancel, now }: RoutineRowProps) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const routine = item.kind === "routine";
  const id = routine ? item.routine.id : item.reminder.id;
  const title = routine ? item.routine.title : item.reminder.note;
  const context = useContextActions(() => routineActions(item, { onCancel: () => { setOpen(true); setConfirming(true); } }));

  const cancel = async () => {
    setPending(true);
    setError(null);
    try {
      await onCancel(id);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setConfirming(false);
    } finally {
      setPending(false);
    }
  };

  return (
    <div {...context}>
      <Expandable
        open={open}
        onToggle={() => setOpen(!open)}
        title={routine ? title : <span className="block truncate">{title}</span>}
        secondary={
          routine ? (
            <>
              <span className="block">{cadenceOf(item.routine)}</span>
              <span className="block">{runsLine(item.routine, now)}</span>
            </>
          ) : (
            <span className="block">{`Checks back ${formatRelativeAge(item.reminder.run_at, now)} · ${reminderWhen(item.reminder)}`}</span>
          )
        }
      >
        <div className="flex flex-col gap-2">
          <div data-selectable className="text-[13px] leading-[19px] [overflow-wrap:anywhere]">
            {routine ? <MarkdownBody content={item.routine.procedure} compact /> : <span className="whitespace-pre-wrap">{item.reminder.note}</span>}
          </div>
          <div className="flex flex-col">
            {routine ? <KeyValue label="Runs">{daysLabel(item.routine.days)}</KeyValue> : null}
            {routine ? <KeyValue label="Created">{formatDay(item.routine.created_at)}</KeyValue> : <KeyValue label="Checks back">{reminderWhen(item.reminder)}</KeyValue>}
          </div>
          {confirming ? (
            <div className="flex items-center gap-2">
              <span className="mr-auto text-[12.5px] text-ink-muted">{routine ? "It will not run again." : "The agent will not be woken for it."}</span>
              <Button tone="danger" size="sm" disabled={pending} onClick={() => void cancel()}>
                {routine ? "Cancel routine" : "Cancel reminder"}
              </Button>
              <Button tone="quiet" size="sm" disabled={pending} onClick={() => setConfirming(false)}>
                Keep
              </Button>
            </div>
          ) : null}
          <AnimatePresence initial={false}>
            {error === null ? null : (
              <motion.span key="error" {...FADE} data-selectable className="text-[12.5px] text-error">
                {error}
              </motion.span>
            )}
          </AnimatePresence>
        </div>
      </Expandable>
    </div>
  );
}
