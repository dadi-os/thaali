import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { getPaneWidth, setPaneWidth, subscribePanes } from "../../../contexts/panes";
import { setOpenTab } from "../../../contexts/webTab";
import { pushToast } from "../../../contexts/toasts";
import { useWindowWidth } from "../../../shared/hooks/useWindowWidth";
import { useSize } from "../../../shared/hooks/useSize";
import { failureProps } from "../../../shared/lib/ux/moduleState";
import { formatAge } from "../../../shared/lib/ux/time";
import type { Action, ActionList } from "../../../shared/interaction/actions";
import { useDragReorder } from "../../../shared/interaction/useDragReorder";
import { FADE, listSwitchMotion } from "../../../shared/motion";
import { Tooltip } from "../../../shared/overlay/Tooltip";
import { StaleBanner, StateView } from "../../../shared/states/ModuleState";
import { Button, IconButton } from "../../../shared/ui/Button";
import { DragGhost } from "../../../shared/ui/DragGhost";
import { Icon } from "../../../shared/ui/Icon";
import { Skeleton } from "../../../shared/ui/Skeleton";
import { Splitter, useSplit } from "../../../shared/ui/Splitter";
import type { NasWebGroup, NasWebTab, NasWebTree, NasWebWorkspace } from "../../../types/nas";
import { groupActions, tabActions, workspaceActions, type WebActionHandlers } from "../actions";
import { isUnsupported, useWebTree } from "../data/useWebTree";
import { failureWords, useWebActions } from "../data/useWebActions";
import { tabTip, workspaceTip } from "../tips";
import { favoritesOf, groupsOf, tabName, tabsOf, workspacesOf, type Tier } from "../tree";
import { tintOf } from "../workspaceLook";
import { DeleteDialog, FieldDialog, MoveDialog, type DeleteAsk, type FieldAsk, type MoveAsk } from "./dialogs";
import { isDroppable, markOf, parseDrop, planDrop, type DropPlan, type DropTarget } from "./drag";
import { COLLAPSE_BELOW_PX, RAIL_PX, SIDEBAR_MIN_PX, SIDEBAR_WIDTH_KEY, WORKSPACES_HEIGHT_KEY, hasRoom, sidebarBounds, workspacesBounds } from "./layout";
import { FavoriteTile, GroupRow, TabMark, TabRow, TipBody, WorkspaceMark, WorkspaceRow, type RowDrag } from "./rows";
import { selectedWorkspace, useSidebarChoices } from "./state";

const NO_TREE: NasWebTree = { rev: 0, groups: [], workspaces: [], tabs: [], favorites: [] };
/** How often the expiry words are re-read, in ms. */
const TICK_MS = 30_000;

/** Runs the named action of a list when it can run: the keyboard's way to the same moves a menu offers. */
function runAction(list: ActionList, id: string): void {
  const action = list.find((entry): entry is Action => entry !== "separator" && entry.id === id);
  if (action !== undefined && action.disabledReason === undefined) {
    void action.run();
  }
}

/** Arrow keys, Home and End move focus among the rows (`data-nav`) of a list; Left and Right do the same from a favorite's tile, which sits beside its neighbours. */
function navigate(event: KeyboardEvent<HTMLElement>): void {
  const onTile = document.activeElement instanceof HTMLElement && document.activeElement.hasAttribute("data-tile");
  const across = onTile && !event.altKey && (event.key === "ArrowLeft" || event.key === "ArrowRight");
  if (event.altKey || event.metaKey || event.ctrlKey || !(across || ["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key))) {
    return;
  }
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-nav]")];
  const at = rows.indexOf(document.activeElement as HTMLElement);
  if (at < 0) {
    return;
  }
  event.preventDefault();
  const to = event.key === "Home" ? 0 : event.key === "End" ? rows.length - 1 : Math.max(0, Math.min(rows.length - 1, at + (event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 1)));
  rows[to]?.focus();
}

/** What a drag under way says about itself while it hovers: what release would do, or why it would not. */
function dragHint(ghostId: string, plan: DropPlan | null): string {
  if (plan !== null) {
    return plan.hint;
  }
  const kind = parseDrop(ghostId)?.kind;
  return kind === "tab" ? "Drop in the favorites, between tabs, or on a workspace to move it" : kind === "workspace" ? "Drop between workspaces, or on a group" : "Drop between groups";
}

/** The workspace on show, as the sidebar's one line of heading: its name, and the control that folds the sidebar to its rail when the pointer is near. */
function Header({ title, onCollapse }: { title: string; onCollapse: () => void }) {
  return (
    <div className="web-section flex h-10 flex-none items-center gap-1 pr-2 pl-4">
      <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-ink-muted">{title}</span>
      <IconButton icon="chevron" label="Collapse to a rail" className="web-quiet" onClick={onCollapse} />
    </div>
  );
}

/**
 * The browsing sidebar, on the right of the app: the chosen workspace's tabs (pinned above a line, temporary below it) over the list of
 * groups and their workspaces. Every row can be dragged (to reorder, pin, move between groups, move a tab to another workspace) and
 * every drag has a menu or key path; deleting and moving across profiles go through dialogs that say what they cost. It collapses to a rail
 * by choice or when the window leaves no room, and shows a state of its own while loading, offline, unsupported or failed.
 */
export function WebSidebar() {
  const { query, state } = useWebTree();
  const web = useWebActions();
  const choices = useSidebarChoices();
  const windowWidth = useWindowWidth();
  const railWidth = useSyncExternalStore(subscribePanes, () => getPaneWidth("rail"));
  const room = windowWidth - railWidth;
  const split = useSplit({ storageKey: SIDEBAR_WIDTH_KEY, container: room, bounds: sidebarBounds, side: "end", collapse: { below: COLLAPSE_BELOW_PX }, noRoom: !hasRoom(room) });
  const [bodyRef, body] = useSize<HTMLDivElement>();
  const lists = useSplit({ storageKey: WORKSPACES_HEIGHT_KEY, container: body.height, bounds: workspacesBounds, side: "end", axis: "y" });
  const [now, setNow] = useState(() => Date.now());
  const [field, setField] = useState<FieldAsk | null>(null);
  const [removal, setRemoval] = useState<DeleteAsk | null>(null);
  const [moving, setMoving] = useState<MoveAsk | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  const collapsed = split.collapsed;
  useEffect(() => {
    setPaneWidth("web", collapsed ? RAIL_PX : SIDEBAR_MIN_PX);
  }, [collapsed]);
  useEffect(() => () => setPaneWidth("web", 0), []);

  const tree = state.kind === "ready" ? state.data : NO_TREE;
  const workspaceId = selectedWorkspace(tree, choices.chosen);
  const workspace = tree.workspaces.find((candidate) => candidate.id === workspaceId) ?? null;
  const tabs = workspace === null ? { pinned: [], temporary: [] } : tabsOf(tree, workspace.id);
  const flat = useMemo(() => [null, ...groupsOf(tree).map((group) => group.id)].flatMap((id) => workspacesOf(tree, id).map((candidate) => candidate.id)), [tree]);
  const previous = useRef(workspaceId);
  const direction: 1 | -1 = previous.current !== null && workspaceId !== null && flat.indexOf(workspaceId) < flat.indexOf(previous.current) ? -1 : 1;
  useEffect(() => {
    previous.current = workspaceId;
  }, [workspaceId]);

  const planFor = (id: string, target: DropTarget, edge: "before" | "after") => planDrop(tree, id, target, edge, workspaceId);
  const perform = (plan: DropPlan | null) => {
    if (plan === null || plan.kind === "blocked") return;
    if (plan.kind === "tab-place") void web.placeTab(plan.tab, plan.tier, plan.index);
    else if (plan.kind === "tab-move") setMoving({ kind: "tab", tab: tree.tabs.find((tab) => tab.id === plan.tab)!, to: plan.workspace });
    else if (plan.kind === "workspace-place") void web.placeWorkspace(plan.workspace, plan.group, plan.index);
    else void web.placeGroup(plan.group, plan.index);
  };
  const dragging = useDragReorder<DropTarget>({
    parseTarget: parseDrop,
    canDrop: (id, target, edge) => isDroppable(planFor(id, target, edge)),
    onDrop: (id, target, edge) => perform(planFor(id, target, edge)),
  });
  const ghost = dragging.ghost;
  const plan = ghost === null || ghost.target === null ? null : planFor(ghost.id, ghost.target, ghost.edge ?? "after");
  const drag: RowDrag = {
    ghost,
    onPointerDown: dragging.onPointerDown,
    wasDragged: dragging.wasDragged,
    markOf: (kind, id) => markOf(ghost?.over ?? null, ghost?.edge ?? null, plan, kind, id),
  };

  const failed = (title: string) => (error: unknown) => pushToast({ key: `web:${title}`, tone: "error", title, body: failureWords(error) });
  const address = (target: NasWebWorkspace) =>
    setField({
      title: "Open a page",
      label: "Address",
      placeholder: "example.com",
      initial: "",
      confirm: "Open",
      submit: async (value) => setOpenTab((await web.open(target.id, /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`)).id),
    });
  const handlers: WebActionHandlers = {
    newTab: address,
    newWorkspace: (group: NasWebGroup) =>
      setField({
        title: `New workspace in ${group.name}`,
        label: "Name",
        initial: "",
        confirm: "Create",
        submit: async (value) => choices.choose((await web.createWorkspace({ name: value, group_id: group.id })).workspace.id),
      }),
    rename: (target) =>
      setField(
        target.kind === "workspace"
          ? { title: "Rename workspace", label: "Name", initial: target.workspace.name, confirm: "Rename", submit: (value) => web.renameWorkspace(target.workspace.id, value) }
          : { title: "Rename group", label: "Name", initial: target.group.name, confirm: "Rename", submit: (value) => web.renameGroup(target.group.id, value) },
      ),
    remove: setRemoval,
    moveWorkspace: (target) => setMoving({ kind: "workspace", workspace: target }),
    moveTab: (tab) => setMoving({ kind: "tab", tab }),
    closeTab: (tab) =>
      void web
        .closeTab(tab.id)
        .then((closed) => closed || pushToast({ key: `web-close:${tab.id}`, tone: "info", title: "The page asked to stay open", body: "Open the tab to answer it." }))
        .catch(failed("Couldn’t close the tab")),
    placeGroup: (id, index) => void web.placeGroup(id, index),
    placeWorkspace: (id, group, index) => void web.placeWorkspace(id, group, index),
    placeTab: (id, tier, index) => void web.placeTab(id, tier, index),
    toggleGroup: (group) => choices.toggleGroup(group.id),
  };

  const dialogs = (
    <>
      <FieldDialog ask={field} onClose={() => setField(null)} />
      <DeleteDialog
        tree={tree}
        ask={removal}
        onClose={() => setRemoval(null)}
        onDelete={(ask) => (ask.kind === "workspace" ? web.deleteWorkspace(ask.workspace.id) : web.deleteGroup(ask.group.id))}
      />
      <MoveDialog
        tree={tree}
        ask={moving}
        onClose={() => setMoving(null)}
        onMove={async (ask, to) => {
          if (ask.kind === "tab") {
            await web.moveTab(ask.tab.id, to);
            choices.choose(to);
          } else {
            await web.moveWorkspaceToGroup(ask.workspace.id, to === "" ? null : to);
          }
        }}
      />
    </>
  );

  const workspaceOf = (tab: NasWebTab) => tree.workspaces.find((candidate) => candidate.id === tab.workspace_id) ?? null;
  const tipOf = (tab: NasWebTab) => tabTip(tab, { now, workspace: workspaceOf(tab), shownWorkspace: workspaceId });
  const tint = tintOf(workspace?.color);
  const tintStyle = tint === null ? undefined : ({ "--web-tint": tint } as React.CSSProperties);
  const favorites = favoritesOf(tree);

  if (collapsed) {
    const rule = (key: string) => <span key={key} className="my-1 h-px w-6 flex-none bg-rule" />;
    const tabButton = (tab: NasWebTab) => (
      <Tooltip key={tab.id} content={<TipBody lines={tipOf(tab)} />} className="flex-none">
        <button type="button" data-nav="" aria-label={tabName(tab)} onClick={() => setOpenTab(tab.id)} className="ui-trans ui-hover-fill flex size-10 flex-none items-center justify-center rounded-[10px] outline-none">
          <TabMark tab={tab} size={20} />
        </button>
      </Tooltip>
    );
    return (
      <aside className="web-side items-center gap-1 py-2" style={{ width: RAIL_PX, ...tintStyle }} aria-label="Browser workspaces">
        <IconButton icon="chevron" label="Show the browser sidebar" disabled={!hasRoom(room)} title={hasRoom(room) ? "Show the browser sidebar" : "The window is too narrow for the sidebar"} style={{ rotate: "180deg" }} onClick={() => split.setCollapsed(false)} />
        <div className="scroll flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto py-1" onKeyDown={navigate}>
          {[null, ...groupsOf(tree)].flatMap((group, groupAt) => [
            groupAt === 0 || workspacesOf(tree, group?.id ?? null).length === 0 ? null : rule(`rule-${group?.id}`),
            ...workspacesOf(tree, group?.id ?? null).map((candidate) => (
              <Tooltip key={candidate.id} content={<TipBody lines={workspaceTip(tree, candidate)} />} className="flex-none">
                <button type="button" data-nav="" aria-label={candidate.name} aria-current={candidate.id === workspaceId ? "true" : undefined} onClick={() => choices.choose(candidate.id)} className={`ui-trans ui-hover-fill flex size-10 flex-none items-center justify-center rounded-[12px] outline-none ${candidate.id === workspaceId ? "hl-on" : ""}`}>
                  <WorkspaceMark workspace={candidate} size={26} />
                </button>
              </Tooltip>
            )),
          ])}
          {favorites.length + tabs.pinned.length + tabs.temporary.length === 0 ? null : rule("rule-tabs")}
          {favorites.map(tabButton)}
          {favorites.length === 0 || tabs.pinned.length + tabs.temporary.length === 0 ? null : rule("rule-favorites")}
          {[...tabs.pinned, ...tabs.temporary].map(tabButton)}
        </div>
        {dialogs}
      </aside>
    );
  }

  const kindOfFailure = state.kind === "error" && isUnsupported(state.error) ? "unsupported" : state.kind;
  let content: React.ReactNode;
  switch (kindOfFailure) {
    case "loading":
      content = (
        <div className="flex flex-col gap-2 p-3" aria-busy>
          {Array.from({ length: 5 }, (_, index) => (
            <div key={index} className="flex h-9 items-center gap-2.5 px-1">
              <Skeleton width={20} height={20} radius={6} />
              <Skeleton width={`${72 - index * 9}%`} height={13} />
            </div>
          ))}
        </div>
      );
      break;
    case "offline":
      content = <StateView dense kind="offline" title="dadi is unreachable" detail="Waiting for the mesh to reconnect" />;
      break;
    case "module-offline":
      content = <StateView dense kind="module-offline" title="Nas isn’t answering" detail="Browsing needs the box" onRetry={() => void query.refetch()} />;
      break;
    case "unsupported":
      content = <StateView dense kind="module-offline" title="This box can’t browse yet" detail="Nas needs to be updated" />;
      break;
    case "error":
      content = <StateView dense kind="error" title="Couldn’t load workspaces" {...failureProps(state.kind === "error" ? state.error : null)} onRetry={() => void query.refetch()} />;
      break;
    case "empty":
      content = (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-4">
          <div className="w-full min-w-0">
            <StateView dense kind="empty" title="No workspaces yet" detail="Each one is its own browser profile" />
          </div>
          <Button tone="fill" size="lg" icon="plus" onClick={() => setField({ title: "New workspace", label: "Name", initial: "", confirm: "Create", submit: async (value) => choices.choose((await web.createWorkspace({ name: value })).workspace.id) })}>
            New workspace
          </Button>
        </div>
      );
      break;
    default:
      content = null;
  }

  const group = workspace === null || workspace.group_id === null ? null : tree.groups.find((candidate) => candidate.id === workspace.group_id) ?? null;
  const tabRow = (tab: NasWebTab) => {
    const list = () => tabActions(tree, tab, handlers);
    return <TabRow key={tab.id} tab={tab} tip={tipOf(tab)} actions={list} drag={drag} onClose={() => handlers.closeTab(tab)} onNudge={(delta) => runAction(list(), delta < 0 ? "move-up" : "move-down")} />;
  };
  const tile = (tab: NasWebTab) => {
    const list = () => tabActions(tree, tab, handlers);
    return <FavoriteTile key={tab.id} tab={tab} tip={tipOf(tab)} actions={list} drag={drag} onNudge={(delta) => runAction(list(), delta < 0 ? "move-up" : "move-down")} />;
  };
  const zoneMark = (zone: Tier) => (drag.markOf("zone", zone).hot === true ? "" : undefined);
  const emptyTabs = workspace !== null && tabs.pinned.length + tabs.temporary.length === 0;
  const dragsTab = ghost !== null && parseDrop(ghost.id)?.kind === "tab";
  const keepRoom = dragsTab ? 32 : undefined;
  const workspaceRow = (member: NasWebWorkspace) => {
    const memberList = () => workspaceActions(tree, member, handlers);
    return <WorkspaceRow key={member.id} workspace={member} tip={workspaceTip(tree, member)} selected={member.id === workspaceId} actions={memberList} drag={drag} onChoose={() => choices.choose(member.id)} onNudge={(delta) => runAction(memberList(), delta < 0 ? "move-up" : "move-down")} />;
  };

  return (
    <aside className="web-side" style={{ width: split.width, ...tintStyle }} aria-label="Browser workspaces">
      <Splitter split={split} label="Resize browser sidebar" />
      <Header title={workspace?.name ?? "Browser"} onCollapse={() => split.setCollapsed(true)} />
      {state.kind === "ready" && state.stale !== null ? <div className="px-2 pb-2"><StaleBanner text={`Showing what Nas reported ${formatAge(new Date(state.stale.since).toISOString(), now)} ago`} onRetry={() => void query.refetch()} /></div> : null}
      <div ref={bodyRef} className="flex min-h-0 flex-1 flex-col">
        {content !== null ? (
          <div className="flex min-h-0 flex-1 flex-col">{content}</div>
        ) : (
          <>
            {favorites.length === 0 && !dragsTab ? null : favorites.length === 0 ? (
              <div className="web-tiles-empty flex-none" data-drop="zone:favorites" data-hot={zoneMark("favorites")} aria-hidden>
                <Icon name="star" size={16} />
              </div>
            ) : (
              <div className="web-tiles mb-2 flex-none" role="list" aria-label="Favorites" data-drop="zone:favorites" data-hot={zoneMark("favorites")} onKeyDown={navigate}>
                {favorites.map(tile)}
              </div>
            )}
            <div className="relative min-h-0 flex-1 overflow-hidden">
              <AnimatePresence initial={false} mode="popLayout">
                <motion.div key={workspaceId ?? "none"} {...listSwitchMotion(direction)} className="scroll absolute inset-0 flex flex-col px-2 pb-2" role="list" aria-label="Tabs" onKeyDown={navigate}>
                  <div className="web-zone flex flex-none flex-col" data-drop="zone:pinned" data-hot={zoneMark("pinned")} style={{ minHeight: keepRoom }}>
                    {tabs.pinned.map(tabRow)}
                  </div>
                  <div role="separator" aria-hidden className="mx-2 my-1.5 h-px flex-none bg-rule" />
                  <button type="button" data-nav="" disabled={workspace === null} onClick={() => workspace !== null && address(workspace)} className="web-row ui-trans ui-hover-fill text-ink-muted outline-none">
                    <span className="flex size-4 flex-none items-center justify-center">
                      <Icon name="plus" size={15} />
                    </span>
                    <span className="web-title text-[13.5px]">New tab</span>
                  </button>
                  <div className="web-zone flex flex-none flex-col" data-drop="zone:temporary" data-hot={zoneMark("temporary")} style={{ minHeight: keepRoom }}>
                    {tabs.temporary.map(tabRow)}
                  </div>
                  {emptyTabs ? <span className="px-3 py-3 text-[12.5px] text-ink-faint">No tabs open in this workspace</span> : null}
                </motion.div>
              </AnimatePresence>
            </div>
            <div className="web-section relative flex flex-none flex-col border-t border-rule" style={{ height: lists.width }}>
              <Splitter split={lists} label="Resize workspace list" />
              <div className="flex h-9 flex-none items-center gap-1 pr-2 pl-4">
                <AnimatePresence initial={false} mode="wait">
                  <motion.span key={ghost === null ? "label" : "hint"} {...FADE} className={`min-w-0 flex-1 ${ghost === null ? "text-[12.5px] font-semibold text-ink-faint" : `line-clamp-2 text-[12px] leading-4 ${plan !== null && !isDroppable(plan) ? "text-[var(--due-ink)]" : "text-ink-muted"}`}`} aria-live="polite">
                    {ghost === null ? "Workspaces" : dragHint(ghost.id, plan)}
                  </motion.span>
                </AnimatePresence>
                <IconButton icon="folder" label="New group" className="web-quiet" onClick={() => setField({ title: "New group", label: "Name", initial: "", confirm: "Create", submit: (value) => web.createGroup(value) })} />
                <IconButton
                  icon="plus"
                  label="New workspace"
                  className="web-quiet"
                  onClick={() => {
                    const into = group;
                    setField({ title: "New workspace", label: "Name", initial: "", confirm: "Create", submit: async (value) => choices.choose((await web.createWorkspace({ name: value, ...(into === null ? {} : { group_id: into.id }) })).workspace.id) });
                  }}
                />
              </div>
              <div className="scroll flex min-h-0 flex-1 flex-col px-2 pb-2" role="tree" aria-label="Workspaces" onKeyDown={navigate}>
                {workspacesOf(tree, null).map(workspaceRow)}
                {groupsOf(tree).map((candidate) => {
                  const inside = workspacesOf(tree, candidate.id);
                  const open = !choices.isCollapsed(candidate.id);
                  const list = () => groupActions(tree, candidate, !open, handlers);
                  return (
                    <div key={candidate.id} className="flex flex-col">
                      <GroupRow
                        group={candidate}
                        open={open}
                        actions={list}
                        drag={drag}
                        onToggle={(to) => choices.toggleGroup(candidate.id, to === undefined ? undefined : !to)}
                        onNudge={(delta) => runAction(list(), delta < 0 ? "move-up" : "move-down")}
                      />
                      <AnimatePresence initial={false}>
                        {open ? (
                          <motion.div key="inside" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.32 }} className="overflow-hidden">
                            <div className="relative flex flex-col pl-3">
                              {inside.map(workspaceRow)}
                              {inside.length === 0 ? <span className="px-2 py-2 text-[12px] text-ink-muted">No workspaces in this group</span> : null}
                            </div>
                          </motion.div>
                        ) : null}
                      </AnimatePresence>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>
      {ghost === null ? null : <DragGhost label={ghost.label} x={ghost.x} y={ghost.y} blocked={ghost.target !== null && ghost.over === null} />}
      {dialogs}
    </aside>
  );
}
