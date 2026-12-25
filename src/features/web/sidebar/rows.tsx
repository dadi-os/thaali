import { helperOf, isWorking } from "../terminal/helper";
import { lazy, Suspense, useState, useSyncExternalStore, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useMountFlash } from "../../../shared/diagnostics/flash";
import { getOpenTab, setOpenTab, subscribeOpenTab } from "../../../contexts/webTab";
import { nas } from "../../../shared/api";
import type { DragGhost } from "../../../shared/interaction/useDragReorder";
import { useColorScheme } from "../../../shared/hooks/useThemeTokens";
import { useContextActions } from "../../../shared/interaction/contextMenu";
import type { ActionList } from "../../../shared/interaction/actions";
import { ARM, DOT, ROW, SWAP } from "../../../shared/motion";
import { useArm } from "../../../shared/interaction/useArm";
import { Tooltip } from "../../../shared/overlay/Tooltip";
import { toggleMute } from "../local/audio";
import { Icon, type IconName } from "../../../shared/ui/Icon";
import { IconButton } from "../../../shared/ui/Button";
import { InlineName } from "../../../shared/ui/InlineName";
import { onPageDown } from "../local/store";
import type { NasWebTab, NasWebWorkspace } from "../../../types/nas";
import { homeOf, isAway, type Here } from "../pin";
import type { NudgeWay } from "../actions";
import { places } from "../file/places";
import { tabName } from "../tree";
import type { TipLines } from "../tips";
import { dropKey, type DropKind, type DropTarget, type RowMark } from "./drag";
import { useDarkGlyph } from "./iconTone";
import { markPlan, type TypeGlyph } from "./tabMark";

/** What a row needs of the drag in progress. */
export type RowDrag = {
  ghost: DragGhost<DropTarget> | null;
  onPointerDown: (event: React.PointerEvent<HTMLElement>, id: string, label: string) => void;
  /** The mark this row gets from the drag, or none. */
  markOf: (kind: DropKind, id: string) => RowMark;
  /** A tab is being carried and this row would take it (another workspace of the user's). */
  targets: (kind: DropKind, id: string) => boolean;
  wasDragged: () => boolean;
};

/** Moves the focused row from the keyboard (see {@link NudgeWay}). */
export type Nudge = (way: NudgeWay) => void;

const NUDGE_KEYS: Record<string, NudgeWay> = { ArrowUp: "up", ArrowDown: "down", ArrowRight: "in", ArrowLeft: "out" };

/** Alt with an arrow key moves the focused row as dragging it would: the keyboard path beside every drag, none of which is a menu row. */
export const nudgeOnKey = (nudge: Nudge) => (event: React.KeyboardEvent<HTMLElement>) => {
  const way = event.shiftKey ? (event.key === "ArrowUp" ? "workspace-up" : event.key === "ArrowDown" ? "workspace-down" : undefined) : NUDGE_KEYS[event.key];
  if (event.altKey && way !== undefined && event.target === event.currentTarget) {
    event.preventDefault();
    nudge(way);
  }
};

export const dragAttrs = (drag: RowDrag, kind: DropKind, id: string, label: string) => ({
  "data-drop": dropKey(kind, id),
  "data-edge": drag.markOf(kind, id).edge,
  "data-hot": drag.markOf(kind, id).hot === true ? "" : undefined,
  "data-target": drag.targets(kind, id) ? "" : undefined,
  "data-lifted": drag.ghost?.id === dropKey(kind, id) ? "" : undefined,
  onPointerDown: (event: React.PointerEvent<HTMLElement>) => drag.onPointerDown(event, dropKey(kind, id), label),
});

/** A row's name being typed over in place: what keeps it and what leaves it (see {@link InlineName}). */
export type RowRename = { onSubmit: (name: string) => Promise<unknown> | void; onCancel: () => void };

/** F2 on the focused row starts its rename, as in Finder and every file tree. */
const renameOnKey = (onRename: (() => void) | undefined) => (event: React.KeyboardEvent<HTMLElement>) => {
  if (onRename !== undefined && event.key === "F2" && event.target === event.currentTarget) {
    event.preventDefault();
    onRename();
  }
};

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

/** The icon name that draws each type glyph. */
const TYPE_ICON = { browser: "browser", file: "doc", terminal: "terminal", session: "pulse", unsupported: "alert" } as const satisfies Record<TypeGlyph, IconName>;

const FileGlyph = lazy(() => import("./fileGlyphs"));

/**
 * A tab's mark, one for every surface that shows a tab (the sidebar, tooltips and headers, quick open, search results, the new tab page). It draws {@link markPlan}'s decision: the specific picture (a loaded
 * page's icon, served by Nas and never fetched from the site; a file's type glyph; a play sign for a shell running something) with the tab's type as a small badge at the bottom right, or the type glyph
 * alone at full size when nothing more specific is known. A tab that is only a pointer here, or whose shell is gone, is muted. A crashed page shows a warning.
 */
export function TabMark({ tab, size = 16, parked = false }: { tab: NasWebTab; size?: number; parked?: boolean }) {
  const [failed, setFailed] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  const plan = markPlan(tab, parked, failed);
  const icon = plan.primary.kind === "favicon" ? plan.primary.url : null;
  const shown = icon !== null && loaded === icon;
  const src = icon === null ? null : nas.web.faviconUrl(icon);
  const dark = useDarkGlyph(src, shown);
  const scheme = useColorScheme();
  if (tab.state === "crashed") {
    return <Icon name="alert" size={size} style={{ color: "var(--error)" }} />;
  }
  const typeGlyph = (glyph: TypeGlyph) => <Icon name={TYPE_ICON[glyph]} size={size - 1} />;
  const primary = plan.primary;
  return (
    <span className="web-mark" data-kind={tab.kind} data-unloaded={plan.muted ? "" : undefined} data-glyph={dark ? "dark" : undefined} style={{ width: size, height: size }} aria-hidden>
      {primary.kind === "favicon" && shown ? null : (
        <span className="web-mark-ph">
          {primary.kind === "type" ? typeGlyph(primary.glyph) : primary.kind === "play" ? <Icon name="play" size={size - 4} /> : primary.kind === "file" ? (
            <Suspense fallback={typeGlyph("file")}>
              <FileGlyph family={primary.family} size={size} />
            </Suspense>
          ) : typeGlyph("browser")}
        </span>
      )}
      {icon === null ? null : <img key={scheme} src={src!} alt="" draggable={false} data-ready={shown ? "" : undefined} onLoad={() => setLoaded(icon)} onError={() => setFailed(icon)} />}
      {plan.badge === null ? null : (
        <span className="web-mark-badge" data-badge={plan.badge}>
          <Icon name={TYPE_ICON[plan.badge]} size={Math.max(9, Math.round(size * 0.62))} />
        </span>
      )}
    </span>
  );
}

/** What a tab row's mark does while the tab is busy: it breathes while the page loads or the tab wakes. */
const busy = (tab: NasWebTab) => tab.loading || tab.state === "waking";

/**
 * One tab of the chosen workspace: an icon and a title. A click or Enter opens it in the page region; its close control, address and the rest are on hover, in its tooltip and its menu. Draggable to reorder, pin, or onto a workspace.
 */
export function TabRow({ tab, here = {}, tip, actions, drag, renaming = null, onRename, onClose, onDelete, deleteAsks, onHome, onNudge }: { tab: NasWebTab; here?: Here; tip: ReactNode; actions: () => ActionList; drag: RowDrag; renaming?: RowRename | null; onRename?: () => void; onClose: () => void; onDelete: () => void; /** Deleting cannot be taken back (a shell with work running): the row's delete asks this in the row on its first press. */ deleteAsks?: string; onHome: () => void; onNudge: Nudge }) {
  useMountFlash(`row:${tab.id}`);
  const { armed, arm, disarm } = useArm<"delete">();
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
        data-armed={armed === null ? undefined : ""}
        onPointerLeave={disarm}
        onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && disarm()}
        onClick={() => !drag.wasDragged() && toggle()}
        onDoubleClick={() => tab.pinned && homeOf(tab) !== "" && onHome()}
        onKeyDown={(event) => {
          if (event.key === "Escape" && armed !== null) {
            event.preventDefault();
            disarm();
            return;
          }
          nudgeOnKey(onNudge)(event);
          renameOnKey(onRename)(event);
          if (event.key === "Enter" && event.target === event.currentTarget) {
            toggle();
          }
        }}
        {...dragAttrs(drag, "tab", tab.id, name)}
        {...context}
      >
        <span className={`relative flex flex-none items-center justify-center ${busy(tab) ? "dot-pulse" : ""}`}>
          <TabMark tab={tab} parked={parked} />
        </span>
        <AnimatePresence>{armed === null ? null : <motion.span key="arm" aria-hidden {...ARM} className="pointer-events-none absolute inset-0 origin-right rounded-[inherit] bg-[var(--error-fill)]" />}</AnimatePresence>
        {armed !== null ? (
          <span className="relative grid min-w-0 flex-1">
            <motion.span key="ask" {...SWAP} id={`${tab.id}-ask`} className="truncate text-[13px] font-semibold text-[var(--error)]" style={{ gridArea: "1 / 1" }}>
              {deleteAsks}
            </motion.span>
          </span>
        ) : renaming === null ? (
          <span dir="auto" className={`web-title text-[13.5px] ${(page ? tab.state === "frozen" : parked) || tab.kind === "unsupported" ? "text-ink-muted" : "text-ink"} ${open ? "font-medium" : ""}`}>{name}</span>
        ) : (
          <InlineName value={tab.title === "" ? name : tab.title} label={tab.kind === "terminal" ? "Terminal name" : "Tab name"} maxLength={120} away={onPageDown} onSubmit={renaming.onSubmit} onCancel={renaming.onCancel} className={`text-[13.5px] ${open ? "font-medium" : ""}`} />
        )}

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
          aria-label={armed !== null ? `${deleteAsks}: ${name}` : parked ? `Delete ${name}` : `Close ${name}`}
          title={armed !== null ? undefined : parked ? "Delete tab" : "Close tab"}
          data-armed={armed === null ? undefined : ""}
          onClick={(event) => {
            event.stopPropagation();
            if (closes) {
              onClose();
            } else if (deleteAsks !== undefined && armed === null) {
              arm("delete");
            } else {
              disarm();
              onDelete();
            }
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

/** One workspace: an icon and a name. Choosing it shows its tabs. Draggable to another place; it takes a dropped tab (which reopens there). Its name is typed over in place (F2, or Rename in its menu). */
export function WorkspaceRow({ workspace, tip, selected, live = 0, actions, drag, renaming = null, onRename, onChoose, onNudge }: { workspace: NasWebWorkspace; tip: TipLines; live?: number; selected: boolean; actions: () => ActionList; drag: RowDrag; renaming?: RowRename | null; onRename?: () => void; onChoose: () => void; onNudge: Nudge }) {
  const context = useContextActions(actions);
  if (renaming !== null) {
    return (
      <motion.div {...ROW} className="relative">
        <div data-nav="" className={`web-row web-ws ${selected ? "hl-on" : ""}`} {...context}>
          <WorkspaceMark workspace={workspace} />
          <InlineName value={workspace.name} label="Workspace name" maxLength={80} away={onPageDown} onSubmit={renaming.onSubmit} onCancel={renaming.onCancel} className={`text-[13.5px] ${selected ? "font-medium" : ""}`} />
        </div>
      </motion.div>
    );
  }
  return (
    <motion.div {...ROW} className="relative">
      <Tooltip content={<TipBody lines={tip} />} className="block w-full">
        <button
          type="button"
          data-nav=""
          aria-current={selected ? "true" : undefined}
          aria-label={workspace.name}
          onClick={() => !drag.wasDragged() && onChoose()}
          onKeyDown={(event) => {
            nudgeOnKey(onNudge)(event);
            renameOnKey(onRename)(event);
          }}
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
