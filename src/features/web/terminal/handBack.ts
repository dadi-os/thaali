import { nas } from "../../../shared/api";
import { pushToast } from "../../../contexts/toasts";
import { logLine } from "../../../shared/lib/log";
import { createTerminalActivity, type Activity } from "./activity";
import { failureWords } from "../data/failure";

/**
 * How long Ankur may go without typing before the shell is handed back for him. Nas resumes a paused task, with no summary, after 30 minutes without input,
 * so this is shorter and the helper hears what he did first.
 */
export const IDLE_RETURN_MS = 29 * 60_000;

type Holding = { activity: Activity; timer: ReturnType<typeof setTimeout> };

/** The helper shells Ankur has typed into and not yet handed back, by task id. It outlives the tab's surface: leaving the tab does not lose what he did. */
const holding = new Map<string, Holding>();

/** Records what was typed into a helper's shell and restarts the idle timer that hands it back. */
export function noteTyped(task: string, data: string): void {
  const held = holding.get(task);
  if (held !== undefined) {
    clearTimeout(held.timer);
  }
  const activity = held?.activity ?? createTerminalActivity();
  activity.typed(data);
  const timer = setTimeout(() => {
    void handBack(task).catch((error: unknown) => {
      logLine("error", `terminal task ${task}: the idle hand back failed: ${failureWords(error)}`, "pty_handback_failed");
      pushToast({ key: `handback:${task}`, tone: "error", title: "The helper wasn’t handed its shell back", body: failureWords(error) });
    });
  }, IDLE_RETURN_MS);
  holding.set(task, { activity, timer });
}

/** Hands the helper its shell back with the summary of what was typed (nothing typed is a plain resume). Rejects with Nas's refusal and keeps the record. */
export async function handBack(task: string): Promise<void> {
  const held = holding.get(task);
  await nas.resumeTask({ kind: "terminal", id: task }, held?.activity.summary());
  if (held !== undefined) {
    clearTimeout(held.timer);
    holding.delete(task);
  }
}
