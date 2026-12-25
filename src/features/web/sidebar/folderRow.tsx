import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { motion } from "motion/react";
import { focusApp } from "../../../shared/desktop/browser";
import { useContextActions } from "../../../shared/interaction/contextMenu";
import type { ActionList } from "../../../shared/interaction/actions";
import { ROW } from "../../../shared/motion";
import { Expandable } from "../../../shared/ui/Expandable";
import type { NasWebFolder } from "../../../types/nas";
import { onPageDown } from "../local/store";
import { dragAttrs, type Nudge, type RowDrag } from "./rows";

/** Props of {@link FolderRow}. */
export type FolderRowProps = {
  folder: NasWebFolder;
  /** How many tabs the folder holds, shown quietly at the row's end; nothing when it is empty. */
  count: number;
  open: boolean;
  /** The tab open in the page region is inside this closed folder: the row is marked as the place it is. */
  holdsOpenTab: boolean;
  /** The name is being edited in place. */
  renaming: boolean;
  actions: () => ActionList;
  drag: RowDrag;
  onToggle: () => void;
  /** The name was settled with Enter or by leaving the field; `null` when it was cancelled. */
  onName: (name: string | null) => void;
  onRename: () => void;
  onNudge: Nudge;
  /** The folder's tabs, drawn under it while it is open. */
  children: ReactNode;
};

/** The folder's name as a field, selected so typing replaces it. Enter or leaving it keeps what was typed, Escape keeps the old name; it takes the keyboard the way the new workspace's field does. */
function FolderName({ name, onName }: { name: string; onName: (name: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const settled = useRef(false);
  const settle = (value: string | null) => {
    if (!settled.current) {
      settled.current = true;
      onName(value);
    }
  };
  useEffect(() => {
    let current = true;
    const leave = () => settle(input.current?.value ?? null);
    window.addEventListener("blur", leave);
    const stop = onPageDown(leave);
    void focusApp()
      .catch(() => undefined)
      .then(() =>
        requestAnimationFrame(() => {
          if (current) {
            input.current?.focus();
            input.current?.select();
          }
        }),
      );
    return () => {
      current = false;
      window.removeEventListener("blur", leave);
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <input
      ref={input}
      type="text"
      defaultValue={name}
      autoComplete="off"
      spellCheck={false}
      maxLength={80}
      aria-label="Folder name"
      onClick={(event) => event.stopPropagation()}
      onBlur={(event) => settle(event.currentTarget.value)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") {
          event.preventDefault();
          settle(event.currentTarget.value);
        } else if (event.key === "Escape") {
          event.preventDefault();
          settle(null);
        }
      }}
      className="pointer-events-auto relative z-10 -mx-1 min-w-0 flex-1 rounded-[6px] bg-[var(--hl-press)] px-1 text-[13.5px] font-medium text-ink outline-none"
      data-selectable
    />
  );
}

/**
 * One folder of the workspace on show: the shared folder row (its glyph closed or open and no chevron, the name, how many tabs it holds) with its tabs under a connector while it is open. Click, Enter or
 * Right and Left open and close it; F2 renames it in place; Alt with Up or Down moves it; a right-click or long press opens its menu. It takes a dragged tab (at its end) and is itself dragged to reorder.
 */
export function FolderRow({ folder, count, open, holdsOpenTab, renaming, actions, drag, onToggle, onName, onRename, onNudge, children }: FolderRowProps) {
  const context = useContextActions(actions);
  const { onPointerDown, ...attrs } = dragAttrs(drag, "folder", folder.id, folder.name);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (renaming) {
      return;
    }
    if (event.key === "F2") {
      event.preventDefault();
      onRename();
    } else if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      onNudge(event.key === "ArrowUp" ? -1 : 1);
    }
  };
  return (
    <motion.div {...ROW}>
      <Expandable
        look="folder"
        dense
        chevron={false}
        title={renaming ? <FolderName name={folder.name} onName={onName} /> : <span dir="auto">{folder.name}</span>}
        trailing={count === 0 ? undefined : count}
        open={open}
        selected={holdsOpenTab && !open}
        hot={drag.markOf("folder", folder.id).hot === true}
        onToggle={() => !drag.wasDragged() && onToggle()}
        rowProps={{ ...attrs, ...context, onPointerDown, onKeyDown, "data-folder": folder.id }}
      >
        {children}
      </Expandable>
    </motion.div>
  );
}
