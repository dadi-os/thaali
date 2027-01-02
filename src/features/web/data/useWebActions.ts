import { useQueryClient } from "@tanstack/react-query";
import { nas } from "../../../shared/api";
import type { NasWebTabTarget } from "../../../shared/api/nas/web";
import { pushToast } from "../../../contexts/toasts";
import { clearWarning } from "../../../contexts/health";
import { recordUndo } from "../../../contexts/undo";
import type { NasWebFolder, NasWebTab, NasWebTree, NasWebViewState, NasWebWorkspace } from "../../../types/nas";
import { afterOf, folderIdOf, sectionOf, siblingsOf, tabName, tierOf, workspacesOf, type Tier } from "../tree";
import { homeOf, homeView, updatePinnedHome, updatePinnedTab } from "../pin";
import { places } from "../file/places";
import { deviceId } from "../file/sync";
import { findOpenTab } from "./resolveOpen";
import { tabPathOf, type FileTarget } from "../file/target";
import { BOX_HOME, baseName } from "../../../shared/lib/content/fileLink";
import { browserEngine, localEngineAvailable } from "../../../shared/desktop/browser";
import { scrollOf } from "../local/scroll";
import { dropReport, litPage, markDim, markShutting, rememberClosed } from "../local/store";
import { WEB_TREE_KEY } from "./keys";
import { timed } from "../../../shared/diagnostics/flash";
import { failureWords } from "./failure";
import { webErrorType } from "../../../shared/api/nas/web";
import { getOpenTab, setOpenTab } from "../../../contexts/webTab";
import { becomeTab, mintFolderId, mintTabId, seatOf, withMadeTab } from "./newTab";
import { forgetSnapshot, forgetSnapshots } from "../local/snapshots";
import { createdWorkspaces, reopenedTabs, tabNow, webOutbox } from "./webOutbox";
import { withQueued } from "./useWebTree";
import { withOp } from "./withOp";
import { pendingWorkspace } from "./newWorkspace";
import { isTransient, type OutboxOp } from "./outbox";
import { composedActions } from "../composed/actions";

/** Where a tab is made: last among the temporary tabs, right after the tab `after` (`""` is first), or last in `folder`. `id` is the id it is made under, for a caller that already shows it (the blank page); left out, one is made. */
export type TabPlace = { after?: string; folder?: string | null; id?: string };

const fileTab = (target: FileTarget): NasWebTabTarget => ({ kind: "file", path: tabPathOf(target), title: baseName(target.path) });
const terminalTab = (cwd: string | undefined): NasWebTabTarget => (cwd === undefined ? { kind: "terminal" } : { kind: "terminal", cwd });

/**
 * Every change the sidebar can make to the browsing tree. What is on screen is what the box last said folded with what is still on its way to it (see `withQueued`): pinning, reordering, renaming,
 * closing, deleting, making a tab, folder or workspace and moving a tab to another workspace are shown first and reach Nas through the retry queue (see `outbox.ts`). When Nas refuses one, a toast carries its reason and the tree
 * is read again, which puts back what it changed. Deleting a workspace is not shown first: it erases a profile and its sign-ins, so it waits for Nas and throws for the row that asked to say why. Closing a page on the box,
 * taking a terminal home and typing a pinned tab's address wait too, because the page, the shell or the box decides how each ends.
 */
export function useWebActions() {
  const queryClient = useQueryClient();
  /** The tree as it is on screen, which every change is worked out from: a tree read while changes wait does not have them yet. */
  const held = () => {
    const read = queryClient.getQueryData<NasWebTree>(WEB_TREE_KEY);
    return read === undefined ? read : withQueued(read);
  };
  /** The id a tab has now. What was recorded before the box reopened it under a new one (an undo of a change made before a move) still names the old, which is on screen no more and which the box would answer 404. */
  const nowOf = (id: string) => (held()?.tabs.some((tab) => tab.id === id) === true ? id : tabNow(id));
  const settle = () => queryClient.invalidateQueries({ queryKey: WEB_TREE_KEY });
  const show = (op: OutboxOp) => queryClient.setQueryData<NasWebTree>(WEB_TREE_KEY, (tree) => (tree === undefined ? tree : withOp(tree, op)));

  /**
   * A tab Nas has just made is put into the held tree before anyone is told to open it. Its own event and the read after it arrive later, and until then the page
   * region would find no such tab and report it closed.
   */
  const adopt = async (made: () => Promise<NasWebTab>): Promise<NasWebTab> => {
    const tab = await timed("tab_create", () => waited(made));
    await queryClient.cancelQueries({ queryKey: WEB_TREE_KEY });
    queryClient.setQueryData<NasWebTree>(WEB_TREE_KEY, (tree) => (tree === undefined || tree.tabs.some((held) => held.id === tab.id) ? tree : { ...tree, tabs: [...tree.tabs, tab] }));
    void settle();
    return tab;
  };

  /**
   * A change that is shown at once and reaches Nas through the retry queue. The queue keeps it shown over whatever is read meanwhile; once Nas has it, it is put into the held tree again (a tree read before
   * Nas had it is what may be held by then) and the tree is read. When Nas refuses it, the queue says why and the tree is read again, which is what takes it back.
   */
  const queued = async (label: string, asked: OutboxOp): Promise<void> => {
    const named = nowOf(asked.id) === asked.id ? asked : ({ ...asked, id: nowOf(asked.id) } as OutboxOp);
    const after = "body" in named ? (named.body as { after?: unknown }).after : undefined;
    const op = "body" in named && typeof after === "string" && nowOf(after) !== after ? ({ ...named, body: { ...named.body, after: nowOf(after) } } as OutboxOp) : named;
    await queryClient.cancelQueries({ queryKey: WEB_TREE_KEY });
    show(op);
    webOutbox.enqueue(
      op,
      label,
      () => {
        show(op);
        void settle();
      },
      () => void settle(),
    );
  };

  const waited = async <T>(send: () => Promise<T>): Promise<T> => {
    try {
      return await send();
    } finally {
      void settle();
    }
  };

  /**
   * Makes a tab of any kind: it gets an id of its own, is in the tree and is returned at once, and the create goes to Nas through the retry queue
   * under that id, so a retry makes one tab. A create the queue gives up on is reported with Retry and the tab goes.
   */
  const make = async (workspace: string, target: NasWebTabTarget, { after, folder = null, id = mintTabId() }: TabPlace): Promise<NasWebTab> => {
    const before = held();
    if (before === undefined) {
      throw new Error("The workspaces have not loaded yet.");
    }
    const made = withMadeTab(before, becomeTab(seatOf(id, workspace), target), after, folder);
    await queued("open the tab", { kind: "create", id, workspace, body: { id, ...target, ...(after === undefined ? {} : { after }), ...(folder === null ? {} : { folder_id: folder }) }, tab: made.tab });
    return made.tab;
  };
  /** Opens a page in a new tab: on this device when it has the local engine, and shown at once; without it the page runs on the box, which makes the tab, so this waits for it. */
  const makePage = (workspace: string, url: string, { after, id }: TabPlace): Promise<NasWebTab> =>
    localEngineAvailable() ? make(workspace, { kind: "web", url, where: "local" }, { after, id }) : adopt(() => nas.web.createTab(workspace, { url, ...(after === undefined ? {} : { after }), ...(id === undefined ? {} : { id }) }));

  const putWorkspace = (id: string, index: number) => queued("move the workspace", { kind: "workspace", id, body: { order: index } });

  const putFolder = (id: string, index: number) => {
    const tree = held();
    const folder = tree?.folders.find((candidate) => candidate.id === id);
    const section = tree === undefined || folder === undefined ? [] : sectionOf(tree, folder.workspace_id, null, "pinned");
    return queued("move the folder", { kind: "folder", id, body: { after: afterOf(section, id, index) ?? "" } });
  };

  /** Puts a tab at `index` of `tier` in `folder` (null is the root); the folder is named to the box only when the tab changes folder, as an older box takes no such field. */
  const putTab = (asked: string, tier: Tier, index: number, folder: string | null) => {
    const id = nowOf(asked);
    const tree = held();
    const tab = tree?.tabs.find((candidate) => candidate.id === id);
    const section = tree === undefined || tab === undefined ? [] : sectionOf(tree, tab.workspace_id, folder, tier);
    const change = { pinned: tier === "pinned", after: afterOf(section, id, index) ?? "", ...(tab === undefined || folderIdOf(tab) === folder ? {} : { folder_id: folder ?? "" }) };
    return queued(tier === "pinned" ? "pin the tab" : "move the tab", { kind: "patch", id, body: change });
  };

  const nameFolder = (id: string, name: string) => queued("rename the folder", { kind: "folder", id, body: { name } });
  const nameWorkspace = (id: string, name: string) => queued("rename the workspace", { kind: "workspace", id, body: { name } });

  /** Removes a folder at once. Nas refuses one that holds tabs (`folder_not_empty`); when the tree on screen shows tabs in it, that refusal is thrown here in Nas's words and nothing is sent. */
  const removeFolder = async (id: string): Promise<void> => {
    if (held()?.tabs.some((tab) => folderIdOf(tab) === id) === true) {
      throw new Error(`folder ${id} still holds tabs; move or close them first (folder_not_empty)`);
    }
    await queued("delete the folder", { kind: "deleteFolder", id });
  };

  /**
   * Shuts the page of a local tab that runs here, for a tab that is changing profile: the row dims at once, the picture kept of it goes, and the pointer takes the address the page was on, so the tab opens there again.
   * The engine lets go of the page behind this, and an opening of the tab waits for that (see `shuttingOf`).
   */
  const unload = async (id: string): Promise<void> => {
    const tab = held()?.tabs.find((candidate) => candidate.id === id);
    const page = tab?.where === "local" ? litPage(id) : undefined;
    if (tab === undefined || page === undefined) {
      return;
    }
    dropReport(id);
    forgetSnapshot(id);
    markShutting(id, browserEngine().close(id).catch(() => undefined));
    markDim(id);
    if (page.url !== "" && page.url !== tab.url) {
      await queued("move the tab", { kind: "local", id, body: { url: page.url, title: page.title } });
    }
  };

  /**
   * Sends the tab `asked` (by any id it has had) to the workspace `body` names, out of `from`, at once. A page of it running here is shut, since it belongs to the profile it leaves, and opens in the other when the tab is shown (the viewer does
   * the same for a tab that comes back). When the tab is
   * the open one, `follow` hears where it went, and hears the way back if Nas refuses. A box tab is reopened by Nas under a new id: the answer's tab replaces it in the held tree and as the open tab.
   */
  const shift = async (asked: string, from: string, body: Extract<OutboxOp, { kind: "move" }>["body"], follow?: (from: string, to: string) => void): Promise<void> => {
    const id = nowOf(asked);
    const op: OutboxOp = { kind: "move", id, body };
    const followed = getOpenTab() === id;
    await unload(id);
    await queryClient.cancelQueries({ queryKey: WEB_TREE_KEY });
    show(op);
    webOutbox.enqueue(
      op,
      "move the tab",
      () => {
        // A move asked for while an earlier one was on its way was sent, and is answered, under the id that one gave.
        const reopened = reopenedTabs.get(tabNow(id));
        if (reopened === undefined) {
          show(op);
        } else {
          const { was, tab: arrived } = reopened;
          reopenedTabs.delete(arrived.id);
          queryClient.setQueryData<NasWebTree>(WEB_TREE_KEY, (tree) => (tree === undefined ? tree : { ...tree, tabs: [...tree.tabs.filter((tab) => tab.id !== was && tab.id !== arrived.id), arrived] }));
          forgetSnapshot(was);
          if (getOpenTab() === was) {
            setOpenTab(arrived.id);
          }
        }
        void settle();
      },
      // The tree read next puts the tab back, and the sidebar goes back with it.
      () => void settle().finally(() => followed && follow?.(body.workspace_id, from)),
    );
    if (followed) {
      follow?.(from, body.workspace_id);
    }
  };

  const actions = {
    placeWorkspace: (id: string, index: number) => {
      const tree = held();
      const was = tree === undefined ? -1 : workspacesOf(tree).findIndex((workspace) => workspace.id === id);
      if (was !== -1 && was !== index) {
        recordUndo({ label: "move the workspace", undo: () => putWorkspace(id, was) });
      }
      return putWorkspace(id, index);
    },
    placeFolder: (id: string, index: number) => {
      const tree = held();
      const folder = tree?.folders.find((candidate) => candidate.id === id);
      const was = tree === undefined || folder === undefined ? -1 : sectionOf(tree, folder.workspace_id, null, "pinned").indexOf(id);
      if (was !== -1 && was !== index) {
        recordUndo({ label: "move the folder", undo: () => putFolder(id, was) });
      }
      return putFolder(id, index);
    },
    /** Puts a tab at `index` of `tier` in `folder` (null is the root); left out, the tab stays in the folder it is in. */
    placeTab: (id: string, tier: Tier, index: number, folder?: string | null) => {
      const tree = held();
      const tab = tree?.tabs.find((candidate) => candidate.id === id);
      const to = folder === undefined ? (tab === undefined ? null : folderIdOf(tab)) : folder;
      if (tree !== undefined && tab !== undefined) {
        const was = tierOf(tab);
        const wasIn = folderIdOf(tab);
        const at = sectionOf(tree, tab.workspace_id, wasIn, was).indexOf(id);
        const label = wasIn !== to ? "move the tab" : was === tier ? "move the tab" : tier === "pinned" ? "pin the tab" : "unpin the tab";
        if (was !== tier || at !== index || wasIn !== to) {
          // Nas forgets a tab's home as it is unpinned and would take the place it is at now for a new one, so the undo names the home it had.
          const field = tab.kind === "file" ? "pinned_path" : tab.kind === "terminal" ? "pinned_cwd" : "pinned_url";
          const home = was === "pinned" && tier === "temporary" ? homeOf(tab) : "";
          const view = homeView(tab);
          recordUndo({
            label,
            undo: async () => {
              await putTab(id, was, at, wasIn);
              if (home !== "") {
                await queued("pin the tab", { kind: "patch", id, body: { [field]: home, ...(view === undefined ? {} : { pinned_view: view }) } });
              }
            },
          });
        }
      }
      return putTab(id, tier, index, to);
    },
    /**
     * Makes a folder at the end of a user workspace: it is shown at once under a client-made id and the create reaches Nas through the retry queue. Resolves with the folder as shown.
     */
    createFolder: async (workspace: string, name: string): Promise<NasWebFolder> => {
      const before = held();
      const id = mintFolderId();
      const folder: NasWebFolder = { id, workspace_id: workspace, name, order: before === undefined ? 0 : sectionOf(before, workspace, null, "pinned").length };
      await queued("create the folder", { kind: "newFolder", id, workspace, body: { id, name }, folder });
      recordUndo({ label: "create the folder", undo: () => removeFolder(id) });
      return folder;
    },
    renameFolder: async (id: string, name: string): Promise<void> => {
      const was = held()?.folders.find((folder) => folder.id === id)?.name;
      await nameFolder(id, name);
      if (was !== undefined && was !== name) {
        recordUndo({ label: "rename the folder", undo: () => nameFolder(id, was) });
      }
    },
    /** Deletes a folder at once; one that holds tabs is refused (see {@link removeFolder}) and that is thrown. Cmd+Z makes it again where it was. */
    deleteFolder: async (id: string): Promise<void> => {
      const folder = held()?.folders.find((candidate) => candidate.id === id);
      await removeFolder(id);
      if (folder !== undefined) {
        recordUndo({
          label: `delete ${folder.name}`,
          undo: async () => {
            await queued("restore the folder", { kind: "newFolder", id: folder.id, workspace: folder.workspace_id, body: { id: folder.id, name: folder.name }, folder });
            await queued("restore the folder position", { kind: "folder", id: folder.id, body: { order: folder.order } });
          },
        });
      }
    },
    /** Changes a pinned tab's bookmark; the page it is on is left alone. */
    setPinnedUrl: (id: string, url: string) => waited(() => nas.web.patchTab(id, { pinned_url: url })),
    /** Unloads a terminal tab: its shell ends with everything running in it, and the tab stays where it was. Shown once the box has done it. */
    unloadTerminal: async (id: string): Promise<void> => {
      const unloaded = await nas.web.unloadTerminal(id);
      queryClient.setQueryData<NasWebTree>(WEB_TREE_KEY, (tree) => (tree === undefined ? tree : { ...tree, tabs: tree.tabs.map((tab) => (tab.id === id ? unloaded : tab)) }));
    },

    /** Loads an unloaded terminal tab: the box starts a shell in the folder it was left in, with its history. */
    loadTerminal: async (id: string): Promise<void> => {
      const loaded = await nas.web.opened(id);
      queryClient.setQueryData<NasWebTree>(WEB_TREE_KEY, (tree) => (tree === undefined ? tree : { ...tree, tabs: tree.tabs.map((tab) => (tab.id === id ? loaded : tab)) }));
    },

    /** Double-clicking a pinned tab, the one way it goes back to its bookmark: the page running here is sent there, and a tab not running here has its pointer put there, so it opens there here and on any other device. */
    goHome: async (tab: NasWebTab): Promise<void> => {
      if (tab.kind === "file") {
        // Home is a place and a view: a box that keeps no view sends the file home to its text.
        places.ask(tab.id, tab.pinned_path ?? tab.path ?? "", homeView(tab) ?? "edit");
        await waited(() => nas.web.patchTab(tab.id, { home: true, device: deviceId() }));
        return;
      }
      if (tab.kind === "terminal") {
        await waited(() => nas.web.patchTab(tab.id, { home: true, device: deviceId() }));
        return;
      }
      if (tab.pinned_url === undefined || tab.pinned_url === "") {
        return;
      }
      if (tab.where === "local" && litPage(tab.id) === undefined) {
        await queued("go to the pinned page", { kind: "local", id: tab.id, body: { url: tab.pinned_url, scroll: { x: 0, y: 0 } } });
      } else if (litPage(tab.id) !== undefined) {
        await browserEngine().control(tab.id, { op: "navigate", url: tab.pinned_url });
      }
    },
    /** Sends an idle terminal tab's shell to `cwd`. The box types the `cd` and answers where the shell is; a shell running something is refused (`terminal_busy`) and nothing is typed. The tab shows the new directory at once and is put back when the box refuses. */
    changeDir: async (tab: NasWebTab, cwd: string): Promise<void> => {
      const put = (terminal: NasWebTab["terminal"]) => queryClient.setQueryData<NasWebTree>(WEB_TREE_KEY, (tree) => (tree === undefined ? tree : { ...tree, tabs: tree.tabs.map((one) => (one.id === tab.id ? { ...one, terminal } : one)) }));
      put(tab.terminal === undefined ? undefined : { ...tab.terminal, cwd });
      try {
        await waited(() => nas.web.patchTab(tab.id, { cwd, device: deviceId() }));
      } catch (error) {
        put(tab.terminal);
        throw error;
      }
    },
    /** Update pinned tab, in whichever of its cases the tab is in. */
    updatePinned: (tab: NasWebTab) =>
      tab.kind === "file" || tab.kind === "terminal"
        ? updatePinnedHome(tab, { file: places.get(tab.id) }, { putHome: (one, home, view) => queued("update the pinned tab", { kind: "patch", id: one.id, body: one.kind === "file" ? { pinned_path: home, ...(view === undefined ? {} : { pinned_view: view }) } : { pinned_cwd: home } }) })
        : updatePinnedTab(tab, { putPinnedUrl: (id, url) => queued("update the pinned tab", { kind: "patch", id, body: { pinned_url: url } }), setPinnedUrl: (id, url) => waited(() => nas.web.patchTab(id, { pinned_url: url })), failure: failureWords }),
    /**
     * Makes a workspace: the card is shown at once under a temporary id and the create goes to Nas through the retry queue. When the box answers, its workspace is put in the held
     * tree and `onMade` hears the temporary and the real id, so the choice can follow; Cmd-Z takes it back while nothing has been opened in it. `id` is the temporary id a card on screen already carries. A create the queue gives up on stays on screen with Retry (see {@link webOutbox}).
     */
    createWorkspace: (name: string, onMade?: (pendingId: string, id: string) => void, id?: string): NasWebWorkspace => {
      const workspace = pendingWorkspace(name, held() === undefined ? 0 : workspacesOf(held()!).length, id);
      webOutbox.enqueue(
        { kind: "newWorkspace", id: workspace.id, body: { name }, workspace },
        "create the workspace",
        () => {
          const made = createdWorkspaces.get(workspace.id);
          createdWorkspaces.delete(workspace.id);
          if (made !== undefined) {
            queryClient.setQueryData<NasWebTree>(WEB_TREE_KEY, (tree) => (tree === undefined || tree.workspaces.some((other) => other.id === made.id) ? tree : { ...tree, workspaces: [...tree.workspaces, made] }));
            onMade?.(workspace.id, made.id);
            // Taking back a workspace just made deletes it, but only while nothing has been opened in it: one in use is deleted from its menu, where what is lost is said.
            recordUndo({
              label: `make ${made.name}`,
              undo: () => {
                if ((held()?.tabs ?? []).some((tab) => tab.workspace_id === made.id)) {
                  throw new Error("It has tabs open now; delete it from its menu.");
                }
                forgetSnapshots((held()?.tabs ?? []).filter((tab) => tab.workspace_id === made.id).map((tab) => tab.id));
                return waited(() => nas.web.deleteWorkspace(made.id));
              },
            });
          }
          void settle();
        },
        () => {
          clearWarning("web-outbox");
          return true;
        },
      );
      return workspace;
    },
    renameWorkspace: async (id: string, name: string): Promise<void> => {
      const was = held()?.workspaces.find((workspace) => workspace.id === id)?.name;
      await nameWorkspace(id, name);
      if (was !== undefined && was !== name) {
        recordUndo({ label: "rename the workspace", undo: () => nameWorkspace(id, was) });
      }
    },
    deleteWorkspace: (id: string) => {
      forgetSnapshots((held()?.tabs ?? []).filter((tab) => tab.workspace_id === id).map((tab) => tab.id));
      return waited(() => nas.web.deleteWorkspace(id));
    },
    /** Opens a page in a new tab (see {@link makePage}): last among the temporary tabs, or right after `after` (`""` is the first of them); `id` is the id it is made under. */
    createTab: (workspace: string, url: string, after?: string, id?: string): Promise<NasWebTab> => makePage(workspace, url, { after, id }),
    /** Makes a file tab pointing at a box path, in `folder` (left out or null is the workspace root). */
    createFileTab: (workspace: string, target: FileTarget, place: TabPlace = {}): Promise<NasWebTab> => make(workspace, fileTab(target), place),
    /**
     * Opens a file or folder of the box as a new tab at `place` of a workspace (null is last among its temporary tabs), where a file row was dropped: pinned when the place is among the pinned or in a folder.
     * The tab is made under `id` and shown at once. Cmd-Z deletes it again.
     */
    openFileAt: async (workspace: string, target: FileTarget, { id, place }: { id: string; place: { tier: Tier; folder: string | null; index: number } | null }): Promise<NasWebTab> => {
      const tree = held();
      const temporary = place !== null && place.tier === "temporary" && place.folder === null && tree !== undefined;
      const tab = await make(workspace, fileTab(target), { id, folder: place?.folder ?? null, ...(temporary ? { after: afterOf(sectionOf(tree, workspace, null, "temporary"), id, place.index) ?? "" } : {}) });
      if (place !== null && !temporary) {
        await putTab(id, "pinned", place.index, place.folder);
      }
      recordUndo({ label: `open ${tabName(tab)}`, undo: () => queued("delete the tab", { kind: "delete", id: nowOf(id) }) });
      return tab;
    },
    /** Makes a terminal in a user workspace, its shell starting in `cwd` (left out, the box home). The box chooses the terminal's own id. */
    createTerminal: (workspace: string, place: TabPlace = {}, cwd?: string): Promise<NasWebTab> => make(workspace, terminalTab(cwd), place),
    /**
     * Turns a tab into another kind where it stands: the same tab, in the same place, pin and folder. It shows at once and the one operation reaches Nas through the retry queue, which may send it
     * twice with the same result. The box makes the new content first and ends the old only when that worked; what this device ran of the old (a page of its own) goes once the box has said so.
     * When Nas refuses, the tab is what it was again and a toast says why.
     * A shell that is running something is ended only with `endRunning`, which is never queued, saved or retried, so it cannot end a command started after the confirmation: it is sent once, and shows once Nas has done it.
     */
    become: async (tab: NasWebTab, chosen: { kind: "web"; url: string } | { kind: "file"; target: FileTarget } | { kind: "terminal"; cwd?: string }, endRunning = false): Promise<void> => {
      const target: NasWebTabTarget =
        chosen.kind === "web" ? { kind: "web", url: chosen.url, ...(localEngineAvailable() ? { where: "local" } : {}) }
        : chosen.kind === "file" ? fileTab(chosen.target)
        // A pinned terminal's home is the folder its shell starts in, so one is always named.
        : terminalTab(chosen.cwd ?? (tab.pinned ? BOX_HOME : undefined));
      const op: OutboxOp = { kind: "become", id: tab.id, body: target, tab: becomeTab(tab, target) };
      const ranHere = tab.kind === "web" && tab.where === "local";
      const turned = () => {
        forgetSnapshot(tab.id);
        if (ranHere && litPage(tab.id) !== undefined) {
          dropReport(tab.id);
          markShutting(tab.id, browserEngine().close(tab.id).catch(() => undefined));
          // The page is forgotten here too: the tab keeps its id, and one turned back into a page would be taken for the page that left.
          markDim(tab.id);
        }
        show(op);
        void settle();
      };
      const refused = (error: unknown) => pushToast({ key: "web-become", tone: "error", title: "Couldn’t open that here", body: failureWords(error) });
      dropReport(tab.id);
      await queryClient.cancelQueries({ queryKey: WEB_TREE_KEY });
      // A shell is never turned on a guess: the box looks at it as the request arrives and says whether it holds anything, so this waits for its answer and is sent once, never queued.
      // Without `endRunning` a shell that holds a command or a job is refused as `terminal_busy`, which is thrown for the caller to ask about; with it the shell is ended.
      if (endRunning || tab.kind === "terminal") {
        try {
          await nas.web.become(tab.id, target, endRunning);
        } catch (error) {
          void settle();
          if (!endRunning && webErrorType(error) === "terminal_busy") {
            throw error;
          }
          refused(error);
          return;
        }
        turned();
        return;
      }
      show(op);
      webOutbox.enqueue(
        op,
        "open that",
        turned,
        (error) => {
          void settle();
          if (isTransient(error)) {
            return false;
          }
          // A refusal is the box's answer, which asking again does not change: the tab is what it was.
          webOutbox.drop(op);
          refused(error);
          return true;
        },
      );
    },
    /** Remembers where a file tab was left: on screen at once, and sent through the retry queue as a view state, which Nas takes alone and without a new revision. */
    setViewState: (id: string, viewState: NasWebViewState): void => {
      queryClient.setQueryData<NasWebTree>(WEB_TREE_KEY, (tree) => tree === undefined ? tree : { ...tree, tabs: tree.tabs.map((tab) => (tab.id === id ? { ...tab, view_state: viewState } : tab)) });
      webOutbox.enqueue({ kind: "patch", id, body: { view_state: viewState, device: deviceId() } }, "remember where the file was left", undefined, () => void settle());
    },
    /** Tells the box where a file tab is now, so another device opens it there: on screen at once, and sent through the retry queue as the tab's current path, alone and without a new revision. The pinned path is not touched. */
    setPlace: (id: string, link: string): void => {
      queryClient.setQueryData<NasWebTree>(WEB_TREE_KEY, (tree) => tree === undefined ? tree : { ...tree, tabs: tree.tabs.map((tab) => (tab.id === id ? { ...tab, path: link } : tab)) });
      webOutbox.enqueue({ kind: "patch", id, body: { path: link, device: deviceId() } }, "follow the file tab", undefined, () => void settle());
    },
    /** Opens a page in a workspace: the tab already showing that page when there is one, else a new tab, made as {@link makePage} makes one. Resolves with the tab to show. */
    open: async (workspace: string, url: string): Promise<NasWebTab> => {
      const tree = held();
      return (tree === undefined ? null : findOpenTab(tree, workspace, url)) ?? makePage(workspace, url, {});
    },
    /**
     * Closes a tab: its page is unloaded and the tab stays as a pointer at the page it was on, a pinned one too (only {@link goHome} returns it to its bookmark). A tab that is already only a pointer is left alone: deleting is
     * {@link deleteTab}. A box tab is closed on the box. Resolves true when it closed, false when the page kept it open to ask something (its prompt is waiting in the tab).
     */
    closeTab: (id: string): Promise<boolean> => timed("tab_close", async () => {
      const local = held()?.tabs.find((tab) => tab.id === id);
      if (local?.where === "local") {
        const page = litPage(id);
        if (page === undefined) {
          return true;
        }
        rememberClosed(local.workspace_id, page.url);
        dropReport(id);
        // Where the page is scrolled is read before it goes: with its address it is where the tab was left, for this device and the next one to open it.
        const scroll = await scrollOf(id);
        // The row dims at once; the engine reads the page's sign-ins and shuts it behind that.
        const closing = browserEngine().close(id).catch(() => undefined);
        markDim(id);
        // Undoing puts the pointer back on the page it showed and opens it again.
        recordUndo({
          label: "unload the tab",
          undo: async () => {
            await queued("reopen the tab", { kind: "local", id, body: { url: page.url, title: page.title } });
            setOpenTab(id);
          },
        });
        // Nas has no close route for a local tab, so the device reports the page it was on as the pointer's address. A pinned tab is not sent home: its drifted address, history and scroll stay the shared current place, and only the double-click returns it to the bookmark.
        const left = { ...(page.url !== "" && page.url !== local.url ? { url: page.url, title: page.title } : {}), ...(scroll === undefined ? {} : { scroll }) };
        if (Object.keys(left).length > 0) {
          await queued("unload the tab", { kind: "local", id, body: left });
        } else {
          void settle();
        }
        await closing;
        return true;
      }
      // A page on the box: the row dims at once. A page that asks to stay open (or a refusal) comes back with the next read.
      await queryClient.cancelQueries({ queryKey: WEB_TREE_KEY });
      queryClient.setQueryData<NasWebTree>(WEB_TREE_KEY, (tree) => (tree === undefined ? tree : { ...tree, tabs: tree.tabs.map((tab) => (tab.id === id && tab.kind === "web" ? { ...tab, state: "frozen" as const } : tab)) }));
      return (await waited(() => nas.web.closeTab(id))) === null;
    }),
    /** Deletes a tab for good, after unloading its page. Cmd+Z makes a local tab again where it was. */
    deleteTab: (tab: NasWebTab): Promise<void> => timed("tab_delete", async () => {
      forgetSnapshot(tab.id);
      if (tab.kind !== "web") {
        await queued("delete the tab", { kind: "delete", id: tab.id });
        if (tab.kind === "file" || tab.kind === "terminal") {
          // A file tab comes back where it was left; a terminal comes back as a new shell in the directory it was in.
          recordUndo({
            label: `delete ${tabName(tab)}`,
            undo: async () => {
              if (webOutbox.cancelDelete(tab.id)) {
                return settle();
              }
              const folder = folderIdOf(tab);
              const place = tab.kind === "file" ? { path: tab.path } : { cwd: tab.terminal?.cwd ?? tab.pinned_cwd };
              await waited(() => nas.web.createTab(tab.workspace_id, { id: mintTabId(), kind: tab.kind as "file" | "terminal", ...place, pinned: tab.pinned, ...(folder === null ? {} : { folder_id: folder }) }));
            },
          });
        }
        return;
      }
      if (tab.where !== "local") {
        await queued("delete the tab", { kind: "close", id: tab.id });
        return;
      }
      const lit = litPage(tab.id) !== undefined;
      if (lit) {
        dropReport(tab.id);
        markDim(tab.id);
      }
      const siblings = held() === undefined ? [] : siblingsOf(held()!, tab)[tab.pinned ? "pinned" : "temporary"];
      const before = siblings[siblings.findIndex((other) => other.id === tab.id) - 1];
      await queued("delete the tab", { kind: "delete", id: tab.id });
      // The row is already gone; the engine shuts the page behind it.
      if (lit) {
        void browserEngine().close(tab.id).catch(() => undefined);
      }
      recordUndo({
        label: `delete ${tabName(tab)}`,
        undo: () => {
          // Still waiting in the queue: taking it out is the whole undo.
          if (webOutbox.cancelDelete(tab.id)) {
            return settle();
          }
          return waited(() => nas.web.createTab(tab.workspace_id, { url: tab.url === "" ? "about:blank" : tab.url, where: "local", pinned: tab.pinned, after: before?.id, ...(folderIdOf(tab) === null ? {} : { folder_id: folderIdOf(tab)! }) }));
        },
      });
    }),
    /**
     * Moves a page tab to another workspace at once, where it is what it was: a pinned tab lands last among the pinned at the root, out of its folder (which the other workspace does not have) and with its bookmark, and a
     * temporary tab lands last among the temporary; with `place` it lands there instead, pinned or not as that tier is (a drag that went to the other workspace first). A tab on this device keeps its id and its page opens in the
     * other profile, signed out; a box tab is reopened by Nas under a new id, which replaces the old one here when Nas answers. `follow` is told when the open tab changes workspace (see {@link shift}), so the sidebar can show
     * where it went. Cmd+Z puts it back in its workspace, folder, tier and place, with its bookmark.
     */
    moveTab: async (id: string, workspace: string, follow?: (from: string, to: string) => void, place?: { tier: Tier; folder: string | null; index: number }): Promise<void> => {
      const tree = held();
      const was = tree?.tabs.find((tab) => tab.id === id);
      if (tree === undefined || was === undefined || was.workspace_id === workspace) {
        return;
      }
      const folder = folderIdOf(was);
      const section = sectionOf(tree, was.workspace_id, folder, tierOf(was));
      const before = section[section.indexOf(id) - 1] ?? "";
      // Carried to a place among the other workspace's tabs: the one move names its tier, its folder and the tab it follows there.
      const there = place === undefined ? null : afterOf(sectionOf(tree, workspace, place.folder, place.tier), id, place.index) ?? "";
      await shift(id, was.workspace_id, place === undefined || there === null ? { workspace_id: workspace, pinned: was.pinned } : { workspace_id: workspace, pinned: place.tier === "pinned", after: there, ...(place.folder === null ? {} : { folder_id: place.folder }) }, follow);
      recordUndo({
        label: "move the tab",
        undo: () => {
          const now = held();
          const after = nowOf(before);
          const there = after === "" || now === undefined || sectionOf(now, was.workspace_id, folder, tierOf(was)).includes(after);
          return shift(id, workspace, { workspace_id: was.workspace_id, pinned: was.pinned, ...(folder === null ? {} : { folder_id: folder }), ...(there ? { after } : {}), ...(was.pinned && was.pinned_url !== undefined && was.pinned_url !== "" ? { pinned_url: was.pinned_url } : {}) }, follow);
        },
      });
    },
  };
  return {
    ...actions,
    ...composedActions({
      held,
      queued,
      goHome: actions.goHome,
      updatePinned: actions.updatePinned,
      closeLocal: actions.closeTab,
      forget: (tabs) => {
        forgetSnapshots(tabs.map((tab) => tab.id));
        for (const tab of tabs.filter((one) => one.where === "local" && litPage(one.id) !== undefined)) {
          dropReport(tab.id);
          markDim(tab.id);
          void browserEngine().close(tab.id).catch(() => undefined);
        }
      },
    }),
  };
}

/** What {@link useWebActions} returns. */
export type WebActions = ReturnType<typeof useWebActions>;

export { failureWords };
