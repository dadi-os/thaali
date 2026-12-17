import { motion } from "motion/react";
import type { AgentTask } from "../../../types/hath";
import type { ActionList } from "../../interaction/actions";
import { useContextActions } from "../../interaction/contextMenu";
import { formatClock, formatRelative } from "../../lib/ux/time";
import { RISE } from "../../motion";
import { Icon } from "../../ui/Icon";
import { Clamp, Truncate } from "../../ui/Truncate";
import { useOpenTask } from "../../../features/agents/takeover/openTask";
import { taskActions } from "./actions";
import { TaskStatus } from "./TaskStatus";

export type TaskRowProps = {
  task: AgentTask;
  /** The owning agent's id; it names the row on the System page and who a waiting task asked. */
  owner?: string;
  /** Show the owner in the row, for lists that mix agents. */
  showOwner?: boolean;
  /** The helper's own words when it is waiting on its agent. */
  question?: string;
  now?: number;
  /** For popovers: the row is titled by what it is (Browser, Terminal) rather than its address, and its status is plain type with a dot. */
  plain?: boolean;
  /** More actions for the row's right-click menu, after the task's own (the agent sheet adds Stop task). */
  actions?: ActionList;
  /** Opens the task's live view: a browser run's tab in the page region, a terminal's modal. A popover passes one that closes itself first. */
  onOpen?: () => void;
};

/** A helper task's id without its `task/` prefix. */
function shortId(id: string): string {
  return id.replace(/^task\//, "");
}

/**
 * The one row for a helper task, shared by the agent sheet and the System page: its id, owner, status and age,
 * what it is for and where it is now. A click opens the task's live view at once; a task that is asleep has none, so its
 * row is inert (no pointer, no hover, `aria-disabled`) and says when it fell asleep. A task waiting on its agent shows the question it asked, never as a request to Ankur. A
 * task its owner is driving has the `paused` status. Right-click offers the task's actions.
 */
export function TaskRow({ task, owner, showOwner = false, question, now = Date.now(), plain = false, actions, onOpen }: TaskRowProps) {
  const waiting = task.status === "asking";
  const asleep = task.status === "asleep";
  const openTask = useOpenTask();
  const open = onOpen ?? (() => openTask(task.id));
  const context = useContextActions(() => [...taskActions({ id: task.id, live: !asleep, onOpen: open }), ...(actions === undefined || actions.length === 0 ? [] : ["separator" as const, ...actions])]);
  return (
    <motion.div {...RISE} {...context} className={`overflow-hidden rounded-[14px] border ${waiting ? "border-tide-line bg-tide-wash" : "border-transparent"}`}>
      <button
        type="button"
        className={`flex w-full flex-col gap-1.5 rounded-xl px-3 py-2.5 text-left ${asleep ? "cursor-default" : "ui-trans ui-hover-fill"}`}
        aria-disabled={asleep ? true : undefined}
        onClick={asleep ? undefined : open}
      >
        <div className="flex items-center gap-2">
          <span className={`flex ${waiting ? "text-tide-ink" : "text-ink-muted"}`}>
            <Icon name={task.kind === "browser" ? "browser" : "terminal"} size={15} />
          </span>
          <Truncate text={plain ? (task.kind === "browser" ? "Browser" : "Terminal") : shortId(task.id)} className={`min-w-0 flex-1 text-[13px] text-ink ${plain ? "font-medium" : "font-numeric"}`} />
          {showOwner && owner ? <Truncate text={owner} className="max-w-[40%] flex-[0_1_auto] text-[13px] text-ink-muted" /> : null}
          <TaskStatus status={task.status} lastActivity={task.last_activity} now={now} plain={plain} />
        </div>
        <div className="pl-[23px]">
          <Clamp text={task.purpose} lines={2} style={{ fontSize: 14, lineHeight: "19px" }} />
        </div>
        {asleep ? (
          <div className="pl-[23px]">
            <Truncate text={`Asleep since ${formatClock(task.last_activity)} · wakes on the next steer`} className="text-[12px] text-ink-muted" />
          </div>
        ) : task.current ? (
          <div className="pl-[23px]">
            <Truncate text={task.current} className="ui-mono" />
          </div>
        ) : null}
      </button>
      {waiting ? (
        <div className="mt-0 mr-2.5 mb-2.5 ml-[35px] flex flex-col gap-1.5 rounded-[12px] border border-tide-line bg-bone px-3 py-2.5">
          <span className="ui-label text-tide-ink">{`Asked ${owner ?? "its agent"}`}</span>
          <span data-selectable className="text-[14px] leading-[19px]">{question || task.current}</span>
          <Truncate text={formatRelative(task.last_activity, now)} className="ui-mono" />
        </div>
      ) : null}
    </motion.div>
  );
}
