import { copyText } from "../../shared/desktop/clipboard";
import type { ActionList } from "../../shared/interaction/actions";
import { openAgent } from "../../contexts/chat";
import type { AgentRecord, Reminder } from "../../types/hath";

/** What a reminder's actions need from its row. */
export type ReminderActionDeps = {
  /** Open the row already asking to cancel. */
  onCancel: () => void;
};

/** The actions on a reminder row, declared once for its right-click menu: copy its note, cancel it (stop repeating, for a repeating one). */
export function reminderActions(reminder: Reminder, deps: ReminderActionDeps): ActionList {
  return [
    { id: "reminder.copy-note", label: "Copy note", icon: "copy", run: () => copyText(reminder.note) },
    "separator",
    { id: "reminder.cancel", label: reminder.recurrence === null ? "Cancel reminder" : "Stop repeating", icon: "trash", destructive: true, run: deps.onCancel },
  ];
}

/** The actions on an agent, declared once for its right-click menu on a graph node and a list row: open its thread, copy its name or id. */
export function agentActions(agent: AgentRecord): ActionList {
  return [
    { id: "agent.thread", label: "Open thread", icon: "chevron", run: () => openAgent(agent.id) },
    "separator",
    { id: "agent.copy-name", label: "Copy name", icon: "copy", run: () => copyText(agent.name) },
    { id: "agent.copy-id", label: "Copy id", icon: "copy", run: () => copyText(agent.id) },
  ];
}
