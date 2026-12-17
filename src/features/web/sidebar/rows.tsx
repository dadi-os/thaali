import { setOpenTab } from "../../../contexts/webTab";
import { type ReactNode } from "react";
import { motion } from "motion/react";
import type { DragGhost } from "../../../shared/interaction/useDragReorder";
import { useContextActions } from "../../../shared/interaction/contextMenu";
import type { ActionList } from "../../../shared/interaction/actions";
import { STATUS_DOT, STATUS_WORD } from "../../../shared/components/Task/TaskStatus";
import { REORDER } from "../../../shared/motion";
import { Tooltip } from "../../../shared/overlay/Tooltip";
import { Caret } from "../../../shared/ui/Caret";
import { Icon } from "../../../shared/ui/Icon";
import { IconButton } from "../../../shared/ui/Button";
import { Truncate } from "../../../shared/ui/Truncate";
import type { NasWebGroup, NasWebTab, NasWebWorkspace } from "../../../types/nas";
import { expiryOf, leftWords, tabName } from "../tree";
import { dropKey, type DropKind, type DropTarget, type RowMark } from "./drag";

/** What a row needs of the drag in progress. */
export type RowDrag = {
  ghost: DragGhost<DropTarget> | null;
  onPointerDown: (event: React.PointerEvent<HTMLElement>, id: string, label: string) => void;
  /** The mark this row gets from the drag, or none. */
  markOf: (kind: DropKind, id: string) => RowMark;
  wasDragged: () => boolean;
};

/** Moves a row one place up (-1) or down (1) from the keyboard. */
export type Nudge = (delta: -1 | 1) => void;

/** Alt with an arrow key nudges the focused row; the keyboard path beside every drag. */
const nudgeOnKey = (nudge: Nudge) => (event: React.KeyboardEvent<HTMLElement>) => {
  if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown") && event.target === event.currentTarget) {
    event.preventDefault();
    nudge(event.key === "ArrowUp" ? -1 : 1);
  }
};

const dragAttrs = (drag: RowDrag, kind: DropKind, id: string, label: string) => ({
  "data-drop": dropKey(kind, id),
  "data-edge": drag.markOf(kind, id).edge,
  "data-hot": drag.markOf(kind, id).hot === true ? "" : undefined,
  "data-lifted": drag.ghost?.id === dropKey(kind, id) ? "" : undefined,
  onPointerDown: (event: React.PointerEvent<HTMLElement>) => drag.onPointerDown(event, dropKey(kind, id), label),
});

/** A page's mark: its favicon, or a globe while it has none (or none loads); a frozen, waking or crashed tab says so in the mark itself. */
export function TabMark({ tab, size = 18 }: { tab: NasWebTab; size?: number }) {
  const state = tab.state;
  if (state === "crashed") {
    return <Icon name="alert" size={size - 2} style={{ color: "var(--error)" }} />;
  }
  if (tab.favicon_url !== undefined && state !== "frozen") {
    return <img src={tab.favicon_url} alt="" width={size - 2} height={size - 2} draggable={false} className="flex-none rounded-[4px]" />;
  }
  return <Icon name={state === "frozen" ? "snow" : "globe"} size={size - 2} style={{ color: "var(--ink-muted)" }} />;
}

/** The calm word at a tab row's end: the task working in it, or how long it has left when that is under an hour, or nothing. */
function Aside({ tab, now }: { tab: NasWebTab; now: number }) {
  const task = tab.attached[0];
  if (task !== undefined) {
    return (
      <span className="web-aside flex flex-none items-center gap-1.5 text-[12px] text-ink-muted">
        <span className={`size-1.5 rounded-full ${STATUS_DOT[task.status]} ${task.status === "working" ? "dot-pulse" : ""}`} />
        {STATUS_WORD[task.status]}
      </span>
    );
  }
  const expiry = expiryOf(tab, now);
  if (expiry.kind === "none") {
    return tab.state === "waking" ? <span className="web-aside flex-none text-[12px] text-ink-muted">waking</span> : null;
  }
  return <span className="web-aside flex-none text-[12px] text-[var(--due-ink)] tabular-nums">{expiry.kind === "soon" ? `${leftWords(expiry.msLeft)} left` : "closing"}</span>;
}

/** What a tab row's tooltip says beyond its title: where it is, how long it keeps, and why it is not live. */
function tabTip(tab: NasWebTab, now: number): ReactNode {
  const parts = [tab.url];
  if (!tab.pinned && tab.expires_at !== undefined) {
    const left = Date.parse(tab.expires_at) - now;
    parts.push(left > 0 ? `Closes in ${leftWords(left)} unless you pin it` : "Closing now");
  }
  if (tab.state === "frozen") parts.push("Frozen to save memory; opening it wakes it");
  if (tab.state === "crashed") parts.push("Its page crashed");
  return (
    <span className="flex max-w-[260px] flex-col gap-0.5 text-left">
      {parts.map((part) => (
        <span key={part} className="[overflow-wrap:anywhere]">
          {part}
        </span>
      ))}
    </span>
  );
}

/** One tab of the chosen workspace; a click or Enter opens it in the browser modal. Draggable (to reorder, pin, unpin, or onto a workspace), with its menu on right click and a close control on hover. */
export function TabRow({ tab, now, actions, drag, onClose, onNudge }: { tab: NasWebTab; now: number; actions: () => ActionList; drag: RowDrag; onClose: () => void; onNudge: Nudge }) {
  const context = useContextActions(actions);
  const name = tabName(tab);
  return (
    <Tooltip content={tabTip(tab, now)} className="block w-full">
      <motion.div
        {...REORDER}
        role="listitem"
        tabIndex={0}
        aria-label={name}
        data-nav=""
        className={`web-row ui-trans ui-hover-fill outline-none ${tab.loading ? "tab-loading" : ""}`}
        onClick={() => !drag.wasDragged() && setOpenTab(tab.id)}
        onKeyDown={(event) => {
          nudgeOnKey(onNudge)(event);
          if (event.key === "Enter" && event.target === event.currentTarget) {
            setOpenTab(tab.id);
          }
        }}
        {...dragAttrs(drag, "tab", tab.id, name)}
        {...context}
      >
        <span className={`flex size-[18px] flex-none items-center justify-center ${tab.state === "waking" || tab.loading ? "dot-pulse" : ""}`}>
          <TabMark tab={tab} />
        </span>
        <Truncate text={name} className={`min-w-0 flex-1 text-[14px] ${tab.state === "frozen" ? "text-ink-muted" : "text-ink"}`} />
        <Aside tab={tab} now={now} />
        <IconButton icon="close" label={`Close ${name}`} size={28} iconSize={13} className="web-close" onClick={(event) => { event.stopPropagation(); onClose(); }} onPointerDown={(event) => event.stopPropagation()} />
      </motion.div>
    </Tooltip>
  );
}

/** A workspace's mark: its first letter on a soft tile, the same for every workspace. */
export function WorkspaceMark({ name, size = 24 }: { name: string; size?: number }) {
  return (
    <span className="flex flex-none items-center justify-center rounded-[8px] bg-sage-fill text-[12px] font-semibold text-sage-text" style={{ width: size, height: size }} aria-hidden>
      {[...name.trim()][0]?.toUpperCase() ?? "?"}
    </span>
  );
}

/** One workspace: choosing it shows its tabs. Draggable to another place or group; it takes a dropped tab (which reopens there). */
export function WorkspaceRow({ workspace, tabs, selected, actions, drag, onChoose, onNudge }: { workspace: NasWebWorkspace; tabs: number; selected: boolean; actions: () => ActionList; drag: RowDrag; onChoose: () => void; onNudge: Nudge }) {
  const context = useContextActions(actions);
  return (
    <motion.div {...REORDER} className="relative">
      <button
        type="button"
        data-nav=""
        aria-current={selected ? "true" : undefined}
        aria-label={workspace.name}
        onClick={() => !drag.wasDragged() && onChoose()}
        onKeyDown={nudgeOnKey(onNudge)}
        className={`web-row ui-trans ui-hover-fill outline-none ${selected ? "hl-on" : ""}`}
        {...dragAttrs(drag, "workspace", workspace.id, workspace.name)}
        {...context}
      >
        <WorkspaceMark name={workspace.name} />
        <Truncate text={workspace.name} className={`min-w-0 flex-1 text-[14px] ${selected ? "font-semibold" : "font-medium"} text-ink`} />
        {tabs === 0 ? null : <span className="flex-none text-[12px] text-ink-muted tabular-nums">{tabs}</span>}
      </button>
    </motion.div>
  );
}

/** A group's header: caret, folder and name. Draggable to reorder the groups; it takes a dropped workspace. */
export function GroupRow({ group, open, count, actions, drag, onToggle, onNudge }: { group: NasWebGroup; open: boolean; count: number; actions: () => ActionList; drag: RowDrag; onToggle: (to?: boolean) => void; onNudge: Nudge }) {
  const context = useContextActions(actions);
  return (
    <motion.div {...REORDER}>
      <button
        type="button"
        data-nav=""
        data-group={group.id}
        aria-expanded={open}
        aria-label={group.name}
        onClick={() => !drag.wasDragged() && onToggle()}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            onToggle(event.key === "ArrowRight");
          } else {
            nudgeOnKey(onNudge)(event);
          }
        }}
        className="web-row ui-trans ui-hover-fill outline-none"
        {...dragAttrs(drag, "group", group.id, group.name)}
        {...context}
      >
        <span className="flex size-5 flex-none items-center justify-center text-ink-muted">
          <Caret points={open ? "down" : "right"} line="folder" />
        </span>
        <Icon name={open ? "folderOpen" : "folder"} size={16} style={{ color: open ? "var(--sage-text)" : "var(--ink-muted)" }} />
        <Truncate text={group.name} className="min-w-0 flex-1 text-[14px] font-semibold text-ink" />
        <span className="flex-none text-[12px] text-ink-muted tabular-nums">{count}</span>
      </button>
    </motion.div>
  );
}
