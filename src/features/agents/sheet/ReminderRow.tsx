import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { Reminder } from "../../../types/hath";
import { MarkdownBody } from "../../../shared/components/Markdown";
import { KeyValue } from "../../../shared/components/Module";
import { useContextActions } from "../../../shared/interaction/contextMenu";
import { FADE } from "../../../shared/motion";
import { formatDay, formatRelative } from "../../../shared/lib/ux/time";
import { Button } from "../../../shared/ui/Button";
import { Expandable } from "../../../shared/ui/Expandable";
import { Icon } from "../../../shared/ui/Icon";
import { reminderActions } from "../actions";
import { nextRunWords, recurrenceWords, reminderName } from "./reminders";

export type ReminderRowProps = {
  reminder: Reminder;
  /** Cancels it; rejects with Hath's reason, which the card shows. */
  onCancel: (id: string) => Promise<void>;
  /** The time the card's relative words are measured from. */
  now: number;
};

/**
 * One reminder as a card on the shared expandable. Shut it says what it is and when: a small repeat glyph when it repeats, its
 * title (else its note's first line), and "in 4h · Tue 8:00 PM · Daily 9:20 AM, 1:10 PM". Open it shows the next run, how it
 * repeats, when it last ran and how often, its whole note, and whether its runs continue one job. There is no editor: a
 * reminder is its agent's to change. Right-click (or Shift+F10) offers Copy note and Cancel reminder (Stop repeating for a
 * repeating one), which asks once in the open card.
 */
export function ReminderRow({ reminder, onCancel, now }: ReminderRowProps) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const repeats = reminder.recurrence !== null;
  const context = useContextActions(() =>
    reminderActions(reminder, {
      onCancel: () => {
        setOpen(true);
        setConfirming(true);
      },
    }),
  );

  const cancel = async () => {
    setPending(true);
    setError(null);
    try {
      await onCancel(reminder.id);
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
        title={
          <span className="flex min-w-0 items-center gap-1.5">
            {repeats ? (
              <span className="flex flex-none text-ink-muted" title="Repeats">
                <Icon name="retry" size={13} />
              </span>
            ) : null}
            <span className="block min-w-0 truncate">{reminderName(reminder)}</span>
          </span>
        }
        secondary={<span className="block truncate">{`${nextRunWords(reminder.next_run_at, now)} · ${recurrenceWords(reminder.recurrence)}`}</span>}
      >
        <div className="flex flex-col gap-2">
          <div className="flex flex-col">
            <KeyValue label="Next run">
              <span className="font-semibold">{nextRunWords(reminder.next_run_at, now)}</span>
            </KeyValue>
            <KeyValue label="Repeats">{repeats ? recurrenceWords(reminder.recurrence) : "No, once"}</KeyValue>
            {reminder.last_run_at === null ? null : <KeyValue label="Last ran">{formatRelative(reminder.last_run_at, now)}</KeyValue>}
            {reminder.runs > 0 ? <KeyValue label="Ran">{`${reminder.runs} ${reminder.runs === 1 ? "time" : "times"}`}</KeyValue> : null}
            <KeyValue label="Each run">{reminder.job_id === null ? "Starts fresh" : "Continues its job"}</KeyValue>
            <KeyValue label="Set">{formatDay(reminder.created_at)}</KeyValue>
          </div>
          <div data-selectable className="text-[13px] leading-[19px] [overflow-wrap:anywhere]">
            <MarkdownBody content={reminder.note} compact />
          </div>
          {confirming ? (
            <div className="flex items-center gap-2">
              <span className="mr-auto text-[12.5px] text-ink-muted">{repeats ? "It will not run again." : "The agent will not be woken for it."}</span>
              <Button tone="danger" size="sm" disabled={pending} onClick={() => void cancel()}>
                {repeats ? "Stop repeating" : "Cancel reminder"}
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
