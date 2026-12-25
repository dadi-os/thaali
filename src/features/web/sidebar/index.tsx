import { ConfirmDialog } from "../../../shared/overlay/ConfirmDialog";
import { helperOf } from "../terminal/helper";
import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { getPaneWidth, setPaneWidth, subscribePanes } from "../../../contexts/panes";
import { places, usePlaces } from "../file/places";
import { getOpenTab, setOpenTab, subscribeOpenTab } from "../../../contexts/webTab";
import { setMenuRows, useMenuAction } from "../../../shared/desktop/menu";
import { pushToast } from "../../../contexts/toasts";
import { useWindowWidth } from "../../../shared/hooks/useWindowWidth";
import { useSize } from "../../../shared/hooks/useSize";
import { failureProps } from "../../../shared/lib/ux/moduleState";
import { formatAge } from "../../../shared/lib/ux/time";
import { useContextActions } from "../../../shared/interaction/contextMenu";
import type { Action, ActionList } from "../../../shared/interaction/actions";
import { useDragReorder } from "../../../shared/interaction/useDragReorder";
import { tabMarkdown } from "../../../shared/lib/content/linkMarkdown";
import { listSwitchVariants, SECTION, type ListSwitch } from "../../../shared/motion";
import { Button, IconButton } from "../../../shared/ui/Button";
import { Icon } from "../../../shared/ui/Icon";
import { StaleBanner, StateView } from "../../../shared/states/ModuleState";
import { DragGhost } from "../../../shared/ui/DragGhost";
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
import { agentTabGroups, folderIdOf, folderTabs, foldersOf, rootEntries, type RootEntry, isSystemOwned as isSystemOwnedWorkspace, tabName, tabsOf, uniqueName, workspacesOf, type Tier } from "../tree";
import { useMountFlash } from "../../../shared/diagnostics/flash";
import { Tree, type TreeRowData } from "../../../shared/components/Tree";
import { DeleteDialog, MoveDialog, type MoveAsk } from "./dialogs";
import { isDroppable, markOf, parseDrop, planDrop, type DropPlan, type DropTarget } from "./drag";
import { SIDEBAR_WIDTH_KEY, sidebarBounds, workspacesMaxHeight } from "./layout";
import { NewWorkspaceCard } from "./newWorkspace";
import { DEFAULT_NAME, IDLE, stepNewRow, type NewRow, type NewRowEvent } from "./newWorkspaceRow";
import { AgentTabRow, AgentWorkspaceRow, dragAttrs, TabRow, WorkspaceRow, type RowDrag } from "./rows";
import { selectedWorkspace, useOpenFolders, useSidebarChoices } from "./state";
import { InlineName } from "../../../shared/ui/InlineName";
import { onPageDown } from "../local/store";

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

/** The sidebar's one line of heading: the name of the workspace on show and, always, its one button: a new folder (a folder with a plus). */
/** The sidebar's heading: the chosen workspace's name; while the workspaces are loading a quiet bar the width of a name stands in for it, and with none chosen it is blank. */
function Header({ title, loading, onNewFolder }: { title: string | null; loading: boolean; onNewFolder?: () => void }) {
  return (
    <div className="web-section flex h-10 flex-none items-center gap-0.5 pr-2 pl-4">
      <span className="flex min-w-0 flex-1 items-center truncate text-[12.5px] font-semibold text-ink-muted">{title ?? (loading ? <Skeleton width={72} height={11} radius={4} /> : null)}</span>
      {onNewFolder === undefined ? null : <IconButton icon="folderPlus" label="New folder" title="New folder" size={24} iconSize={15} className="flex-none text-ink-muted hover:text-ink focus-visible:text-ink" onClick={onNewFolder} />}
    </div>
  );
}

export { TabMark } from "./rows";
export { markPlan, type MarkPlan, type TypeGlyph } from "./tabMark";

/**
 * The system sidebar, on the right of the app: the chosen workspace's tabs (pinned tabs and folders above a line, then the temporary tabs) over the flat list of
 * the user's workspaces. A tab is marked by its type. Every row can be dragged (to reorder, pin, move a tab into or out of a folder or to another workspace) and every drag has a menu or key path; deleting
 * and moving across profiles go through dialogs that say what they cost. The last row of the workspaces list is the Agents folder (the shared Expandable), an animated dropdown of grayed, system-owned agent workspaces; choosing one shows its live tabs in the tab list like any workspace's, and nothing can be done to them. The sidebar shows a state of its own while loading,
 * offline, unsupported or failed.
 */
export function WebSidebar() {
  useMountFlash("sidebar");
  const { query, state } = useWebTree();
  const web = useWebActions();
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
  const [removal, setRemoval] = useState<NasWebWorkspace | null>(null);
  const [moving, setMoving] = useState<MoveAsk | null>(null);
  const [agentsOpen, setAgentsOpen] = useState(false);
  const openFolders = useOpenFolders();
  /** The row whose name is being typed over in place: a folder (a new one is made under "New folder" and named here), a workspace or a tab. */
  const [renaming, setRenaming] = useState<{ kind: "folder" | "workspace" | "tab"; id: string } | null>(null);
  const renamingOf = (kind: "folder" | "workspace" | "tab", id: string, submit: (name: string) => Promise<unknown>) =>
    renaming?.kind === kind && renaming.id === id ? { onSubmit: (name: string) => submit(name).then(() => setRenaming(null)), onCancel: () => setRenaming(null) } : null;
  const [newRow, setNewRow] = useState<NewRow>(IDLE);
  /** Steps the new workspace's card. Committing it makes the workspace under the card's own temporary id (the card does not change); once the box answers, the choice follows to the box's id and a blank tab opens there. Escape keeps the default name (see stepNewRow). */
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
    else if (plan.kind === "folder-place") void web.placeFolder(plan.folder, plan.index);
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
  const newTab = (target: NasWebWorkspace) =>
    void web
      .createTab(target.id, "about:blank")
      .then((created) => setOpenTab(created.id))
      .catch(failed("Couldn’t open a tab"));
  /** Makes an empty pinned folder at the end of the pinned tier and puts its name in the field, selected: Enter keeps what is typed, Escape keeps the name it came with. */
  const newFolder = (target: NasWebWorkspace) =>
    void web
      .createFolder(target.id, uniqueName("New folder", foldersOf(tree, target.id).map((folder) => folder.name)))
      .then((folder) => {
        openFolders.set(folder.id, true);
        setRenaming({ kind: "folder", id: folder.id });
      })
      .catch(failed("Couldn’t make the folder"));
  /** A tab that was open and is closed or deleted from the sidebar leaves the page region empty: closing never opens, let alone loads, another tab. */
  const leave = (tab: NasWebTab) => {
    if (getOpenTab() === tab.id) {
      setOpenTab(null);
    }
  };
  const reopenable = places.lastClosed(new Set(tree.tabs.filter((candidate) => candidate.workspace_id === workspaceId && candidate.kind !== "web").map((candidate) => candidate.id)));
  useMenuAction("tab.reopen", () => (places.show(reopenable!), setOpenTab(reopenable!)), reopenable !== undefined);
  const handlers: WebActionHandlers = {
    rename: (target) => setRenaming({ kind: "workspace", id: target.id }),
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
    renameTab: (tab) => setRenaming({ kind: "tab", id: tab.id }),
    placeWorkspace: (id, index) => void web.placeWorkspace(id, index),
    placeTab: (id, tier, index, folder) => void web.placeTab(id, tier, index, folder),
    renameFolder: (folder) => setRenaming({ kind: "folder", id: folder.id }),
    deleteFolder: (folder) => void web.deleteFolder(folder.id).catch(failed("Couldn’t delete the folder")),
    placeFolder: (id, index) => void web.placeFolder(id, index),
    openTab: (tab) => setOpenTab(tab.id),
    updatePinned: (tab) => void web.updatePinned(tab),
  };

  const dialogs = (
    <>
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
            <StateView dense kind="empty" title="No workspaces yet" detail="Each workspace keeps its own tabs and sign-ins" />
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
    const renamable = list().some((action) => action !== "separator" && action.id === "rename" && action.disabledReason === undefined);
    return <TabRow key={tab.id} tab={tab} here={{ file: placeOfFile(tab.id) }} tip={cardOf(tab)} actions={list} drag={drag} renaming={renamingOf("tab", tab.id, (name) => web.renameTab(tab.id, name))} onRename={renamable ? () => handlers.renameTab(tab) : undefined} onClose={() => handlers.closeTab(tab)} onDelete={() => handlers.deleteTab(tab)} onHome={() => void (setOpenTab(tab.id), web.goHome(tab)).catch(failed("Couldn’t go to the pinned page"))} onNudge={(delta) => runAction(list(), delta < 0 ? "move-up" : "move-down")} />;
  };
  const zoneMark = (tier: Tier) => (drag.markOf("zone", tier).hot === true ? "" : undefined);
  const dragsTab = ghost !== null && parseDrop(ghost.id)?.kind === "tab";
  const keepRoom = dragsTab ? 32 : undefined;
  const folderContext = useContextActions((target) => {
    const id = target.closest("[data-folder]")?.getAttribute("data-folder");
    const member = id === null || id === undefined ? undefined : tree.folders.find((candidate) => candidate.id === id);
    return member === undefined ? null : folderActions(tree, member, handlers);
  });
  /** The folder as a row of the shared Tree, and its tabs under it while it is open: a row that does nothing a menu or key does not also offer. */
  const folderRows = (member: NasWebFolder): TreeRowData[] => {
    const members = folderTabs(tree, member.workspace_id, member.id);
    const open = openFolders.isOpen(member.id);
    const list = () => folderActions(tree, member, handlers);
    const naming = renamingOf("folder", member.id, (name) => web.renameFolder(member.id, name));
    const { onPointerDown, ...attrs } = dragAttrs(drag, "folder", member.id, member.name);
    return [
      {
        id: `folder:${member.id}`,
        depth: 0,
        label: naming !== null ? <InlineName value={member.name} label="Folder name" maxLength={80} away={onPageDown} onSubmit={naming.onSubmit} onCancel={naming.onCancel} /> : <span dir="auto">{member.name}</span>,
        icon: <Icon name={open ? "folderOpen" : "folder"} size={16} />,
        trailing: members.length === 0 ? undefined : members.length,
        expandable: true,
        open,
        selected: members.some((row) => row.id === openId) && !open,
        props: {
          ...attrs,
          className: "web-row",
          onPointerDown,
          onKeyDown: (event) => {
            if (naming !== null) {
              return;
            }
            if (event.key === "F2") {
              event.preventDefault();
              setRenaming({ kind: "folder", id: member.id });
            } else if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
              event.preventDefault();
              runAction(list(), event.key === "ArrowUp" ? "move-up" : "move-down");
            }
          },
          "data-folder": member.id,
        },
      },
      ...(open ? (members.length === 0 ? [{ id: `empty:${member.id}`, depth: 1, kind: "empty" as const }] : members.map((tab) => ({ id: `tab:${tab.id}`, depth: 1, kind: "row" as const, body: tabRow(tab) }))) : []),
    ];
  };
  const entryRows = (entries: RootEntry[]): TreeRowData[] => entries.flatMap((entry) => (entry.kind === "tab" ? [{ id: `tab:${entry.tab.id}`, depth: 0, kind: "row" as const, body: tabRow(entry.tab) }] : folderRows(entry.folder)));
  /** A tier of the list: its tabs and folders as one ordered Tree, the zone a dragged row can be dropped on. */
  const zone = (tier: Tier, entries: RootEntry[]) => (
    <Tree
      semantics="rows"
      animated
      chevrons={false}
      label={tier === "pinned" ? "Pinned tabs" : "Tabs"}
      rows={entryRows(entries)}
      rowHeight="var(--web-row-h)"
      glyph={16}
      text="text-[13.5px]"
      containerProps={{ ...folderContext, className: "web-zone flex-none", "data-drop": `zone:${tier}`, "data-hot": zoneMark(tier), style: { minHeight: keepRoom } }}
      onActivate={(id) => id.startsWith("folder:") && !drag.wasDragged() && openFolders.toggle(id.slice("folder:".length))}
      onToggle={(id) => openFolders.toggle(id.slice("folder:".length))}
    />
  );
  const root = workspace === null ? { pinned: [], temporary: [] } : rootEntries(tree, workspace.id);
  const emptyTabs = workspace !== null && root.pinned.length + root.temporary.length === 0;
  const workspaceRow = (member: NasWebWorkspace) => {
    if (isPendingWorkspace(member.id)) {
      const failedCreate = webOutbox.creatingWorkspaces().some((entry) => entry.workspace.id === member.id && entry.failed);
      const asking = naming !== null && naming.id === member.id ? { onType: (text: string) => sendNewRow({ type: "type", text }), onSubmit: (name: string) => (sendNewRow({ type: "type", text: name }), sendNewRow({ type: "submit" })) } : null;
      return <NewWorkspaceCard key={member.id} workspace={member} naming={asking} failed={failedCreate} selected={member.id === workspaceId} onChoose={() => choices.choose(member.id)} onRetry={() => webOutbox.retry()} onDiscard={() => webOutbox.discard(member.id)} />;
    }
    const memberList = () => workspaceActions(tree, member, handlers);
    return <WorkspaceRow key={member.id} workspace={member} live={tree.tabs.filter((candidate) => candidate.workspace_id === member.id && candidate.state === "live").length} tip={workspaceTip(tree, member)} selected={member.id === workspaceId} actions={memberList} drag={drag} renaming={renamingOf("workspace", member.id, (name) => web.renameWorkspace(member.id, name))} onRename={() => handlers.rename(member)} onChoose={() => choices.choose(member.id)} onNudge={(delta) => runAction(memberList(), delta < 0 ? "move-up" : "move-down")} />;
  };
  const agentWorkspaceRow = (member: NasWebWorkspace) => <AgentWorkspaceRow key={member.id} workspace={member} tip={["Agent: " + member.name, "Pages its helpers have open", "Tabs close an hour after their last use"]} selected={member.id === workspaceId} onChoose={() => choices.chooseAgent(member.id)} />;
  const agentRow = (tab: NasWebTab) => <AgentTabRow key={tab.id} tab={tab} tip={cardOf(tab)} actions={() => tabActions(tree, tab, handlers)} />;
  const openTree = openId === null ? undefined : tree.tabs.find((candidate) => candidate.id === openId);
  const targets = openTree === undefined || isSystemOwnedWorkspace(tree, openTree.workspace_id) ? [] : mine.filter((candidate) => candidate.id !== openTree.workspace_id && !isPendingWorkspace(candidate.id));
  useEffect(() => setMenuRows("workspaces", targets.map((candidate) => ({ arg: candidate.id, text: candidate.name }))), [targets.map((candidate) => candidate.id + candidate.name).join("\n")]);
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

  const making = workspace === null || agentMode || isPendingWorkspace(workspace.id) || content !== null ? null : workspace;

  return (
    <aside className="web-side" data-region="sidebar" style={{ width: split.width }} aria-label="Workspace sidebar">
      <Splitter split={split} label="Resize sidebar" />
      <Header title={workspace?.name ?? null} loading={state.kind === "loading"} onNewFolder={making === null ? undefined : () => newFolder(making)} />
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
                      {zone("pinned", root.pinned)}
                      <div role="separator" aria-hidden className="mx-2 my-1.5 h-px flex-none bg-rule" />
                      {making === null ? null : (
                        <button type="button" data-nav="" onClick={() => newTab(making)} title="New tab (⌘T)" className="web-row ui-trans ui-hover-fill text-ink-muted outline-none">
                          <span className="flex size-4 flex-none items-center justify-center">
                            <Icon name="plus" size={15} />
                          </span>
                          <span className="web-title text-[13.5px]">New tab</span>
                          <span className="flex-none text-[12px] text-ink-faint">⌘T</span>
                        </button>
                      )}
                      {zone("temporary", root.temporary)}
                      {emptyTabs ? <span className="px-3 py-3 text-[12.5px] text-ink-faint">No tabs open in this workspace</span> : null}
                    </>
                  )}
                </motion.div>
              </AnimatePresence>
            </div>
            <div className="web-section relative flex flex-none flex-col border-t border-rule" style={{ maxHeight: workspacesMaxHeight(body.height) }}>
              <div className="flex h-8 flex-none items-center gap-1 pr-2 pl-4">
                <span className="min-w-0 flex-1 text-[12.5px] font-semibold text-ink-muted">Workspaces</span>
                <IconButton icon="plus" label="New workspace" size={24} iconSize={14} className="flex-none text-ink-muted" disabled={naming !== null} onClick={newWorkspace} />
              </div>
              <div className="scroll flex min-h-0 flex-col gap-1 px-2 pt-0.5 pb-2.5" role="tree" aria-label="Workspaces" onKeyDown={navigate}>
                <AnimatePresence initial={false}>{mine.map(workspaceRow)}</AnimatePresence>
                <AnimatePresence initial={false}>
                  {groups.length === 0 ? null : (
                    <motion.div key="agents" {...SECTION} data-agent-folder="" className="flex flex-none flex-col overflow-hidden">
                      <Tree
                        animated
                        chevrons={false}
                        label="Agents"
                        rows={[
                          { id: "agents", depth: 0, label: "Agents", icon: <Icon name={agentsOpen ? "folderOpen" : "folder"} size={16} />, trailing: groups.length, expandable: true, open: agentsOpen, props: { className: "web-row" } },
                          ...(agentsOpen ? groups.map((group) => ({ id: `agent:${group.workspace.id}`, depth: 1, kind: "row" as const, body: agentWorkspaceRow(group.workspace) })) : []),
                        ]}
                        rowHeight="var(--web-row-h)"
                        glyph={16}
                        text="text-[13.5px]"
                        onActivate={() => setAgentsOpen((held) => !held)}
                        onToggle={() => setAgentsOpen((held) => !held)}
                      />
                    </motion.div>
                  )}
                </AnimatePresence>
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
