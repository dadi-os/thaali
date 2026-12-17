import { useState, useSyncExternalStore, type CSSProperties } from "react";
import { motion } from "motion/react";
import { getOpenTab, setOpenTab, subscribeOpenTab } from "../../../contexts/webTab";
import { nas } from "../../../shared/api";
import type { DragGhost } from "../../../shared/interaction/useDragReorder";
import { useContextActions } from "../../../shared/interaction/contextMenu";
import type { ActionList } from "../../../shared/interaction/actions";
import { REORDER } from "../../../shared/motion";
import { Tooltip } from "../../../shared/overlay/Tooltip";
import { Icon } from "../../../shared/ui/Icon";
import { IconButton } from "../../../shared/ui/Button";
import type { NasWebTab, NasWebWorkspace } from "../../../types/nas";
import { tabDomain, tabHost, tabName } from "../tree";
import type { TipLines } from "../tips";
import { glyphOf, tintOf } from "../workspaceLook";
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

/** The id of the tab open in the page region, so its row can be raised. */
function useOpenTabId(): string | null {
  return useSyncExternalStore(subscribeOpenTab, getOpenTab);
}

/** A tooltip's lines as its content: the name first and stronger, the rest quieter. */
export function TipBody({ lines }: { lines: TipLines }) {
  return (
    <span className="flex max-w-[260px] flex-col gap-0.5 text-left">
      {lines.map((line, at) => (
        <span key={`${at}:${line}`} className={`[overflow-wrap:anywhere] ${at === 0 ? "font-medium" : "opacity-80"}`}>
          {line}
        </span>
      ))}
    </span>
  );
}

/**
 * A page's mark: its icon as Nas serves it (never fetched from the site), over a placeholder, the first letter of its host, that shows while the icon loads and stays when
 * it is absent or fails. A crashed tab shows a warning in its place, and a frozen one its icon dimmed.
 */
export function TabMark({ tab, size = 16 }: { tab: NasWebTab; size?: number }) {
  const [failed, setFailed] = useState<string | null>(null);
  const frozen = tab.state === "frozen";
  if (tab.state === "crashed") {
    return <Icon name="alert" size={size} style={{ color: "var(--error)" }} />;
  }
  const host = tab.url === "" || tab.url === "about:blank" ? "" : tabHost(tab);
  return (
    <span className="web-mark" style={{ width: size, height: size, opacity: frozen ? 0.5 : 1 }} aria-hidden>
      <span className="web-mark-ph" style={{ fontSize: Math.round(size * 0.62) }}>
        {host === "" ? <Icon name="globe" size={size - 2} /> : [...host.replace(/^www\./, "")][0]?.toUpperCase()}
      </span>
      {tab.favicon_url === undefined || failed === tab.favicon_url ? null : <img src={nas.web.faviconUrl(tab.favicon_url)} alt="" draggable={false} onError={() => setFailed(tab.favicon_url ?? null)} />}
    </span>
  );
}

/** What a tab row's mark does while the tab is busy: it breathes while the page loads or the tab wakes. */
const busy = (tab: NasWebTab) => tab.loading || tab.state === "waking";

/**
 * One tab of the chosen workspace: an icon and a title. A click or Enter opens it in the page region; its close control, address and the rest are on hover, in its tooltip and its menu. Draggable to reorder, pin, favorite, or onto a workspace.
 */
export function TabRow({ tab, tip, actions, drag, onClose, onNudge }: { tab: NasWebTab; tip: TipLines; actions: () => ActionList; drag: RowDrag; onClose: () => void; onNudge: Nudge }) {
  const context = useContextActions(actions);
  const name = tabName(tab);
  const open = useOpenTabId() === tab.id;
  const toggle = () => setOpenTab(open ? null : tab.id);
  return (
    <Tooltip content={<TipBody lines={tip} />} className="block w-full">
      <motion.div
        {...REORDER}
        role="listitem"
        tabIndex={0}
        aria-label={name}
        aria-current={open ? "true" : undefined}
        data-nav=""
        data-open={open ? "" : undefined}
        className="web-row ui-trans ui-hover-fill outline-none"
        onClick={() => !drag.wasDragged() && toggle()}
        onKeyDown={(event) => {
          nudgeOnKey(onNudge)(event);
          if (event.key === "Enter" && event.target === event.currentTarget) {
            toggle();
          }
        }}
        {...dragAttrs(drag, "tab", tab.id, name)}
        {...context}
      >
        <span className={`flex flex-none items-center justify-center ${busy(tab) ? "dot-pulse" : ""}`}>
          <TabMark tab={tab} />
        </span>
        <span className={`web-title text-[13.5px] ${tab.state === "frozen" ? "text-ink-muted" : "text-ink"} ${open ? "font-medium" : ""}`}>{name}</span>
        <IconButton icon="close" label={`Close ${name}`} size={24} iconSize={12} className="web-close" onClick={(event) => { event.stopPropagation(); onClose(); }} onPointerDown={(event) => event.stopPropagation()} />
      </motion.div>
    </Tooltip>
  );
}

/** One favorite: an icon tile of one size, with its title and workspace in the tooltip. Opening it does not change the workspace the sidebar shows. Draggable along the row and back into the lists. */
export function FavoriteTile({ tab, tip, actions, drag, onNudge }: { tab: NasWebTab; tip: TipLines; actions: () => ActionList; drag: RowDrag; onNudge: Nudge }) {
  const context = useContextActions(actions);
  const name = tabName(tab);
  const open = useOpenTabId() === tab.id;
  return (
    <Tooltip content={<TipBody lines={tip} />} className="block w-full">
      <motion.div
        {...REORDER}
        role="listitem"
        tabIndex={0}
        aria-label={name}
        aria-current={open ? "true" : undefined}
        data-nav=""
        data-tile=""
        data-open={open ? "" : undefined}
        className="web-tile ui-trans w-full outline-none focus-visible:outline-2 focus-visible:outline-sage-line"
        onClick={() => !drag.wasDragged() && setOpenTab(open ? null : tab.id)}
        onKeyDown={(event) => {
          nudgeOnKey(onNudge)(event);
          if (event.key === "Enter" && event.target === event.currentTarget) {
            setOpenTab(open ? null : tab.id);
          }
        }}
        {...dragAttrs(drag, "tab", tab.id, name)}
        {...context}
      >
        <span className={busy(tab) ? "dot-pulse" : undefined}>
          <TabMark tab={tab} size={20} />
        </span>
      </motion.div>
    </Tooltip>
  );
}

/** A workspace's mark: its icon (an emoji, or a glyph of Thaali's set) or the first letter of its name on a soft square in its own tint. */
export function WorkspaceMark({ workspace, size = 22 }: { workspace: NasWebWorkspace; size?: number }) {
  const glyph = glyphOf(workspace.icon ?? (workspace.owner === undefined ? undefined : "bot"), workspace.name);
  const tint = tintOf(workspace.color);
  return (
    <span className="web-ws-mark" style={{ width: size, height: size, fontSize: Math.round(size * 0.52), ...(tint === null ? {} : ({ "--web-ws": tint } as CSSProperties)) }} aria-hidden>
      {glyph.kind === "icon" ? <Icon name={glyph.name} size={Math.round(size * 0.68)} /> : glyph.text}
    </span>
  );
}

/** One workspace: an icon and a name. Choosing it shows its tabs. Draggable to another place; it takes a dropped tab (which reopens there). */
export function WorkspaceRow({ workspace, tip, selected, actions, drag, onChoose, onNudge }: { workspace: NasWebWorkspace; tip: TipLines; selected: boolean; actions: () => ActionList; drag: RowDrag; onChoose: () => void; onNudge: Nudge }) {
  const context = useContextActions(actions);
  return (
    <motion.div {...REORDER} className="relative">
      <Tooltip content={<TipBody lines={tip} />} className="block w-full">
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
          <WorkspaceMark workspace={workspace} />
          <span className={`web-title text-[13.5px] text-ink ${selected ? "font-medium" : ""}`}>{workspace.name}</span>
        </button>
      </Tooltip>
    </motion.div>
  );
}

/**
 * The Agents folder: the last row of the workspaces list, grayed because the system owns it. It has no menu, rename, colour or delete; it only opens in place to the agents' live
 * tabs (Enter, Space or a click toggles it; Right opens and Left closes it from the keyboard), and its tooltip says what is in it.
 */
export function AgentsFolder({ open, tip, onToggle, children }: { open: boolean; tip: TipLines; onToggle: () => void; children: React.ReactNode }) {
  return (
    <div role="group" aria-label="Agents" className="flex flex-none flex-col">
      <Tooltip content={<TipBody lines={tip} />} className="block w-full">
        <button
          type="button"
          data-nav=""
          data-agent=""
          aria-expanded={open}
          onClick={onToggle}
          onKeyDown={(event) => {
            if ((event.key === "ArrowRight" && !open) || (event.key === "ArrowLeft" && open)) {
              event.preventDefault();
              onToggle();
            }
          }}
          className="web-row ui-trans ui-hover-fill outline-none"
        >
          <span className="flex size-[22px] flex-none items-center justify-center">
            <Icon name="folder" size={16} />
          </span>
          <span className="web-title text-[13.5px] text-ink">Agents</span>
          <span className="flex flex-none text-ink-faint ui-trans" style={{ transform: open ? "rotate(90deg)" : undefined }} aria-hidden>
            <Icon name="chevron" size={13} />
          </span>
        </button>
      </Tooltip>
      {open ? <div className="flex flex-col pb-1">{children}</div> : null}
    </div>
  );
}

/** An agent's name over its tabs inside the Agents folder: quiet type with the agent's mark, not a row; the workspace it names cannot be chosen, changed or dragged, because it is the agent's. */
export function AgentGroupHeading({ workspace }: { workspace: NasWebWorkspace }) {
  return (
    <div role="presentation" data-agent="" className="flex h-7 flex-none items-center gap-2 pt-1 pr-3 pl-5">
      <WorkspaceMark workspace={workspace} size={16} />
      <span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-ink-muted">{workspace.name}</span>
    </div>
  );
}

/**
 * One live tab of an agent, in the Agents folder: its page's icon and its domain, grayed, and nothing else. It opens in the page region like any other tab. A quiet pulse on the mark says a helper is working in it; whose
 * it is, the instruction, how long since it was used and when it will close are in its tooltip. It cannot be closed, pinned, moved or dragged: it ends by itself an hour after its last use.
 */
export function AgentTabRow({ tab, tip, actions }: { tab: NasWebTab; tip: TipLines; actions: () => ActionList }) {
  const context = useContextActions(actions);
  const domain = tabDomain(tab);
  const open = useOpenTabId() === tab.id;
  const toggle = () => setOpenTab(open ? null : tab.id);
  return (
    <Tooltip content={<TipBody lines={tip} />} className="block w-full">
      <motion.div
        {...REORDER}
        role="listitem"
        tabIndex={0}
        aria-label={domain}
        aria-current={open ? "true" : undefined}
        data-nav=""
        data-open={open ? "" : undefined}
        data-agent=""
        data-working={tab.driving === undefined ? undefined : ""}
        className="web-row ui-trans ui-hover-fill outline-none"
        onClick={toggle}
        onKeyDown={(event) => {
          if (event.key === "Enter" && event.target === event.currentTarget) {
            toggle();
          }
        }}
        {...context}
      >
        <span className={`flex flex-none items-center justify-center ${tab.driving !== undefined ? "dot-pulse" : ""}`}>
          <TabMark tab={tab} />
        </span>
        <span className={`web-title text-[13.5px] text-ink ${open ? "font-medium" : ""}`}>{domain}</span>
      </motion.div>
    </Tooltip>
  );
}
