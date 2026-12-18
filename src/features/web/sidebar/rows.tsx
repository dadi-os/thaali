import { useState, useSyncExternalStore, type CSSProperties } from "react";
import { motion } from "motion/react";
import { getOpenTab, setOpenTab, subscribeOpenTab } from "../../../contexts/webTab";
import { nas } from "../../../shared/api";
import type { DragGhost } from "../../../shared/interaction/useDragReorder";
import { useContextActions } from "../../../shared/interaction/contextMenu";
import type { ActionList } from "../../../shared/interaction/actions";
import { REORDER } from "../../../shared/motion";
import { Tooltip } from "../../../shared/overlay/Tooltip";
import { toggleMute } from "../local/audio";
import { Icon } from "../../../shared/ui/Icon";
import { IconButton } from "../../../shared/ui/Button";
import type { NasWebTab, NasWebWorkspace } from "../../../types/nas";
import { tabHost, tabName } from "../tree";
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
        {tab.audio === undefined ? null : (
          <IconButton
            icon={tab.audio === "muted" ? "volume-off" : "volume"}
            label={tab.audio === "muted" ? `Unmute ${name}` : `Mute ${name}`}
            size={24}
            iconSize={13}
            onClick={(event) => {
              event.stopPropagation();
              void toggleMute(tab.id);
            }}
            onPointerDown={(event) => event.stopPropagation()}
          />
        )}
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

/** One agent's workspace inside the Agents folder: its mark and name, grayed because the system owns it, a row like a user's workspace. Choosing it shows its live tabs in the tab list; it has no menu, rename, colour, delete or drag. */
export function AgentWorkspaceRow({ workspace, tip, selected, onChoose }: { workspace: NasWebWorkspace; tip: TipLines; selected: boolean; onChoose: () => void }) {
  return (
    <Tooltip content={<TipBody lines={tip} />} className="block w-full">
      <button type="button" data-nav="" data-agent="" aria-current={selected ? "true" : undefined} aria-label={workspace.name} onClick={onChoose} className={`web-row ui-trans ui-hover-fill outline-none ${selected ? "hl-on" : ""}`}>
        <WorkspaceMark workspace={workspace} />
        <span className={`web-title text-[13.5px] text-ink ${selected ? "font-medium" : ""}`}>{workspace.name}</span>
      </button>
    </Tooltip>
  );
}

/**
 * One live tab of the agent workspace on show: its page's icon and title, as a user's tab reads, grayed, with nothing that changes it. It opens in the page region like any other tab. A quiet pulse on the mark says a helper is working in it; whose
 * it is, the instruction, how long since it was used and when it will close are in its tooltip. It cannot be closed, pinned, moved or dragged: it ends by itself an hour after its last use.
 */
export function AgentTabRow({ tab, tip, actions }: { tab: NasWebTab; tip: TipLines; actions: () => ActionList }) {
  const context = useContextActions(actions);
  const domain = tabName(tab);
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
