import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { motion } from "motion/react";
import { canUndo, subscribeUndo, takeBack, type Undoable } from "../../contexts/undo";
import { HINT } from "../motion";
import { Icon, type IconName } from "./Icon";

/** How long the row stays, in ms, while the pointer is not on it. */
export const UNDO_ROW_MS = 6_000;

/** Props of {@link UndoRow}. */
export type UndoRowProps = {
  /** The undo it offers, as recorded with `recordUndo`; once it is taken back (here or by Cmd-Z) or dropped, the row goes. */
  entry: Undoable;
  /** What happened, in a few words: "Moved notes.md to the trash". */
  text: string;
  icon?: IconName;
  /** The row has gone: its time ran out, or there is nothing left to undo. */
  onGone: () => void;
};

/**
 * A quiet line where something was just removed: what happened and an Undo, with a hairline that drains as its time runs out
 * (it holds while the pointer is on it, and leaves at once when Cmd-Z has taken the thing back). It is the success's only trace: no toast.
 */
export function UndoRow({ entry, text, icon = "trash", onGone }: UndoRowProps) {
  const held = useSyncExternalStore(subscribeUndo, () => canUndo(entry));
  const [resting, setResting] = useState(false);
  const gone = useRef(onGone);
  gone.current = onGone;
  useEffect(() => {
    if (!held) {
      gone.current();
    }
  }, [held]);
  useEffect(() => {
    if (resting) {
      return undefined;
    }
    const timer = setTimeout(() => gone.current(), UNDO_ROW_MS);
    return () => clearTimeout(timer);
  }, [resting]);
  return (
    <motion.div
      {...HINT}
      role="status"
      data-undo-row=""
      onPointerEnter={() => setResting(true)}
      onPointerLeave={() => setResting(false)}
      onFocus={() => setResting(true)}
      onBlur={() => setResting(false)}
      className="relative flex h-full min-w-0 items-center gap-2 overflow-hidden rounded-[8px] bg-[var(--sage-faint)] pr-1 pl-1 text-[13px] text-ink-muted"
    >
      <span className="flex w-4 flex-none justify-center"><Icon name={icon} size={14} /></span>
      <span className="min-w-0 flex-1 truncate" title={text}>{text}</span>
      <button type="button" onClick={() => void takeBack(entry)} className="ui-trans ui-hover-fill flex-none rounded-[6px] px-2 py-0.5 text-[12.5px] font-semibold text-sage-text outline-none">
        Undo
      </button>
      <span aria-hidden className="undo-drain absolute inset-x-2 bottom-0 h-px origin-left bg-[var(--sage-line)]" data-resting={resting ? "" : undefined} key={resting ? "rest" : "run"} />
    </motion.div>
  );
}
