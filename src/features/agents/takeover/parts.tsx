import type { ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { FADE } from "../../../shared/motion";
import { AgentName } from "../../../shared/ui/AgentName";
import { Tooltip } from "../../../shared/overlay/Tooltip";
import { SplitButton } from "../../../shared/ui/Button";
import { Icon } from "../../../shared/ui/Icon";
import { Clamp, Truncate } from "../../../shared/ui/Truncate";
import type { TaskStatus } from "../../../types/hath";
import type { ControlState } from "./control";

/** What the modal's header and footer say about the task. */
export type TakeoverTask = {
  /** The task's address, such as `task/browser/3f2a91`. */
  task: string;
  kind: "terminal";
  /** The agent that started it. */
  owner: string;
  purpose: string;
  status: TaskStatus;
  /** The terminal id it holds; absent when it holds none. */
  resource?: string;
};

/** A task's id without its `task/` prefix. */
function shortId(task: string): string {
  return task.replace(/^task\//, "");
}

/** Whether the state is one in which Ankur holds the task, including the moment it is being handed back. */
export function isControlling(state: ControlState): boolean {
  return state === "in-control" || state === "returning";
}

/** A keyboard shortcut as the footer names it. */
function Kbd({ children }: { children: string }) {
  return <span className="rounded-[6px] border border-sage-line px-[5px] py-px font-numeric text-[11px] text-ink-muted">{children}</span>;
}

/** What the title's state dot says for a task that is doing something; idle, asleep and stopped show no dot. */
const DOT: Partial<Record<TaskStatus, { color: string; pulse: boolean; label: string }>> = {
  working: { color: "var(--sage)", pulse: true, label: "Working" },
  asking: { color: "var(--tide)", pulse: true, label: "Waiting on its agent" },
  paused: { color: "var(--ink-faint)", pulse: false, label: "Paused" },
};

export type TaskPreviewOptions = {
  state: ControlState;
  onTakeover: () => void;
  onReturn: () => void;
  /** Opens the arrow's menu from the split button's box. */
  onMenu: (anchor: DOMRect) => void;
};

/**
 * The head a task's modal gives {@link PreviewModal}: the task's kind as the mark, its id and owner behind a small state
 * dot over its purpose, and one split button. Takeover (Return while Ankur is in control) is the main half and the arrow
 * opens the Pause, Resume and Stop menu.
 */
export function taskHead(task: TakeoverTask, { state, onTakeover, onReturn, onMenu }: TaskPreviewOptions) {
  const controlling = isControlling(state);
  const busy = state === "pausing" || state === "returning";
  const dot = DOT[task.status];
  return {
    mark: <Icon name="terminal" size={16} />,
    title: (
      <>
        {dot === undefined ? null : (
          <Tooltip content={dot.label} side="bottom">
            <span role="img" aria-label={dot.label} className={`dot size-2 ${dot.pulse ? "dot-pulse" : ""}`} style={{ background: dot.color }} />
          </Tooltip>
        )}
        <Truncate text={shortId(task.task)} className="flex-none font-numeric text-ink" />
        <AgentName name={task.owner} className="flex-1 text-ink-muted" />
      </>
    ),
    subtitle: <Clamp text={task.purpose} lines={1} style={{ fontSize: 13, color: "var(--ink-muted)" }} />,
    actions: (
      <SplitButton disabled={busy} onClick={controlling ? onReturn : onTakeover} onMenu={onMenu} menuLabel="More">
        {state === "pausing" ? "Taking over…" : state === "returning" ? "Returning…" : controlling ? "Return" : "Takeover"}
      </SplitButton>
    ),
  };
}

/** The footer a terminal's modal gives {@link PreviewModal}: the shortcut that leaves or returns, and where it runs. */
export function taskFooter(resource: string | undefined, state: ControlState) {
  const controlling = isControlling(state);
  return (
    <>
      <div className="flex items-center gap-1.5">
        <Kbd>{controlling ? "⌘ ." : "Esc"}</Kbd>
        {controlling ? "Return" : "Close"}
      </div>
      <div className="flex-1" />
      {resource !== undefined ? <Truncate text={`tmux ${resource}`} className="ui-mono" /> : null}
    </>
  );
}

/** The ring that marks the pane Ankur controls; it lives inside the modal and nowhere else. */
function ControlRing({ controlling }: { controlling: boolean }) {
  return (
    <AnimatePresence>
      {controlling ? <motion.span key="ring" {...FADE} className="pointer-events-none absolute inset-0 z-[3] shadow-[inset_0_0_0_2px_var(--sage-deep)]" /> : null}
    </AnimatePresence>
  );
}

export type TakeoverTerminalProps = {
  /** Ankur controls the terminal: a ring marks the pane. */
  controlling: boolean;
  /** The pane: its output, which Ankur types into. */
  children: ReactNode;
};

/** The terminal modal's body: the pane in its dark frame. */
export function TakeoverTerminal({ controlling, children }: TakeoverTerminalProps) {
  return (
    <div className="relative flex min-h-0 flex-1 flex-col bg-[#23271f] text-[#dfe6d6]">
      {children}
      <ControlRing controlling={controlling} />
    </div>
  );
}
