import { helperOf, isWorking } from "../terminal/helper";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useMountFlash } from "../../../shared/diagnostics/flash";
import { getOpenTab, setOpenTab, subscribeOpenTab } from "../../../contexts/webTab";
import { nas } from "../../../shared/api";
import type { DragGhost } from "../../../shared/interaction/useDragReorder";
import { useContextActions } from "../../../shared/interaction/contextMenu";
import type { ActionList } from "../../../shared/interaction/actions";
import { DOT, ROW } from "../../../shared/motion";
import { Tooltip } from "../../../shared/overlay/Tooltip";
import { toggleMute } from "../local/audio";
import { Icon, type IconName } from "../../../shared/ui/Icon";
import { IconButton } from "../../../shared/ui/Button";
import type { NasWebTab, NasWebTabKind, NasWebWorkspace } from "../../../types/nas";
import { homeOf, isAway, type Here } from "../pin";
import { places } from "../file/places";
import { tabName } from "../tree";
import type { TipLines } from "../tips";
import { dropKey, type DropKind, type DropTarget, type RowMark } from "./drag";
import { useDarkGlyph } from "./iconTone";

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
export const nudgeOnKey = (nudge: Nudge) => (event: React.KeyboardEvent<HTMLElement>) => {
  if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown") && event.target === event.currentTarget) {
    event.preventDefault();
    nudge(event.key === "ArrowUp" ? -1 : 1);
  }
};

export const dragAttrs = (drag: RowDrag, kind: DropKind, id: string, label: string) => ({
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

/** The glyph that names a kind of tab: the same browser and terminal glyphs the status pill and agent rows use, and the shared set's for the rest. */
const KIND_GLYPH = { web: "browser", file: "doc", terminal: "terminal", session: "pulse", unsupported: "alert" } as const satisfies Record<NasWebTabKind, IconName>;

/**
 * A tab's mark, which says what kind of tab it is: the browser glyph for a page, the file, terminal and session glyphs for the rest. A page whose icon Nas serves shows that icon in its place once it
 * has loaded (never fetched from the site); the glyph stays while the icon loads, when it is absent or fails, and for a tab that is only a pointer here (unloaded), which never shows the site's icon,
 * so loaded and unloaded tabs read at a glance. A lit tab (loaded page, live terminal or session) has its glyph in the sage ink, an unloaded one in muted ink. A crashed tab shows a warning in its place.
 */
export function TabMark({ tab, size = 16 }: { tab: NasWebTab; size?: number }) {
  const [failed, setFailed] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  const frozen = tab.state === "frozen";
  const icon = tab.kind !== "web" || frozen || tab.favicon_url === undefined || failed === tab.favicon_url ? null : tab.favicon_url;
  const shown = icon !== null && loaded === icon;
  const src = icon === null ? null : nas.web.faviconUrl(icon);
  const dark = useDarkGlyph(src, shown);
  if (tab.state === "crashed") {
    return <Icon name="alert" size={size} style={{ color: "var(--error)" }} />;
  }
  return (
    <span className="web-mark" data-kind={tab.kind} data-unloaded={frozen ? "" : undefined} data-glyph={dark ? "dark" : undefined} style={{ width: size, height: size }} aria-hidden>
      {shown ? null : (
        <span className="web-mark-ph">
          <Icon name={KIND_GLYPH[tab.kind]} size={size - 1} />
        </span>
      )}
      {icon === null ? null : <img src={src!} alt="" draggable={false} data-ready={shown ? "" : undefined} onLoad={() => setLoaded(icon)} onError={() => setFailed(icon)} />}
    </span>
  );
}

/** What a tab row's mark does while the tab is busy: it breathes while the page loads or the tab wakes. */
const busy = (tab: NasWebTab) => tab.loading || tab.state === "waking";

/**
 * One tab of the chosen workspace: an icon and a title. A click or Enter opens it in the page region; its close control, address and the rest are on hover, in its tooltip and its menu. Draggable to reorder, pin, or onto a workspace.
 */
export function TabRow({ tab, here = {}, tip, actions, drag, onClose, onDelete, onHome, onNudge }: { tab: NasWebTab; here?: Here; tip: ReactNode; actions: () => ActionList; drag: RowDrag; onClose: () => void; onDelete: () => void; onHome: () => void; onNudge: Nudge }) {
  useMountFlash(`row:${tab.id}`);
  const context = useContextActions(actions);
  const name = tabName(tab, here);
  const open = useOpenTabId() === tab.id;
  const toggle = () => setOpenTab(open ? null : tab.id);
  const unloaded = tab.state === "frozen";
  const live = tab.state === "live";
  const page = tab.kind === "web";
  const parked = page ? unloaded : places.isHidden(tab.id);
  const closes = !parked;
  const away = isAway(tab, here);
  return (
    <motion.div {...ROW}>
    <Tooltip content={tip} className="block w-full">
      <div
        role="listitem"
        tabIndex={0}
        aria-label={name}
        aria-current={open ? "true" : undefined}
        data-nav=""
        data-kind={tab.kind}
        data-open={open ? "" : undefined}
        data-live={live ? "" : undefined}
        data-away={away ? "" : undefined}
        className="web-row ui-trans ui-hover-fill outline-none"
        onClick={() => !drag.wasDragged() && toggle()}
        onDoubleClick={() => tab.pinned && homeOf(tab) !== "" && onHome()}
        onKeyDown={(event) => {
          nudgeOnKey(onNudge)(event);
          if (event.key === "Enter" && event.target === event.currentTarget) {
            toggle();
          }
        }}
        {...dragAttrs(drag, "tab", tab.id, name)}
        {...context}
      >
        <span className={`relative flex flex-none items-center justify-center ${busy(tab) ? "dot-pulse" : ""}`}>
          <TabMark tab={tab} />
        </span>
        <span dir="auto" className={`web-title text-[13.5px] ${(page ? tab.state === "frozen" : parked) || tab.kind === "unsupported" ? "text-ink-muted" : "text-ink"} ${open ? "font-medium" : ""}`}>{name}</span>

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
        {live ? <span className="web-live-gap" aria-hidden /> : null}
        <AnimatePresence initial={false}>{live ? <motion.span key="dot" {...DOT} className="web-live" role="img" aria-label="Loaded" /> : null}</AnimatePresence>
        <button
          type="button"
          className="web-close ui-trans ui-hover-fill"
          data-danger={parked ? "" : undefined}
          aria-label={parked ? `Delete ${name}` : `Close ${name}`}
          title={parked ? "Delete tab" : "Close tab"}
          onClick={(event) => {
            event.stopPropagation();
            (closes ? onClose : onDelete)();
          }}
          onDoubleClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <span className="web-morph" data-x={closes ? undefined : ""} aria-hidden>
            <i />
            <i />
          </span>
        </button>
      </div>
    </Tooltip>
    </motion.div>
  );
}

/** A workspace's mark: the sparkles for an agent's workspace, else the first letter of its name, on a soft square. */
export function WorkspaceMark({ workspace, size = 24 }: { workspace: NasWebWorkspace; size?: number }) {
  return (
    <span className="web-ws-mark" style={{ width: size, height: size, fontSize: Math.round(size * 0.52) }} aria-hidden>
      {workspace.owner === undefined ? ([...workspace.name.trim()][0]?.toUpperCase() ?? "?") : <Icon name="sparkles" size={Math.round(size * 0.68)} />}
    </span>
  );
}

/** One workspace: an icon and a name. Choosing it shows its tabs. Draggable to another place; it takes a dropped tab (which reopens there). */
export function WorkspaceRow({ workspace, tip, selected, live = 0, actions, drag, onChoose, onNudge }: { workspace: NasWebWorkspace; tip: TipLines; live?: number; selected: boolean; actions: () => ActionList; drag: RowDrag; onChoose: () => void; onNudge: Nudge }) {
  const context = useContextActions(actions);
  return (
    <motion.div {...ROW} className="relative">
      <Tooltip content={<TipBody lines={tip} />} className="block w-full">
        <button
          type="button"
          data-nav=""
          aria-current={selected ? "true" : undefined}
          aria-label={workspace.name}
          onClick={() => !drag.wasDragged() && onChoose()}
          onKeyDown={nudgeOnKey(onNudge)}
          className={`web-row web-ws ui-trans ui-hover-fill outline-none ${selected ? "hl-on" : ""}`}
          {...dragAttrs(drag, "workspace", workspace.id, workspace.name)}
          {...context}
        >
          <WorkspaceMark workspace={workspace} />
          <span className={`web-title text-[13.5px] text-ink ${selected ? "font-medium" : ""}`}>{workspace.name}</span>
          {live > 0 ? <span className="web-count" aria-label={`${live} loaded`}>{live}</span> : null}
        </button>
      </Tooltip>
    </motion.div>
  );
}

/** One agent's workspace inside the Agents folder: its mark and name, grayed because the system owns it, a row like a user's workspace. Choosing it shows its live tabs in the tab list; it has no menu, rename, colour, delete or drag. */
export function AgentWorkspaceRow({ workspace, tip, selected, onChoose }: { workspace: NasWebWorkspace; tip: TipLines; selected: boolean; onChoose: () => void }) {
  return (
    <Tooltip content={<TipBody lines={tip} />} className="block w-full">
      <button type="button" data-nav="" data-agent="" aria-current={selected ? "true" : undefined} aria-label={workspace.name} onClick={onChoose} className={`web-row web-ws ui-trans ui-hover-fill outline-none ${selected ? "hl-on" : ""}`}>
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
export function AgentTabRow({ tab, tip, actions }: { tab: NasWebTab; tip: ReactNode; actions: () => ActionList }) {
  const context = useContextActions(actions);
  const domain = tabName(tab);
  const open = useOpenTabId() === tab.id;
  const toggle = () => setOpenTab(open ? null : tab.id);
  return (
    <motion.div {...ROW}>
    <Tooltip content={tip} className="block w-full">
      <div
        role="listitem"
        tabIndex={0}
        aria-label={domain}
        aria-current={open ? "true" : undefined}
        data-nav=""
        data-open={open ? "" : undefined}
        data-agent=""
        data-working={isWorking(tab) ? "" : undefined}
        data-helper={helperOf(tab) ?? undefined}
        className="web-row ui-trans ui-hover-fill outline-none"
        onClick={toggle}
        onKeyDown={(event) => {
          if (event.key === "Enter" && event.target === event.currentTarget) {
            toggle();
          }
        }}
        {...context}
      >
        <span className={`flex flex-none items-center justify-center ${isWorking(tab) ? "dot-pulse" : ""}`}>
          <TabMark tab={tab} />
        </span>
        <span className={`web-title text-[13.5px] text-ink ${open ? "font-medium" : ""}`}>{domain}</span>
      </div>
    </Tooltip>
    </motion.div>
  );
}
