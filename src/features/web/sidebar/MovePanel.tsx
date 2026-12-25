import { useEffect, useState } from "react";
import { Popover } from "../../../shared/overlay/Popover";
import { useRetained } from "../../../shared/hooks/useRetained";
import { Icon } from "../../../shared/ui/Icon";
import { Truncate } from "../../../shared/ui/Truncate";
import { failureWords } from "../data/useWebActions";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { isPendingWorkspace } from "../data/newWorkspace";
import { tabHost, workspacesOf } from "../tree";
import { dropKey } from "./drag";
import { WorkspaceMark } from "./rows";

/** The tab being moved, and the workspace it was dropped on (the panel then opens beside that workspace). */
export type MoveAsk = { tab: NasWebTab; to?: string };

/** Where the panel opens: beside the workspace a tab was dropped on, else beside the tab's own row. */
function anchorOf(ask: MoveAsk): { x: number; y: number; radius: number } {
  const row = document.querySelector(`[data-drop="${ask.to === undefined ? dropKey("tab", ask.tab.id) : dropKey("workspace", ask.to)}"]`);
  const box = row?.getBoundingClientRect();
  return box === undefined ? { x: 0, y: 0, radius: 0 } : { x: box.left, y: box.top + box.height / 2, radius: 0 };
}

/**
 * Which workspace a tab moves to, asked beside it. A tab moved to another workspace reopens there, signed out, so the cost is
 * said first, above the workspaces; choosing one moves the tab at once (a dropped tab's workspace is already chosen and
 * asks once). A refusal stays in the panel. No close button: Escape or a press outside leaves it.
 */
export function MovePanel({ tree, ask, onClose, onMove }: { tree: NasWebTree; ask: MoveAsk | null; onClose: () => void; onMove: (tab: NasWebTab, to: string) => Promise<unknown> }) {
  const shown = useRetained(ask);
  const [anchor, setAnchor] = useState({ x: 0, y: 0, radius: 0 });
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (ask !== null) {
      setAnchor(anchorOf(ask));
    }
    setPending(null);
    setError(null);
  }, [ask]);
  const tab = shown?.tab ?? null;
  const options = tab === null ? [] : workspacesOf(tree).filter((workspace) => workspace.id !== tab.workspace_id && !isPendingWorkspace(workspace.id) && (shown?.to === undefined || workspace.id === shown.to));
  const move = async (to: string) => {
    if (tab === null || pending !== null) return;
    setPending(to);
    setError(null);
    try {
      await onMove(tab, to);
      onClose();
    } catch (failure) {
      setError(failureWords(failure));
      setPending(null);
    }
  };
  return (
    <Popover open={ask !== null} anchor={anchor} onClose={() => pending === null && onClose()} widthPx={300} reserveRoom={false} aria-label="Move to a workspace">
      <div className="flex min-h-0 flex-1 flex-col gap-2 p-2.5">
        <div className="flex items-start gap-2 px-1.5 pt-0.5 text-[12.5px] leading-[18px] text-ink-muted">
          <Icon name="alert" size={14} style={{ marginTop: 2, flex: "none" }} />
          <span>{tab === null ? "" : `It reopens there signed out of ${tabHost(tab)}, without its form data or back history.`}</span>
        </div>
        <div className="scroll flex max-h-[260px] flex-col gap-0.5" role="menu" aria-label="Workspaces">
          {options.map((option) => (
            <button
              key={option.id}
              type="button"
              role="menuitem"
              autoFocus={option === options[0]}
              disabled={pending !== null}
              onClick={() => void move(option.id)}
              className="menu-item ui-trans ui-hover-fill text-left"
            >
              <WorkspaceMark workspace={option} size={22} />
              <Truncate text={shown?.to === undefined ? option.name : `Move to ${option.name}`} className="min-w-0 flex-1" />
              {pending === option.id ? <span className="text-[12px] text-ink-muted">Moving…</span> : null}
            </button>
          ))}
        </div>
        {error === null ? null : (
          <span role="alert" data-selectable className="px-1.5 text-[13px] leading-[18px] text-error [overflow-wrap:anywhere]">
            {error}
          </span>
        )}
      </div>
    </Popover>
  );
}
