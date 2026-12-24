import { ConfirmDialog } from "../../../shared/overlay/ConfirmDialog";
import { helperOf } from "../terminal/helper";
import { useNewTerminal } from "../terminal/useNewTerminal";
import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { getPaneWidth, setPaneWidth, subscribePanes } from "../../../contexts/panes";
import { places, usePlaces } from "../file/places";
import { getOpenTab, setOpenTab, subscribeOpenTab } from "../../../contexts/webTab";
import { runMenuAction, setMenuRows, useMenuAction } from "../../../shared/desktop/menu";
import { pushToast } from "../../../contexts/toasts";
import { useWindowWidth } from "../../../shared/hooks/useWindowWidth";
import { useSize } from "../../../shared/hooks/useSize";
import { failureProps } from "../../../shared/lib/ux/moduleState";
import { formatAge } from "../../../shared/lib/ux/time";
import type { Action, ActionList } from "../../../shared/interaction/actions";
import { useDragReorder } from "../../../shared/interaction/useDragReorder";
import { tabMarkdown } from "../../../shared/lib/content/linkMarkdown";
import { FADE, listSwitchVariants, SECTION, type ListSwitch } from "../../../shared/motion";
import { Button, IconButton } from "../../../shared/ui/Button";
import { StaleBanner, StateView } from "../../../shared/states/ModuleState";
import { DragGhost } from "../../../shared/ui/DragGhost";
import { AnchoredMenu } from "../../../shared/overlay/AnchoredMenu";
import { Icon } from "../../../shared/ui/Icon";
import { Skeleton } from "../../../shared/ui/Skeleton";
import { Splitter, useSplit } from "../../../shared/ui/Splitter";
import type { NasWebFolder, NasWebTab, NasWebTree, NasWebWorkspace } from "../../../types/nas";
import { isPendingWorkspace, mintPendingWorkspaceId } from "../data/newWorkspace";
import { webOutbox } from "../data/webOutbox";
import { folderActions, tabActions, workspaceActions, type WebActionHandlers } from "../actions";
import { isUnsupported, useWebTree } from "../data/useWebTree";
import { failureWords, useWebActions } from "../data/useWebActions";
import { tabCard, workspaceTip } from "../tips";
import { TabCard } from "./tabCard";
import { agentTabGroups, folderIdOf, folderTabs, rootEntries, type RootEntry, isSystemOwned as isSystemOwnedWorkspace, tabName, tabsOf, workspacesOf, type Tier } from "../tree";
import { useMountFlash } from "../../../shared/diagnostics/flash";
import { Expandable } from "../../../shared/ui/Expandable";
import { DeleteDialog, FieldDialog, MoveDialog, type FieldAsk, type MoveAsk } from "./dialogs";
import { isDroppable, markOf, parseDrop, planDrop, type DropPlan, type DropTarget } from "./drag";
import { SIDEBAR_WIDTH_KEY, sidebarBounds, workspacesMaxHeight } from "./layout";
import { NewWorkspaceCard } from "./newWorkspace";
import { DEFAULT_NAME, IDLE, stepNewRow, type NewRow, type NewRowEvent } from "./newWorkspaceRow";
import { AgentTabRow, AgentWorkspaceRow, TabRow, WorkspaceRow, type RowDrag } from "./rows";
import { selectedWorkspace, useOpenFolders, useSidebarChoices } from "./state";
import { FolderRow } from "./folderRow";

const NO_TREE: NasWebTree = { rev: 0, workspaces: [], folders: [], tabs: [] };
/** How long a dragged tab rests over a closed folder before it opens, in ms. */
const SPRING_OPEN_MS = 600;
/** How often the expiry words are re-read, in ms. */
const TICK_MS = 30_000;

/** Runs the named action of a list when it can run: the keyboard's way to the same moves a menu offers. */
function runAction(list: ActionList, id: string): void {
  const action = list.find((entry): entry is Action => entry !== "separator" && entry.id === id);
  if (action !== undefined && action.disabledReason === undefined) {
    void action.run();
  }
}

/** Arrow keys, Home and End move focus among the rows (`data-nav`) of a list. */
function navigate(event: KeyboardEvent<HTMLElement>): void {
  if (event.altKey || event.metaKey || event.ctrlKey || !["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) {
    return;
  }
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-nav]")];
  const at = rows.indexOf(document.activeElement as HTMLElement);
  if (at < 0) {
    return;
  }
  event.preventDefault();
  const to = event.key === "Home" ? 0 : event.key === "End" ? rows.length - 1 : Math.max(0, Math.min(rows.length - 1, at + (event.key === "ArrowUp" ? -1 : 1)));
  rows[to]?.focus();
}

/** The folder the tab `id` sits in, null when it is at a root or there is no such tab. */
function tabFolder(tree: NasWebTree, id: string | null): string | null {
  const tab = id === null ? undefined : tree.tabs.find((candidate) => candidate.id === id);
  return tab === undefined ? null : folderIdOf(tab);
}

/** What a drag under way says about itself while it hovers: what release would do, or why it would not. */
function dragHint(ghostId: string, plan: DropPlan | null): string {
  if (plan !== null) {
    return plan.hint;
  }
  const kind = parseDrop(ghostId)?.kind;
  return kind === "tab" ? "Drop between tabs, on a folder, or on a workspace to move it" : kind === "folder" ? "Drop on another folder to put it there" : "Drop between workspaces";
}

/** The sidebar's one line of heading: the name of the workspace on show, and, while the pointer or the keyboard is on it, the plus that makes something new in it. */
function Header({ title, onNew }: { title: string; onNew?: (anchor: DOMRect) => void }) {
  return (
    <div className="web-section flex h-10 flex-none items-center pr-2 pl-4">
      <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-ink-muted">{title}</span>
      {onNew === undefined ? null : <IconButton icon="plus" label="New…" size={24} iconSize={14} className="web-quiet flex-none text-ink-muted" aria-haspopup="menu" onClick={(event) => onNew(event.currentTarget.getBoundingClientRect())} />}
    </div>
  );
}

export { TabMark } from "./rows";
export { markPlan, type MarkPlan, type TypeGlyph } from "./tabMark";

/**
 * The system sidebar, on the right of the app: the chosen workspace's tabs (pinned above a line, then its folders, then the temporary tabs) over the flat list of
 * the user's workspaces. A tab is marked by its type. Every row can be dragged (to reorder, pin, move a tab into or out of a folder or to another workspace) and every drag has a menu or key path; deleting
 * and moving across profiles go through dialogs that say what they cost. The last row of the workspaces list is the Agents folder (the shared Expandable), an animated dropdown of grayed, system-owned agent workspaces; choosing one shows its live tabs in the tab list like any workspace's, and nothing can be done to them. The sidebar shows a state of its own while loading,
 * offline, unsupported or failed.
 */
export function WebSidebar() {
  useMountFlash("sidebar");
  const { query, state } = useWebTree();
  const web = useWebActions();
  const newTerminal = useNewTerminal();
  const [ending, setEnding] = useState<NasWebTab | null>(null);
  const choices = useSidebarChoices();
  const choicesRef = useRef(choices);
  choicesRef.current = choices;
  const newRowRef = useRef<NewRow>(IDLE);
  const windowWidth = useWindowWidth();
  const railWidth = useSyncExternalStore(subscribePanes, () => getPaneWidth("rail"));
  const room = windowWidth - railWidth;
  const split = useSplit({ storageKey: SIDEBAR_WIDTH_KEY, container: room, bounds: sidebarBounds, side: "end" });
  const [bodyRef, body] = useSize<HTMLDivElement>();
  const [now, setNow] = useState(() => Date.now());
  const [field, setField] = useState<FieldAsk | null>(null);
  const [removal, setRemoval] = useState<NasWebWorkspace | null>(null);
  const [moving, setMoving] = useState<MoveAsk | null>(null);
  const [agentsOpen, setAgentsOpen] = useState(false);
  const openFolders = useOpenFolders();
  const [namingFolder, setNamingFolder] = useState<string | null>(null);
  const [newAnchor, setNewAnchor] = useState<DOMRect | null>(null);
  const [newRow, setNewRow] = useState<NewRow>(IDLE);
  /** The workspace that was on show when the plus was pressed, so Escape can put it back. */
  const beforeNew = useRef<string | null>(null);
  /** Steps the new workspace's card. Committing it makes the workspace under the card's own temporary id (the card does not change); once the box answers, the choice follows to the box's id and a blank tab opens there. Escape takes the card away and returns to the workspace it came from. */
  const sendNewRow = (event: NewRowEvent) => {
    const step = stepNewRow(newRowRef.current, event);
    newRowRef.current = step.row;
    setNewRow(step.row);
    if (step.create !== undefined) {
      web.createWorkspace(
        step.create.name,
        (pendingId, id) => {
          if (choicesRef.current.chosen === pendingId) {
            choicesRef.current.choose(id);
            void web
              .createTab(id, "about:blank")
              .then((created) => choicesRef.current.chosen === id && setOpenTab(created.id))
              .catch(failed("Couldn’t open a tab"));
          }
        },
        step.create.id,
      );
    }
    if (step.cancelled && beforeNew.current !== null) {
      choices.choose(beforeNew.current);
    }
  };

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    setPaneWidth("web", split.width);
  }, [split.width]);
  useEffect(() => () => setPaneWidth("web", 0), []);

  const openId = useSyncExternalStore(subscribeOpenTab, getOpenTab);
  const baseTree = state.kind === "ready" ? state.data : NO_TREE;
  const naming = newRow.mode === "naming" ? newRow : null;
  const tree = naming === null ? baseTree : { ...baseTree, workspaces: [...baseTree.workspaces, { id: naming.id, name: naming.text.trim() === "" ? DEFAULT_NAME : naming.text, order: workspacesOf(baseTree).length, created_at: "" }] };
  const mine = workspacesOf(tree);
  const groups = agentTabGroups(tree);
  const workspaceId = selectedWorkspace(tree, choices.chosen, choices.agentChosen);
  const workspace = tree.workspaces.find((candidate) => candidate.id === workspaceId) ?? null;
  const tabs = workspace === null ? { pinned: [], temporary: [] } : tabsOf(tree, workspace.id);
  const agentMode = workspace !== null && groups.some((group) => group.workspace.id === workspace.id);
  const agentTabs = agentMode ? [...tabs.pinned, ...tabs.temporary] : [];
  const flat = [...mine, ...groups.map((group) => group.workspace)].map((candidate) => candidate.id);
  const previous = useRef(workspaceId);
  const direction: 1 | -1 = previous.current !== null && workspaceId !== null && flat.indexOf(workspaceId) < flat.indexOf(previous.current) ? -1 : 1;
  useEffect(() => {
    previous.current = workspaceId;
  }, [workspaceId]);
  const switching: ListSwitch = { direction };
  const openFolder = tabFolder(tree, openId);
  useEffect(() => {
    if (openFolder !== null) openFolders.set(openFolder, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openFolder]);

  const planFor = (id: string, target: DropTarget, edge: "before" | "after") => planDrop(tree, id, target, edge);
  const perform = (plan: DropPlan | null) => {
    if (plan === null || plan.kind === "blocked") return;
    if (plan.kind === "tab-place") {
      void web.placeTab(plan.tab, plan.tier, plan.index, plan.folder);
      if (plan.folder !== null) openFolders.set(plan.folder, true);
    } else if (plan.kind === "tab-move") setMoving({ tab: tree.tabs.find((tab) => tab.id === plan.tab)!, to: plan.workspace });
    else if (plan.kind === "folder-place") void web.placeFolder(plan.folder, plan.tier, plan.index);
    else void web.placeWorkspace(plan.workspace, plan.index);
  };
  const dragging = useDragReorder<DropTarget>({
    parseTarget: parseDrop,
    canDrop: (id, target, edge) => isDroppable(planFor(id, target, edge)),
    onDrop: (id, target, edge) => perform(planFor(id, target, edge)),
    link: (id) => {
      const held = parseDrop(id);
      const tab = held?.kind === "tab" ? tree.tabs.find((candidate) => candidate.id === held.id) : undefined;
      return tab === undefined ? null : { label: tabName(tab), markdown: tabMarkdown(tab.id, tabName(tab)) };
    },
  });
  const ghost = dragging.ghost;
  const plan = ghost === null || ghost.target === null ? null : planFor(ghost.id, ghost.target, ghost.edge ?? "after");
  const drag: RowDrag = {
    ghost,
    onPointerDown: dragging.onPointerDown,
    wasDragged: dragging.wasDragged,
    markOf: (kind, id) => markOf(ghost?.over ?? null, ghost?.edge ?? null, plan, kind, id),
  };

  const hovered = ghost?.over?.kind === "folder" && parseDrop(ghost.id)?.kind === "tab" ? ghost.over.id : null;
  useEffect(() => {
    if (hovered === null || openFolders.isOpen(hovered)) {
      return undefined;
    }
    const timer = setTimeout(() => openFolders.set(hovered, true), SPRING_OPEN_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hovered]);

  const failed = (title: string) => (error: unknown) => pushToast({ key: `web:${title}`, tone: "error", title, body: failureWords(error) });
  const newTabIn = (target: NasWebWorkspace, folder: NasWebFolder | null) =>
    void web
      .createTab(target.id, "about:blank", undefined, folder?.id ?? null)
      .then((created) => {
        if (folder !== null) openFolders.set(folder.id, true);
        setOpenTab(created.id);
      })
      .catch(failed("Couldn’t open a tab"));
  const newTerminalIn = (target: NasWebWorkspace, folder: NasWebFolder | null) => {
    if (folder !== null) openFolders.set(folder.id, true);
    void newTerminal({ workspace: target.id, folder: folder?.id ?? null });
  };
  const newTab = (target: NasWebWorkspace) => newTabIn(target, null);
  const newFolder = (target: NasWebWorkspace) =>
    void web
      .createFolder(target.id, "New folder")
      .then((folder) => {
        openFolders.set(folder.id, true);
        setNamingFolder(folder.id);
      })
      .catch(failed("Couldn’t make the folder"));
  const nameFolder = (folder: NasWebFolder, name: string | null) => {
    setNamingFolder(null);
    const trimmed = name?.trim() ?? "";
    if (trimmed !== "" && trimmed !== folder.name) {
      void web.renameFolder(folder.id, trimmed).catch(failed("Couldn’t rename the folder"));
    }
  };
  /** A tab that was open and is closed or deleted from the sidebar leaves the page region empty: closing never opens, let alone loads, another tab. */
  const leave = (tab: NasWebTab) => {
    if (getOpenTab() === tab.id) {
      setOpenTab(null);
    }
  };
  const reopenable = places.lastClosed(new Set(tree.tabs.filter((candidate) => candidate.workspace_id === workspaceId && candidate.kind !== "web").map((candidate) => candidate.id)));
  useMenuAction("tab.reopen", () => (places.show(reopenable!), setOpenTab(reopenable!)), reopenable !== undefined);
  const handlers: WebActionHandlers = {
    newTab,
    rename: (target) => setField({ title: "Rename workspace", label: "Name", initial: target.name, confirm: "Rename", submit: (value) => web.renameWorkspace(target.id, value) }),
    remove: setRemoval,
    moveTab: (tab) => setMoving({ tab }),
    closeTab: (tab) =>
      tab.kind !== "web"
        ? (places.hide(tab.id), leave(tab))
        : void web
        .closeTab(tab.id)
        .then((closed) => (closed ? leave(tab) : pushToast({ key: `web-close:${tab.id}`, tone: "info", title: "The page asked to stay open", body: "Open the tab to answer it." })))
        .catch(failed("Couldn’t close the tab")),
    deleteTab: (tab) =>
      tab.kind === "terminal" && tab.terminal?.busy === true
        ? setEnding(tab)
        : void web
            .deleteTab(tab)
            .then(() => leave(tab))
            .catch(failed("Couldn’t delete the tab")),
    renameTab: (tab) => setField({ title: tab.kind === "terminal" ? "Rename terminal" : "Rename tab", label: "Name", initial: tab.title, confirm: "Rename", submit: (value) => web.renameTab(tab.id, value) }),
    placeWorkspace: (id, index) => void web.placeWorkspace(id, index),
    placeTab: (id, tier, index, folder) => void web.placeTab(id, tier, index, folder),
    newTabIn,
    newTerminalIn,
    newFolder,
    renameFolder: (folder) => setNamingFolder(folder.id),
    deleteFolder: (folder) => void web.deleteFolder(folder.id).catch(failed("Couldn’t delete the folder")),
    placeFolder: (id, tier, index) => void web.placeFolder(id, tier, index),
    openTab: (tab) => setOpenTab(tab.id),
    updatePinned: (tab) => void web.updatePinned(tab),
  };

  const dialogs = (
    <>
      <FieldDialog ask={field} onClose={() => setField(null)} />
      <DeleteDialog
        tree={tree}
        ask={removal}
        onClose={() => setRemoval(null)}
        onDelete={(target) => web.deleteWorkspace(target.id)}
      />
      <ConfirmDialog
        open={ending !== null}
        title="End this shell?"
        detail={ending !== null && helperOf(ending) !== null ? "Ends the helper’s shell. The helper starts a new one at its next step." : "Closing the tab ends its shell and everything running in it."}
        confirmLabel="End shell"
        icon="close"
        onCancel={() => setEnding(null)}
        onConfirm={() => {
          const tab = ending!;
          setEnding(null);
          void web
            .deleteTab(tab)
            .then(() => leave(tab))
            .catch(failed("Couldn’t end the shell"));
        }}
      />
      <MoveDialog
        tree={tree}
        ask={moving}
        onClose={() => setMoving(null)}
        onMove={async (tab, to) => {
          await web.moveTab(tab.id, to);
          choices.choose(to);
        }}
      />
    </>
  );

  /** The plus: a new card is at the end of the list in naming mode, chosen, with the page region emptied. */
  const newWorkspace = () => {
    if (newRowRef.current.mode !== "idle") return;
    const id = mintPendingWorkspaceId();
    beforeNew.current = workspaceId;
    setOpenTab(null);
    sendNewRow({ type: "open", id });
    choices.choose(id);
  };
  const placeOfFile = usePlaces();
  const cardOf = (tab: NasWebTab) => <TabCard tab={tab} card={tabCard(tab, { now, here: { file: placeOfFile(tab.id) } })} />;
  const kindOfFailure = state.kind === "error" && isUnsupported(state.error) ? "unsupported" : state.kind === "empty" && naming !== null ? "ready" : state.kind;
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
          <Button tone="quiet" size="sm" icon="plus" onClick={newWorkspace}>
            New workspace
          </Button>
        </div>
      );
      break;
    default:
      content = null;
  }

  const tabRow = (tab: NasWebTab) => {
    const list = () => tabActions(tree, tab, handlers);
    return <TabRow key={tab.id} tab={tab} here={{ file: placeOfFile(tab.id) }} tip={cardOf(tab)} actions={list} drag={drag} onClose={() => handlers.closeTab(tab)} onDelete={() => handlers.deleteTab(tab)} onHome={() => void (setOpenTab(tab.id), web.goHome(tab)).catch(failed("Couldn’t go to the pinned page"))} onNudge={(delta) => runAction(list(), delta < 0 ? "move-up" : "move-down")} />;
  };
  const folderRowOf = (member: NasWebFolder) => {
    const rows = folderTabs(tree, member.workspace_id, member.id);
    const list = () => folderActions(tree, workspace!, member, handlers);
    return (
      <FolderRow
        key={member.id}
        folder={member}
        count={rows.length}
        open={openFolders.isOpen(member.id)}
        holdsOpenTab={rows.some((row) => row.id === openId)}
        renaming={namingFolder === member.id}
        actions={list}
        drag={drag}
        onToggle={() => openFolders.toggle(member.id)}
        onName={(name) => nameFolder(member, name)}
        onRename={() => setNamingFolder(member.id)}
        onNudge={(delta) => runAction(list(), delta < 0 ? "move-up" : "move-down")}
      >
        {rows.length === 0 ? [<span key="empty" className="block px-3 py-1.5 text-[12.5px] text-ink-faint">Empty</span>] : rows.map(tabRow)}
      </FolderRow>
    );
  };
  const zoneMark = (zone: Tier) => (drag.markOf("zone", zone).hot === true ? "" : undefined);
  const root = workspace === null ? { pinned: [], temporary: [] } : rootEntries(tree, workspace.id);
  const entryRow = (entry: RootEntry) => (entry.kind === "tab" ? tabRow(entry.tab) : folderRowOf(entry.folder));
  const emptyTabs = workspace !== null && root.pinned.length + root.temporary.length === 0;
  const dragsTab = ghost !== null && parseDrop(ghost.id)?.kind === "tab";
  const keepRoom = dragsTab ? 32 : undefined;
  const workspaceRow = (member: NasWebWorkspace) => {
    if (isPendingWorkspace(member.id)) {
      const failedCreate = webOutbox.creatingWorkspaces().some((entry) => entry.workspace.id === member.id && entry.failed);
      const asking = naming !== null && naming.id === member.id ? { text: naming.text, onType: (text: string) => sendNewRow({ type: "type", text }), onSubmit: () => sendNewRow({ type: "submit" }), onCancel: () => sendNewRow({ type: "cancel" }), onAway: () => sendNewRow({ type: "away" }) } : null;
      return <NewWorkspaceCard key={member.id} workspace={member} naming={asking} failed={failedCreate} selected={member.id === workspaceId} onChoose={() => choices.choose(member.id)} onRetry={() => webOutbox.retry()} onDiscard={() => webOutbox.discard(member.id)} />;
    }
    const memberList = () => workspaceActions(tree, member, handlers);
    return <WorkspaceRow key={member.id} workspace={member} live={tree.tabs.filter((candidate) => candidate.workspace_id === member.id && candidate.state === "live").length} tip={workspaceTip(tree, member)} selected={member.id === workspaceId} actions={memberList} drag={drag} onChoose={() => choices.choose(member.id)} onNudge={(delta) => runAction(memberList(), delta < 0 ? "move-up" : "move-down")} />;
  };
  const agentWorkspaceRow = (member: NasWebWorkspace) => <AgentWorkspaceRow key={member.id} workspace={member} tip={["Agent: " + member.name, "Pages its helpers have open", "Tabs close an hour after their last use"]} selected={member.id === workspaceId} onChoose={() => choices.chooseAgent(member.id)} />;
  const agentRow = (tab: NasWebTab) => <AgentTabRow key={tab.id} tab={tab} tip={cardOf(tab)} actions={() => tabActions(tree, tab, handlers)} />;
  const openTree = openId === null ? undefined : tree.tabs.find((candidate) => candidate.id === openId);
  const targets = openTree === undefined || isSystemOwnedWorkspace(tree, openTree.workspace_id) ? [] : mine.filter((candidate) => candidate.id !== openTree.workspace_id && !isPendingWorkspace(candidate.id));
  useEffect(() => setMenuRows("workspaces", targets.map((candidate) => ({ arg: candidate.id, text: candidate.name }))), [targets.map((candidate) => candidate.id + candidate.name).join("\n")]);
  useMenuAction("terminal.new", () => void newTerminal(), workspace !== null && !isPendingWorkspace(workspace.id));
  useMenuAction("tab.new", () => workspace !== null && newTab(workspace), workspace !== null && !isPendingWorkspace(workspace.id) && openId === null);
  useMenuAction("workspace.new", newWorkspace, state.kind === "ready" || state.kind === "empty");
  useMenuAction(
    "tab.moveTo",
    (to) => {
      if (openId !== null && to !== undefined) {
        void web.moveTab(openId, to).catch(failed("Couldn’t move the tab"));
      }
    },
    targets.length > 0,
  );

  return (
    <aside className="web-side" data-region="sidebar" style={{ width: split.width }} aria-label="Browser workspaces">
      <Splitter split={split} label="Resize browser sidebar" />
      <Header title={workspace?.name ?? "Browser"} onNew={workspace === null || agentMode || isPendingWorkspace(workspace.id) || content !== null ? undefined : setNewAnchor} />
      {state.kind === "ready" && state.stale !== null ? <div className="px-2 pb-2"><StaleBanner text={`Showing what Nas reported ${formatAge(new Date(state.stale.since).toISOString(), now)} ago`} onRetry={() => void query.refetch()} /></div> : null}
      <div ref={bodyRef} className="flex min-h-0 flex-1 flex-col">
        {content !== null ? (
          <div className="flex min-h-0 flex-1 flex-col">{content}</div>
        ) : (
          <>
            <div className="relative min-h-0 flex-1 overflow-hidden">
              <AnimatePresence initial={false} mode="popLayout" custom={switching}>
                <motion.div key={workspaceId ?? "none"} custom={switching} variants={listSwitchVariants} initial="enter" animate="show" exit="leave" className="scroll absolute inset-0 flex flex-col px-2 pb-2" role="list" aria-label="Tabs" onKeyDown={navigate}>
                  {agentMode ? (
                    <>
                      <div className="flex flex-none flex-col"><AnimatePresence initial={false}>{agentTabs.map(agentRow)}</AnimatePresence></div>
                      {agentTabs.length === 0 ? <span className="px-3 py-3 text-[12.5px] text-ink-faint">No live tabs</span> : null}
                    </>
                  ) : (
                    <>
                      <div className="web-zone flex flex-none flex-col" data-drop="zone:pinned" data-hot={zoneMark("pinned")} style={{ minHeight: keepRoom }}>
                        <AnimatePresence initial={false}>{root.pinned.map(entryRow)}</AnimatePresence>
                      </div>
                      <div role="separator" aria-hidden className="mx-2 my-1.5 h-px flex-none bg-rule" />
                      {workspace === null || isPendingWorkspace(workspace.id) ? null : (
                        <button type="button" data-nav="" onClick={() => newTab(workspace)} className="web-row ui-trans ui-hover-fill text-ink-muted outline-none">
                          <span className="flex size-4 flex-none items-center justify-center">
                            <Icon name="plus" size={15} />
                          </span>
                          <span className="web-title text-[13.5px]">New tab</span>
                        </button>
                      )}
                      <div className="web-zone flex flex-none flex-col" data-drop="zone:temporary" data-hot={zoneMark("temporary")} style={{ minHeight: keepRoom }}>
                        <AnimatePresence initial={false}>{root.temporary.map(entryRow)}</AnimatePresence>
                      </div>
                      {emptyTabs ? <span className="px-3 py-3 text-[12.5px] text-ink-faint">No tabs open in this workspace</span> : null}
                    </>
                  )}
                </motion.div>
              </AnimatePresence>
            </div>
            <div className="web-section relative flex flex-none flex-col border-t border-rule" style={{ maxHeight: workspacesMaxHeight(body.height) }}>
              <div className="flex h-8 flex-none items-center gap-1 pr-2 pl-4">
                <AnimatePresence initial={false} mode="wait">
                  <motion.span key={ghost === null ? "label" : "hint"} {...FADE} className={`min-w-0 flex-1 ${ghost === null ? "text-[12.5px] font-semibold text-ink-muted" : `line-clamp-2 text-[12px] leading-4 ${plan !== null && !isDroppable(plan) ? "text-[var(--due-ink)]" : "text-ink-muted"}`}`} aria-live="polite">
                    {ghost === null ? "Workspaces" : dragHint(ghost.id, plan)}
                  </motion.span>
                </AnimatePresence>
                {ghost === null ? <IconButton icon="plus" label="New workspace" size={24} iconSize={14} className="flex-none text-ink-muted" disabled={naming !== null} onClick={newWorkspace} /> : null}
              </div>
              <div className="scroll flex min-h-0 flex-col gap-1 px-2 pt-0.5 pb-2.5" role="tree" aria-label="Workspaces" onKeyDown={navigate}>
                <AnimatePresence initial={false}>{mine.map(workspaceRow)}</AnimatePresence>
                <AnimatePresence initial={false}>
                  {groups.length === 0 ? null : (
                    <motion.div key="agents" {...SECTION} data-agent-folder="" className="flex flex-none flex-col overflow-hidden">
                      <Expandable look="folder" title="Agents" trailing={groups.length} open={agentsOpen} onToggle={() => setAgentsOpen((held) => !held)}>
                        {groups.map((group) => agentWorkspaceRow(group.workspace))}
                      </Expandable>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </>
        )}
      </div>
      {ghost === null ? null : <DragGhost label={ghost.label} x={ghost.x} y={ghost.y} blocked={ghost.target !== null && ghost.over === null} />}
      <AnchoredMenu
        anchor={newAnchor}
        onClose={() => setNewAnchor(null)}
        width={190}
        actions={workspace === null ? [] : [{ id: "new-tab", label: "New tab", icon: "plus", run: () => newTab(workspace) }, { id: "new-terminal", label: "New terminal", icon: "terminal", shortcut: "ctrl+`", run: () => newTerminalIn(workspace, null) }, { id: "new-folder", label: "New folder", icon: "folder", run: () => newFolder(workspace) }, "separator", { id: "open-file", label: "Open file…", shortcut: "mod+o", run: () => void runMenuAction("file.quickOpen") }]}
      />
      {dialogs}
    </aside>
  );
}
