import { helperOf, isWorking } from "../terminal/helper";
import { lazy, Suspense, useState, useSyncExternalStore, type ReactNode } from "react";
import { LayoutKey } from "../composed/LayoutKey";
import { hasLeaf } from "../composed/layout";
import { BED, getView, subscribeView } from "../composed/view";
import { AnimatePresence, motion } from "motion/react";
import { useMountFlash } from "../../../shared/diagnostics/flash";
import { getOpenTab, setOpenTab, subscribeOpenTab } from "../../../contexts/webTab";
import { nas } from "../../../shared/api";
import { dragProps } from "../../../shared/interaction/drag";
import { tabMarkdown } from "../../../shared/lib/content/linkMarkdown";
import { useColorScheme } from "../../../shared/hooks/useThemeTokens";
import { useContextActions } from "../../../shared/interaction/contextMenu";
import type { ActionList } from "../../../shared/interaction/actions";
import { ARM, DOT, ROW, SWAP } from "../../../shared/motion";
import { useArm } from "../../../shared/interaction/useArm";
import { Tooltip } from "../../../shared/overlay/Tooltip";
import { toggleMute } from "../local/audio";
import { Icon } from "../../../shared/ui/Icon";
import { IconButton } from "../../../shared/ui/Button";
import { InlineName } from "../../../shared/ui/InlineName";
import { onPageDown } from "../local/store";
import type { NasWebTab, NasWebWorkspace } from "../../../types/nas";
import { homeOf, isAway, type Here } from "../pin";
import { UNLOAD_TAB_CHORD, DELETE_TAB_CHORD, type NudgeWay } from "../actions";
import { shortcutLabel } from "../../../shared/interaction/shortcuts";
import { places } from "../file/places";
import { tabName, tabTitle } from "../tree";
import type { TipLines } from "./tips";
import type { LinkPayload } from "../../../shared/interaction/drag";
import { dropKey, type DragKind } from "./drag";
import { useDarkGlyph } from "./iconTone";
import { plainOf } from "../kinds";
import { markPlan } from "./tabMark";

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

/** What makes a row of the sidebar both a thing to carry and a target: its key as each, and the press that starts its drag (see `shared/interaction/drag`). A tab is also a link, for a composer or an agent. */
export const dragAttrs = (kind: DragKind, id: string, label: string, link?: LinkPayload) => ({
  "data-drop": dropKey(kind, id),
  ...dragProps({ kind, id, label, ...(link === undefined ? {} : { link }) }),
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

const FileGlyph = lazy(() => import("./fileGlyphs"));

/**
 * A tab's mark, one for every surface that shows a tab (the sidebar, tooltips and headers, quick open, search results, the blank page). It draws {@link markPlan}'s decision: the specific picture (a loaded
 * page's icon, served by Nas and never fetched from the site; a file's type glyph; a play sign for a shell running something) the play sign alone with the terminal badge at the bottom right, or the type glyph
 * alone at full size when nothing more specific is known. A tab that is only a pointer here, or whose shell is gone, is muted. A crashed page shows a warning.
 */
export function TabMark(props: { tab: NasWebTab; size?: number; parked?: boolean }) {
  // A composed tab's mark is its layout key.
  return props.tab.kind === "composed" && props.tab.layout !== undefined ? <LayoutKey layout={props.tab.layout} size={props.size ?? 16} /> : <PlainMark {...props} />;
}

function PlainMark({ tab, size = 16, parked = false }: { tab: NasWebTab; size?: number; parked?: boolean }) {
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
  const typeGlyph = <Icon name={plainOf(tab).icon} size={size - 1} />;
  const primary = plan.primary;
  return (
    <span className="web-mark" data-kind={tab.kind} data-unloaded={plan.muted ? "" : undefined} data-glyph={dark ? "dark" : undefined} style={{ width: size, height: size }} aria-hidden>
      {primary.kind === "favicon" && shown ? null : (
        <span className="web-mark-ph">
          {primary.kind === "type" ? typeGlyph : primary.kind === "play" ? <Icon name="play" size={size - 4} /> : primary.kind === "file" ? (
            <Suspense fallback={typeGlyph}>
              <FileGlyph family={primary.family} size={size} />
            </Suspense>
          ) : typeGlyph}
        </span>
      )}
      {icon === null ? null : <img key={scheme} src={src!} alt="" draggable={false} data-ready={shown ? "" : undefined} onLoad={() => setLoaded(icon)} onError={() => setFailed(icon)} />}
      {plan.badge === null ? null : (
        <span className="web-mark-badge" data-badge={plan.badge}>
          <Icon name={plan.badge} size={Math.max(9, Math.round(size * 0.62))} />
        </span>
      )}
    </span>
  );
}

/** What a tab row's mark does while the tab is busy: it breathes while the page loads or the tab wakes. */
const busy = (tab: NasWebTab) => tab.loading || tab.state === "waking";

/**
 * One tab of the chosen workspace: an icon and its name, which is what it shows ({@link tabName}). A click or Enter opens it in the page region; its close control, address and the rest are on hover, in its tooltip and its menu. It is carried to reorder, pin, file into a folder or move to another workspace, and onto a composer or an agent as a link.
 */
export function TabRow({ tab, here = {}, tip, actions, onClose, onDelete, closeAsks, deleteAsks, onHome, onNudge, whole, label, onRename }: { /** What a composed tab's row says of all its panes: whether any is loaded, and whether it is away from its pins. */ whole?: { live: boolean; away: boolean; focused: string | null }; /** Drawn in place of the name (the name being edited). */ label?: ReactNode; /** F2 on the row. */ onRename?: () => void; tab: NasWebTab; here?: Here; tip: ReactNode; actions: () => ActionList; onClose: () => void; onDelete: () => void; /** Closing cannot be taken back (a shell whose running command it cancels): the row's close asks this in the row on its first press. */ closeAsks?: string; /** The same for deleting (a shell with work running). */ deleteAsks?: string; onHome: () => void; onNudge: Nudge }) {
  useMountFlash(`row:${tab.id}`);
  const { armed, arm, disarm } = useArm<"close" | "delete">();
  const context = useContextActions(actions);
  const name = tabName(tab, here);
  const open = useOpenTabId() === tab.id;
  const toggle = () => setOpenTab(open ? null : tab.id);
  const unloaded = tab.state === "frozen";
  const live = whole?.live ?? tab.state === "live";
  const page = tab.kind === "web";
  const parked = whole !== undefined ? !whole.live : page ? unloaded : tab.kind === "terminal" ? tab.state === "gone" : places.isHidden(tab.id);
  // A tab carried over this row's middle would be put beside it: the mark shows the arrangement to come.
  const coming = useSyncExternalStore(subscribeView, () => getView().preview);
  const preview = coming !== null && coming.host === tab.id && coming.layout !== null && hasLeaf(coming.layout, BED) ? coming.layout : null;
  const closes = !parked;
  /** What the row's control asks before it acts, when what it does cannot be taken back. */
  const asks = closes ? closeAsks : deleteAsks;
  const away = whole?.away ?? isAway(tab, here);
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
        onClick={toggle}
        onDoubleClick={() => tab.pinned && (whole !== undefined || homeOf(tab) !== "") && label === undefined && onHome()}
        onKeyDown={(event) => {
          if (event.key === "Escape" && armed !== null) {
            event.preventDefault();
            disarm();
            return;
          }
          if (event.key === "F2" && onRename !== undefined && event.target === event.currentTarget) {
            event.preventDefault();
            onRename();
            return;
          }
          nudgeOnKey(onNudge)(event);
          if (event.key === "Enter" && event.target === event.currentTarget) {
            toggle();
          }
        }}
        {...dragAttrs("tab", tab.id, name, { label: tabTitle(tab), markdown: tabMarkdown(tab.id, tabTitle(tab)) })}
        {...context}
      >
        <span data-drag-mark="" className={`relative flex flex-none items-center justify-center ${busy(tab) ? "dot-pulse" : ""}`}>
          {preview !== null ? <LayoutKey layout={preview} coming={BED} /> : whole !== undefined && tab.layout !== undefined ? <LayoutKey layout={tab.layout} focused={whole.focused} /> : <TabMark tab={tab} parked={parked} />}
        </span>
        <AnimatePresence>{armed === null ? null : <motion.span key="arm" aria-hidden {...ARM} className="pointer-events-none absolute inset-0 origin-right rounded-[inherit] bg-[var(--error-fill)]" />}</AnimatePresence>
        {armed !== null ? (
          <span className="relative grid min-w-0 flex-1">
            <motion.span key="ask" {...SWAP} id={`${tab.id}-ask`} className="truncate text-[13px] font-semibold text-[var(--error)]" style={{ gridArea: "1 / 1" }}>
              {asks}
            </motion.span>
          </span>
        ) : label !== undefined ? (
          <span className="web-title text-[13.5px] text-ink">{label}</span>
        ) : (
          <span dir="auto" data-drag-label="" className={`web-title text-[13.5px] ${(page ? tab.state === "frozen" : parked) || tab.kind === "unsupported" ? "text-ink-muted" : "text-ink"} ${open ? "font-medium" : ""}`}>{name}</span>
        )}

        {whole?.away === true && armed === null ? <span className="layout-away" role="img" aria-label="Away from its pins" /> : null}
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
          aria-label={armed !== null ? `${asks}: ${name}` : parked ? `Delete ${name}` : `Unload ${name}`}
          title={armed !== null ? undefined : `${parked ? "Delete tab" : "Unload tab"}${open ? ` (${shortcutLabel(parked ? DELETE_TAB_CHORD : UNLOAD_TAB_CHORD)})` : ""}`}
          data-armed={armed === null ? undefined : ""}
          onClick={(event) => {
            event.stopPropagation();
            if (asks !== undefined && armed === null) {
              arm(closes ? "close" : "delete");
            } else {
              disarm();
              (closes ? onClose : onDelete)();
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
    <span className="web-ws-mark" data-drag-mark="" style={{ width: size, height: size, fontSize: Math.round(size * 0.52) }} aria-hidden>
      {workspace.owner === undefined ? ([...workspace.name.trim()][0]?.toUpperCase() ?? "?") : <Icon name="sparkles" size={Math.round(size * 0.68)} />}
    </span>
  );
}

/** One workspace: an icon and a name. Choosing it shows its tabs. Draggable to another place; it takes a dropped tab (which reopens there). Its name is typed over in place (F2, or Rename in its menu). */
export function WorkspaceRow({ workspace, tip, selected, live = 0, actions, renaming = null, onRename, onChoose, onNudge }: { workspace: NasWebWorkspace; tip: TipLines; live?: number; selected: boolean; actions: () => ActionList; renaming?: RowRename | null; onRename?: () => void; onChoose: () => void; onNudge: Nudge }) {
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
          onClick={onChoose}
          onKeyDown={(event) => {
            nudgeOnKey(onNudge)(event);
            renameOnKey(onRename)(event);
          }}
          className={`web-row web-ws ui-trans ui-hover-fill outline-none ${selected ? "hl-on" : ""}`}
          {...dragAttrs("workspace", workspace.id, workspace.name)}
          {...context}
        >
          <WorkspaceMark workspace={workspace} />
          <span data-drag-label="" className={`web-title text-[13.5px] text-ink ${selected ? "font-medium" : ""}`}>{workspace.name}</span>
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
 * One live tab of the agent workspace on show: its page's icon and name, as a user's tab reads, grayed, with nothing that changes it. It opens in the page region like any other tab. A quiet pulse on the mark says a helper is working in it; whose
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
