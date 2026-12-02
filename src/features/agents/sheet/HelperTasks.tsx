import { useState } from "react";
import { shownHelperTasks } from "../sessions";
import type { AgentTask } from "../../../types/hath";
import { InsetCard } from "../../../shared/components/Module";
import { TaskRow } from "../../../shared/components/Task/TaskRow";
import { pushToast } from "../../../contexts/toasts";
import { Button } from "../../../shared/ui/Button";

/** The plain sentence for a halt that Hath refused, by its error code; the code itself when it is one this does not know. */
export function haltSentence(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if (text.includes("task_not_found")) {
    return "That task no longer exists.";
  }
  if (text.includes("task_conflict")) {
    return "The task changed while stopping it; try again.";
  }
  if (/HTTP 502/.test(text)) {
    return "Nas did not answer, so the task was not stopped.";
  }
  return text;
}

/** A helper task of the agent as the sheet lists it. */
export type SheetTask = {
  /** Hath's session row, with the status Nas reports now. */
  task: AgentTask;
  /** The helper's own words when it is waiting on its agent. */
  question: string;
};

/** The statuses of a task that Stop can still end. */
const STOPPABLE: ReadonlySet<AgentTask["status"]> = new Set(["working", "paused", "idle", "asking"]);

/** Props of {@link HelperTasks}. */
export type HelperTasksProps = {
  /** The agent's name, for the rows' words. */
  owner: string;
  /** The agent's helper tasks, most recently active first. */
  tasks: SheetTask[];
  /** Halts the task with this address; rejects with Hath's reason. */
  onHalt: (taskId: string) => Promise<void>;
  /** The time the rows' relative words are measured from. */
  now: number;
  /** Opens a task's live view; the popover closes itself first, so the modal is never stacked over it. */
  onOpenTask?: (taskId: string) => void;
};

/**
 * The agent's helper tasks: a row each for the ones doing something (a click opens its live view). While a task can still be
 * stopped, its right-click menu (or the context-menu key, or Shift+F10 on the focused row) offers Stop task, which asks under the
 * row first; the row itself has no Stop button. Only the active ones while any is active, else the idle ones, never asleep or stopped, no
 * toggle; with none of either the card is not drawn. A refused stop is a toast with the reason in plain words, and the row stays as it was.
 */
export function HelperTasks({ owner, tasks, onHalt, now, onOpenTask }: HelperTasksProps) {
  const [confirming, setConfirming] = useState<string | null>(null);
  const [halting, setHalting] = useState<string | null>(null);
  const shown = shownHelperTasks(tasks, ({ task }) => task.status);
  if (shown === null) {
    return null;
  }
  const stop = async (taskId: string) => {
    setHalting(taskId);
    try {
      await onHalt(taskId);
    } catch (error) {
      pushToast({ key: `task-halt:${taskId}`, tone: "error", module: "hath", title: `Could not stop ${taskId.replace(/^task\//, "")}`, body: haltSentence(error) });
    } finally {
      setHalting(null);
      setConfirming(null);
    }
  };
  const row = ({ task, question }: SheetTask) => (
    <div key={task.id} className="flex flex-col">
      <TaskRow
        task={task}
        owner={owner}
        question={question}
        now={now}
        plain
        onOpen={onOpenTask === undefined ? undefined : () => onOpenTask(task.id)}
        actions={STOPPABLE.has(task.status) ? [{ id: "task.stop", label: "Stop task", icon: "power", destructive: true, run: () => setConfirming(task.id) }] : undefined}
      />
      {confirming === task.id ? (
        <div className="flex items-center justify-end gap-2 px-3 pb-1">
          <span className="mr-auto text-[12.5px] text-ink-muted">Stop this task?</span>
          <Button tone="danger" size="sm" disabled={halting === task.id} onClick={() => void stop(task.id)}>
            Stop
          </Button>
          <Button tone="quiet" size="sm" disabled={halting === task.id} onClick={() => setConfirming(null)}>
            Keep
          </Button>
        </div>
      ) : null}
    </div>
  );
  return (
    <InsetCard title="Helper tasks" count={`${shown.tasks.length} ${shown.kind}`}>
      {shown.tasks.map(row)}
    </InsetCard>
  );
}
