import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { getPaneWidth, setPaneWidth, subscribePanes } from "../../../contexts/panes";
import { places, usePlaces } from "../file/places";
import { getBlankPage, getOpenTab, openBlankPage, setOpenTab, subscribeOpenTab } from "../../../contexts/webTab";
import { getTabFullscreen, subscribeFullscreen } from "../local/fullscreen";
import { mintTabId } from "../data/newTab";
import { leaveBlank, leaveTab } from "../paging";
import { useMenuAction } from "../../../shared/desktop/menu";
import { pushToast } from "../../../contexts/toasts";
import { useWindowWidth } from "../../../shared/hooks/useWindowWidth";
import { useSize } from "../../../shared/hooks/useSize";
import { failureProps } from "../../../shared/lib/ux/moduleState";
import { formatAge } from "../../../shared/lib/ux/time";
import { useContextActions } from "../../../shared/interaction/contextMenu";
import { shortcutLabel } from "../../../shared/interaction/shortcuts";
import { dragKey, useDragReorder, type Carried, type Landing } from "../../../shared/interaction/useDragReorder";
import { listSwitchVariants, SECTION, SPRING, type ListSwitch } from "../../../shared/motion";
import { Button, IconButton } from "../../../shared/ui/Button";
import { Icon } from "../../../shared/ui/Icon";
import { StaleBanner, StateView } from "../../../shared/states/ModuleState";
import { Skeleton } from "../../../shared/ui/Skeleton";
import { Splitter, useSplit } from "../../../shared/ui/Splitter";
import type { NasWebFolder, NasWebTab, NasWebTree, NasWebWorkspace } from "../../../types/nas";
import { isPendingWorkspace, mintPendingWorkspaceId } from "../data/newWorkspace";
import { tabFirst, webOutbox } from "../data/webOutbox";
import { unloadAsks, deleteAsks, folderActions, nudgeFolder, nudgeTab, nudgeWorkspace, tabActions, workspaceActions, type WebActionHandlers } from "../actions";
import { isUnsupported, useWebTree } from "../data/useWebTree";
import { failureWords, useWebActions } from "../data/useWebActions";
import { tabCard, workspaceTip } from "./tips";
import { TabCard } from "./tabCard";
import { agentTabGroups, folderIdOf, isPane, isSystemOwned, folderTabs, foldersOf, rootEntries, type RootEntry, tabName, tabsOf, uniqueName, workspacesOf, type Tier } from "../tree";
import { previewFor } from "../composed/drop";
import { layoutFor } from "../composed/layout";
import { composedBusy, composedMenu, deleteComposed, unloadComposed } from "../composed/menu";
import { isComposed, layoutAway, panesAway, panesOf } from "../composed/model";
import { BED, focusedPane, getView, layoutOf, setFocusedPane, setRenaming as setComposedRenaming, subscribeView } from "../composed/view";
import { useMountFlash } from "../../../shared/diagnostics/flash";
import { Tree, type TreeRowData } from "../../../shared/components/Tree";
import { dropKey, parseDrop, planDrop, type DropPlan, type DropTarget, type Held, type Shown } from "./drag";
import { SIDEBAR_WIDTH_KEY, sidebarBounds, workspacesMaxHeight } from "./layout";
import { NewWorkspaceCard } from "./newWorkspace";
import { DEFAULT_NAME, IDLE, stepNewRow, type NewRow, type NewRowEvent } from "./newWorkspaceRow";
import { AgentTabRow, AgentWorkspaceRow, dragAttrs, TabRow, WorkspaceRow } from "./rows";
import { selectedWorkspace, useOpenFolders, useSidebarChoices } from "./state";
import { InlineName } from "../../../shared/ui/InlineName";
import { onPageDown } from "../local/store";

const NO_TREE: NasWebTree = { rev: 0, workspaces: [], folders: [], tabs: [] };
/** How often the expiry words are re-read, in ms. */
const TICK_MS = 30_000;

/** Arrow keys, Home and End move focus among the rows (`data-nav`) of a list. */
/** What stands between the pinned and the temporary rows (the divider, the Blank tab row) moves as those rows do when a tier grows or shrinks. */
const BETWEEN = { layout: "position", transition: { layout: SPRING } } as const;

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
export { markPlan, type MarkPlan } from "./tabMark";

/**
 * The system sidebar, on the right of the app: the chosen workspace's tabs (pinned tabs and folders above a line, then the temporary tabs) over the flat list of
 * the user's workspaces. A tab is marked by its type. Every row can be dragged (to reorder, pin, move a tab into or out of a folder or to another workspace: resting on a closed folder or another workspace opens it, so the tab is placed precisely; a file or folder of the box dropped here opens as a tab) and every drag has a key path (Alt with the arrows, see `nudgeTab`), never a menu row; deleting
 * asks once in its own row when it cannot be taken back (a workspace, a running shell), and a page tab moves to another workspace only by dragging it onto that workspace's row, where it lands at once, pinned if it was pinned and temporary if it was not; when it is the open tab the list goes there with it. The last row of the workspaces list is the Agents folder (the shared Expandable), an animated dropdown of grayed, system-owned agent workspaces; choosing one shows its live tabs in the tab list like any workspace's, and nothing can be done to them. The sidebar shows a state of its own while loading,
 * offline, unsupported or failed.
 */
export function WebSidebar() {
  useMountFlash("sidebar");
  const { query, state } = useWebTree();
  const web = useWebActions();
  const choices = useSidebarChoices();
  const choicesRef = useRef(choices);
  choicesRef.current = choices;
  const newRowRef = useRef<NewRow>(IDLE);
  const windowWidth = useWindowWidth();
  const railWidth = useSyncExternalStore(subscribePanes, () => getPaneWidth("rail"));
  const room = windowWidth - railWidth;
  const split = useSplit({ storageKey: SIDEBAR_WIDTH_KEY, container: room, bounds: sidebarBounds, side: "end" });
  // In full screen the sidebar is away, to the right, like a drawer.
  const tucked = useSyncExternalStore(subscribeFullscreen, getTabFullscreen);
  const [bodyRef, body] = useSize<HTMLDivElement>();
  const [now, setNow] = useState(() => Date.now());
  const [agentsOpen, setAgentsOpen] = useState(false);
  const openFolders = useOpenFolders();
  /** The row whose name is being typed over in place: a folder (a new one is made under "New folder" and named here), a workspace or a tab. */
  const [renaming, setRenaming] = useState<{ kind: "folder" | "workspace"; id: string } | null>(null);
  const renamingOf = (kind: "folder" | "workspace", id: string, submit: (name: string) => Promise<unknown>) =>
    renaming?.kind === kind && renaming.id === id ? { onSubmit: (name: string) => submit(name).then(() => setRenaming(null)), onCancel: () => setRenaming(null) } : null;
  const [newRow, setNewRow] = useState<NewRow>(IDLE);
  /** Steps the new workspace's card. Committing it makes the workspace under the card's own temporary id (the card does not change); once the box answers, the choice follows to the box's id and the blank page comes up for it. Escape keeps the default name (see stepNewRow). */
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
            openBlankPage(mintTabId(), id);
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
  const composedView = useSyncExternalStore(subscribeView, getView);
  const blank = useSyncExternalStore(subscribeOpenTab, getBlankPage);
  const baseTree = state.kind === "ready" ? state.data : NO_TREE;
  const naming = newRow.mode === "naming" ? newRow : null;
  const tree = naming === null ? baseTree : { ...baseTree, workspaces: [...baseTree.workspaces, { id: naming.id, name: naming.text.trim() === "" ? DEFAULT_NAME : naming.text, order: workspacesOf(baseTree).length, created_at: "" }] };
  const mine = workspacesOf(tree);
  const groups = agentTabGroups(tree);
  const workspaceId = selectedWorkspace(tree, choices.chosen, choices.agentChosen);
  const workspace = tree.workspaces.find((candidate) => candidate.id === workspaceId) ?? null;
  const shownRef = useRef(workspaceId);
  shownRef.current = workspaceId;
  /** The open tab changed workspace (a move, its undo or its refusal): the list goes with it, unless he has chosen another workspace since. */
  const follow = (from: string, to: string) => shownRef.current === from && choicesRef.current.choose(to);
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
  // A tab of another of his workspaces was gone to (the bar finds pinned tabs everywhere): the list goes there with it.
  const openIn = openId === null ? undefined : tree.tabs.find((tab) => tab.id === openId)?.workspace_id;
  useEffect(() => {
    if (openIn !== undefined && openIn !== shownRef.current && mine.some((member) => member.id === openIn)) {
      choicesRef.current.choose(openIn);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId, openIn]);
  // The blank page makes its tab in the workspace on show: it follows when another of his is chosen.
  useEffect(() => {
    const now = getBlankPage();
    if (now !== null && workspaceId !== null && workspaceId !== now.workspace && mine.some((member) => member.id === workspaceId) && !isPendingWorkspace(workspaceId)) {
      openBlankPage(now.id, workspaceId);
    }
    // Only a workspace being chosen moves it: the blank page coming up for another workspace (Blank Tab from a tab of that one) stays there.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId]);
  const openFolder = tabFolder(tree, openId);
  useEffect(() => {
    if (openFolder !== null) openFolders.set(openFolder, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openFolder]);

  /** What of a carried thing the sidebar takes: its own rows, and a file or folder of the box (it opens as a tab). */
  const heldOf = (carried: Carried): Held | null => {
    if (carried.kind === "tab" || carried.kind === "folder" || carried.kind === "workspace") {
      return { kind: carried.kind, id: carried.id };
    }
    const file = carried.kind === "file" ? (carried.data as { path: string; folder: boolean }) : null;
    return file === null ? null : { kind: "file", path: file.path, folder: file.folder };
  };
  const rowOf = (kind: string, id: string) => `[data-drag="${CSS.escape(dragKey({ kind, id }))}"]`;
  /** What a drag opened on its way (the workspace it began in, the folders it sprang), put back when it ends with no drop. */
  const sprung = useRef<{ workspace: string | null; folders: string[]; dropped: boolean } | null>(null);
  const sprang = () => (sprung.current ??= { workspace: null, folders: [], dropped: false });
  const perform = (plan: DropPlan): Landing | void => {
    if (sprung.current !== null) sprung.current.dropped = true;
    if (plan.kind === "blocked") {
      return undefined;
    }
    if (plan.kind === "tab-beside") {
      const host = tree.tabs.find((candidate) => candidate.id === plan.host);
      const joining = tree.tabs.find((candidate) => candidate.id === plan.tab);
      if (host === undefined || joining === undefined) {
        return undefined;
      }
      // Beside a composed tab the new pane takes that whole side of its view.
      void web
        .join(host, { tab: joining }, isComposed(host) ? { kind: "edge", side: plan.side } : { kind: "beside", at: host.id, side: plan.side })
        .then((joined) => (joined === null ? undefined : (setFocusedPane(joined.composed, joined.pane), setOpenTab(joined.composed))))
        .catch(failed("Couldn’t compose the tabs"));
      return { at: rowOf("tab", plan.host), whole: false };
    }
    if (plan.kind === "tab-place") {
      const pane = tree.tabs.find((candidate) => candidate.id === plan.tab && isPane(candidate));
      if (pane !== undefined) {
        // A pane carried out of its view lands as the ordinary tab it always was.
        void web.takeOut(pane, { tier: plan.tier, folder: plan.folder, index: plan.index }).catch(failed("Couldn’t take the pane out"));
      } else {
        void web.placeTab(plan.tab, plan.tier, plan.index, plan.folder);
      }
      if (plan.folder !== null) openFolders.set(plan.folder, true);
      return { at: rowOf("tab", plan.tab), whole: true };
    }
    if (plan.kind === "tab-move") {
      handlers.moveTab(plan.tab, plan.workspace, plan.place ?? undefined);
      if (plan.place !== null && plan.place.folder !== null) openFolders.set(plan.place.folder, true);
      return plan.place === null ? undefined : { at: rowOf("tab", plan.tab), whole: true };
    }
    if (plan.kind === "file-open") {
      const id = mintTabId();
      void web.openFileAt(plan.workspace, { path: plan.path, folder: plan.folder }, { id, place: plan.place }).catch(failed("Couldn’t open that"));
      if (plan.place !== null && plan.place.folder !== null) openFolders.set(plan.place.folder, true);
      return plan.place === null ? undefined : { at: rowOf("tab", id), whole: true };
    }
    if (plan.kind === "folder-place") void web.placeFolder(plan.folder, plan.index);
    else void web.placeWorkspace(plan.workspace, plan.index);
    return undefined;
  };
  const shown: Shown = { workspace: agentMode ? null : workspaceId, isOpen: openFolders.isOpen };
  const drag = useDragReorder<DropTarget>({
    parseTarget: parseDrop,
    plan: (carried, target, at) => {
      const held = heldOf(carried);
      const planned = held === null ? null : planDrop(tree, held, target, at, shown);
      if (planned === null) {
        return null;
      }
      const { mark, plan } = planned;
      if (plan.kind === "tab-beside") {
        const host = tree.tabs.find((candidate) => candidate.id === plan.host);
        const layout = host === undefined ? null : layoutFor(layoutOf(host), BED, isComposed(host) ? { kind: "edge", side: plan.side } : { kind: "beside", at: host.id, side: plan.side });
        if (host !== undefined && layout !== null) {
          previewFor(dropKey("tab", host.id), host.id, layout, undefined, { label: tabName(tree.tabs.find((candidate) => candidate.id === plan.tab) ?? host), tab: plan.tab });
        }
      }
      if (mark.type !== "into") {
        return mark;
      }
      // Resting on a closed folder opens it, and on another workspace goes there, so the thing can be placed precisely inside.
      const spring =
        mark.spring === "folder"
          ? () => (sprang().folders.push(target.id), openFolders.set(target.id, true))
          : mark.spring === "workspace"
            ? () => {
                sprang().workspace ??= shownRef.current;
                choicesRef.current.choose(target.id);
              }
            : mark.spring === "tab"
              ? () => setOpenTab(target.id)
              : undefined;
      return { type: "into", spring };
    },
    onDrop: (carried, target, _verdict, at) => {
      const held = heldOf(carried);
      const planned = held === null ? null : planDrop(tree, held, target, at, shown);
      if (planned === null) {
        return undefined;
      }
      if (planned.plan.kind === "blocked" && target.kind === "workspace" && held !== null && held.kind === "tab") {
        // Carried back onto the workspace it lives in: nothing moves, and the list shows it there again.
        sprang().dropped = true;
        choicesRef.current.choose(target.id);
        return { at: rowOf("tab", held.id), whole: true };
      }
      return perform(planned.plan);
    },
  });
  const dragging = drag !== null;
  useEffect(() => {
    const opened = sprung.current;
    if (dragging || opened === null) {
      return;
    }
    sprung.current = null;
    if (!opened.dropped) {
      opened.folders.forEach((folder) => openFolders.set(folder, false));
      if (opened.workspace !== null) choicesRef.current.choose(opened.workspace);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragging]);
  // A tab or a file in hand keeps room under each tier to be dropped in, and the Agents folder goes inert: nothing of the user's lands there.
  const carrying = drag !== null && (drag.carried.kind === "tab" || drag.carried.kind === "file");

  const failed = (title: string) => (error: unknown) => pushToast({ key: `web:${title}`, tone: "error", title, body: failureWords(error) });
  /** Goes to the blank page, where whatever is opened or searched becomes a tab of `target`. */
  const blankTab = (target: NasWebWorkspace) => openBlankPage(mintTabId(), target.id);
  /** A press on the Blank tab row: the blank page comes up, and a press while it is on show leaves it, as a press on the row of the tab on show hides that tab. */
  const toggleBlank = (target: NasWebWorkspace) => (getBlankPage() !== null ? leaveBlank(tree) : blankTab(target));
  /** Makes an empty pinned folder at the end of the pinned tier and puts its name in the field, selected: Enter keeps what is typed, Escape keeps the name it came with. */
  const newFolder = (target: NasWebWorkspace) =>
    void web
      .createFolder(target.id, uniqueName("New folder", foldersOf(tree, target.id).map((folder) => folder.name)))
      .then((folder) => {
        openFolders.set(folder.id, true);
        setRenaming({ kind: "folder", id: folder.id });
      })
      .catch(failed("Couldn’t make the folder"));
  /** A tab that was on show and is closed or deleted from the sidebar is left as from the keyboard: for the tab on show before it, else the blank page. Neither loads a tab. */
  const leave = (tab: NasWebTab, after = true) => {
    if (getOpenTab() === tab.id) {
      leaveTab(tab, tree, after);
    }
  };
  const reopenable = places.lastClosed(new Set(tree.tabs.filter((candidate) => candidate.workspace_id === workspaceId && candidate.kind !== "web").map((candidate) => candidate.id)));
  useMenuAction("tab.reopen", () => (places.show(reopenable!), setOpenTab(reopenable!)), reopenable !== undefined);
  const handlers: WebActionHandlers = {
    rename: (target) => setRenaming({ kind: "workspace", id: target.id }),
    remove: (target) => void web.deleteWorkspace(target.id).catch(failed("Couldn’t delete the workspace")),
    closeTab: (tab) =>
      isComposed(tab)
        ? unloadComposed(tree, tab, web, getOpenTab() === tab.id)
        : tab.kind !== "web"
        ? (tab.kind === "terminal" && !isSystemOwned(tree, tab.workspace_id) ? void web.unloadTerminal(tab.id).catch(failed("Couldn’t unload the terminal")) : undefined, places.hide(tab.id), leave(tab))
        : (leave(tab), void web
        .closeTab(tab.id)
        .then((closed) => (closed ? undefined : pushToast({ key: `web-close:${tab.id}`, tone: "info", title: "The page asked to stay open", body: "Open the tab to answer it." })))
        .catch(failed("Couldn’t unload the tab"))),
    deleteTab: (tab) =>
      isComposed(tab)
        ? deleteComposed(tree, tab, web, getOpenTab() === tab.id)
        : (leave(tab, false), void web
        .deleteTab(tab)
        .catch(failed(tab.kind === "terminal" ? "Couldn’t end the shell" : "Couldn’t delete the tab"))),
    placeWorkspace: (id, index) => void web.placeWorkspace(id, index),
    placeTab: (id, tier, index, folder) => void web.placeTab(id, tier, index, folder),
    renameFolder: (folder) => setRenaming({ kind: "folder", id: folder.id }),
    deleteFolder: (folder) => void web.deleteFolder(folder.id).catch(failed("Couldn’t delete the folder")),
    placeFolder: (id, index) => void web.placeFolder(id, index),
    moveTab: (id, to, place) => void web.moveTab(id, to, follow, place).catch(failed("Couldn’t move the tab")),
    returnHome: (tab) => void (setOpenTab(tab.id), isComposed(tab) ? web.returnComposedHome(tab) : web.goHome(tab)).catch(failed("Couldn’t go to the pinned page")),
    updatePinned: (tab) => void web.updatePinned(tab),
  };

  const dialogs = (
    <>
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
    if (isComposed(tab)) {
      const panes = panesOf(tree, tab);
      const away = new Set(panesAway(tree, tab, placeOfFile).map((pane) => pane.id));
      const moved = layoutAway(tab);
      const busy = composedBusy(tree, tab);
      const name = tabName(tab);
      return (
        <TabRow
          key={tabFirst(tab.id)}
          tab={tab}
          tip={<TabCard tab={tab} card={tabCard(tab, { now, panes, away, moved })} />}
          actions={() => composedMenu(tree, tab, { web, shown: tab.id === openId, rename: () => setComposedRenaming(tab.id) })}
          whole={{ live: panes.some((pane) => (pane.kind === "web" ? pane.state === "live" || pane.state === "waking" : pane.kind === "terminal" ? pane.state !== "gone" : !places.isHidden(pane.id))), away: away.size > 0 || moved, focused: tab.id === openId ? focusedPane(tab, composedView) : null }}
          label={composedView.renaming === tab.id ? <InlineName value={name} label="Tab name" maxLength={80} away={onPageDown} onSubmit={(next) => web.renameComposed(tab, next).then(() => setComposedRenaming(null))} onCancel={() => setComposedRenaming(null)} /> : undefined}
          onRename={() => setComposedRenaming(tab.id)}
          onClose={() => handlers.closeTab(tab)}
          onDelete={() => handlers.deleteTab(tab)}
          closeAsks={busy ? "Press again to unload" : undefined}
          deleteAsks={busy ? "Press again to delete" : undefined}
          onHome={() => handlers.returnHome(tab)}
          onNudge={(way) => nudgeTab(tree, tab, handlers, way)}
        />
      );
    }
    const list = () => tabActions(tree, tab, handlers, { file: placeOfFile(tab.id) }, tab.id === openId);
    return <TabRow key={tabFirst(tab.id)} tab={tab} here={{ file: placeOfFile(tab.id) }} tip={cardOf(tab)} actions={list} onClose={() => handlers.closeTab(tab)} onDelete={() => handlers.deleteTab(tab)} closeAsks={unloadAsks(tab)} deleteAsks={deleteAsks(tab)} onHome={() => handlers.returnHome(tab)} onNudge={(way) => nudgeTab(tree, tab, handlers, way)} />;
  };
  const keepRoom = carrying ? 32 : undefined;
  const folderContext = useContextActions((target) => {
    const id = target.closest("[data-folder]")?.getAttribute("data-folder");
    const member = id === null || id === undefined ? undefined : tree.folders.find((candidate) => candidate.id === id);
    return member === undefined ? null : folderActions(member, handlers);
  });
  /** The folder as a row of the shared Tree, and its tabs under it while it is open: dragging or Alt-arrows reorder it, F2 renames it. */
  const folderRows = (member: NasWebFolder): TreeRowData[] => {
    const members = folderTabs(tree, member.workspace_id, member.id);
    const open = openFolders.isOpen(member.id);
    const naming = renamingOf("folder", member.id, (name) => web.renameFolder(member.id, name));
    const { onPointerDown, ...attrs } = dragAttrs("folder", member.id, member.name);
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
              nudgeFolder(tree, member, handlers, event.key === "ArrowUp" ? "up" : "down");
            }
          },
          "data-folder": member.id,
        },
      },
      ...(open ? (members.length === 0 ? [{ id: `empty:${member.id}`, depth: 1, kind: "empty" as const, props: { "data-drop": dropKey("within", member.id), "data-drop-fill": "" } }] : members.map((tab) => ({ id: `tab:${tabFirst(tab.id)}`, depth: 1, kind: "row" as const, body: tabRow(tab) }))) : []),
    ];
  };
  const entryRows = (entries: RootEntry[]): TreeRowData[] => entries.flatMap((entry) => (entry.kind === "tab" ? [{ id: `tab:${tabFirst(entry.tab.id)}`, depth: 0, kind: "row" as const, body: tabRow(entry.tab) }] : folderRows(entry.folder)));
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
      containerProps={{ ...folderContext, className: "web-zone flex-none", "data-drop": `zone:${tier}`, style: { minHeight: keepRoom } }}
      onActivate={(id) => id.startsWith("folder:") && openFolders.toggle(id.slice("folder:".length))}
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
    return <WorkspaceRow key={member.id} workspace={member} live={tree.tabs.filter((candidate) => candidate.workspace_id === member.id && candidate.state === "live").length} tip={workspaceTip(tree, member)} selected={member.id === workspaceId} actions={memberList} renaming={renamingOf("workspace", member.id, (name) => web.renameWorkspace(member.id, name))} onRename={() => handlers.rename(member)} onChoose={() => choices.choose(member.id)} onNudge={(way) => nudgeWorkspace(tree, member, handlers, way)} />;
  };
  const agentWorkspaceRow = (member: NasWebWorkspace) => <AgentWorkspaceRow key={member.id} workspace={member} tip={["Agent: " + member.name, "Pages its helpers have open", "Tabs close an hour after their last use"]} selected={member.id === workspaceId} onChoose={() => choices.chooseAgent(member.id)} />;
  const agentRow = (tab: NasWebTab) => <AgentTabRow key={tab.id} tab={tab} tip={cardOf(tab)} actions={() => tabActions(tree, tab, handlers)} />;
  // Blank Tab from an agent's list is for his own workspace, the one he last chose.
  const blankIn = agentMode ? (mine.find((member) => member.id === selectedWorkspace(tree, choices.chosen)) ?? null) : workspace;
  useMenuAction("tab.new", () => blankIn !== null && blankTab(blankIn), blankIn !== null && !isPendingWorkspace(blankIn.id) && openId === null && blank === null);
  useMenuAction("workspace.new", newWorkspace, state.kind === "ready" || state.kind === "empty");

  const making = workspace === null || agentMode || isPendingWorkspace(workspace.id) || content !== null ? null : workspace;

  return (
    <aside className="web-side" data-region="sidebar" data-drawer="" data-tucked={tucked ? "" : undefined} inert={tucked} style={{ width: split.width, marginRight: tucked ? -split.width : 0 }} aria-label="Workspace sidebar">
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
                      <motion.div {...BETWEEN} data-drop="zone:pinned" className="flex-none py-1.5"><div role="separator" aria-hidden className="mx-2 h-px bg-rule" /></motion.div>
                      {making === null ? null : (
                        <motion.button {...BETWEEN} type="button" data-nav="" data-blank-tab="" data-drop="zone:first" aria-current={blank !== null ? "true" : undefined} data-open={blank !== null ? "" : undefined} onClick={() => toggleBlank(making)} title={`Blank tab (${shortcutLabel("mod+t")})`} className={`web-row ui-trans ui-hover-fill outline-none ${blank !== null ? "hl-on text-ink" : "text-ink-muted"}`}>
                          <span className="flex size-4 flex-none items-center justify-center">
                            <Icon name="plus" size={15} />
                          </span>
                          <span className="web-title text-[13.5px]">Blank tab</span>
                          <span className="flex-none text-[12px] text-ink-faint">{shortcutLabel("mod+t")}</span>
                        </motion.button>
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
                <IconButton icon="plus" label="New workspace" shortcut="mod+shift+n" size={24} iconSize={14} className="flex-none text-ink-muted" disabled={naming !== null} onClick={newWorkspace} />
              </div>
              <div className="scroll flex min-h-0 flex-col gap-1 px-2 pt-0.5 pb-2.5" role="tree" aria-label="Workspaces" onKeyDown={navigate}>
                <AnimatePresence initial={false}>{mine.map(workspaceRow)}</AnimatePresence>
                <AnimatePresence initial={false}>
                  {groups.length === 0 ? null : (
                    <motion.div key="agents" {...SECTION} data-agent-folder="" data-drop="zone:agents" data-inert={carrying ? "" : undefined} aria-disabled={carrying || undefined} className="flex flex-none flex-col overflow-hidden">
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
      {dialogs}
    </aside>
  );
}
