import { useQueryClient } from "@tanstack/react-query";
import { nas } from "../../../shared/api";
import type { NasWebTabTarget } from "../../../shared/api/nas/web";
import { clearWarning } from "../../../contexts/health";
import { recordUndo } from "../../../contexts/undo";
import type { NasWebFolder, NasWebTab, NasWebTree, NasWebViewState, NasWebWorkspace } from "../../../types/nas";
import { afterOf, folderIdOf, sectionOf, siblingsOf, tabName, tierOf, workspacesOf, withFolderIn, withTabIn, withWorkspaceAt, type Tier } from "../tree";
import { updatePinnedHome, updatePinnedTab } from "../pin";
import { places } from "../file/places";
import { deviceId } from "../file/sync";
import { findOpenTab } from "../resolveOpen";
import { tabPathOf, type FileTarget } from "../file/target";
import { baseName } from "../../../shared/lib/content/fileLink";
import { browserEngine, localEngineAvailable } from "../../../shared/desktop/browser";
import { dropReport, litPage, markDim, rememberClosed } from "../local/store";
import { WEB_TREE_KEY } from "./keys";
import { timed } from "../../../shared/diagnostics/flash";
import { failureWords } from "./failure";
import { setOpenTab } from "../../../contexts/webTab";
import { becomeTab, mintFolderId, mintTabId, newTabOf, withMadeTab } from "./newTab";
import { forgetSnapshot, forgetSnapshots } from "../local/snapshots";
import { createdWorkspaces, webOutbox } from "./webOutbox";
import { pendingWorkspace } from "./newWorkspace";
import type { OutboxOp } from "./outbox";

/** Where a tab is made: last among the temporary tabs, right after the tab `after` (`""` is first), or last in `folder`. */
export type TabPlace = { after?: string; folder?: string | null };

const fileTab = (target: FileTarget): NasWebTabTarget => ({ kind: "file", path: tabPathOf(target), title: baseName(target.path) });
const terminalTab = (cwd: string | undefined): NasWebTabTarget => (cwd === undefined ? { kind: "terminal" } : { kind: "terminal", cwd });

/**
 * Every change the sidebar can make to the browsing tree. Pinning, reordering, closing and deleting are applied on screen first and reach Nas through the
 * retry queue (see `outbox.ts`); the tree is read again when Nas refuses one, with a toast carrying its reason. Creating a workspace is the same: the card shows first. Renaming, moving a tab to another workspace and deleting are not: they wait for
 * Nas, because a move reopens the page signed out and a delete erases a profile, and they throw so the dialog that asked can show why. Either
 * way the tree is read again afterwards, so what is shown is what Nas holds.
 */
export function useWebActions() {
  const queryClient = useQueryClient();
  const held = () => queryClient.getQueryData<NasWebTree>(WEB_TREE_KEY);
  const settle = () => queryClient.invalidateQueries({ queryKey: WEB_TREE_KEY });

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

  /** A change that is applied on screen at once and reaches Nas through the retry queue: it is never taken back, only reported when it finally cannot be sent. */
  const queued = async (label: string, apply: (tree: NasWebTree) => NasWebTree, op: OutboxOp): Promise<void> => {
    await queryClient.cancelQueries({ queryKey: WEB_TREE_KEY });
    const before = held();
    if (before !== undefined) {
      queryClient.setQueryData(WEB_TREE_KEY, apply(before));
    }
    webOutbox.enqueue(op, label, () => void settle(), () => void settle());
  };

  const waited = async <T>(send: () => Promise<T>): Promise<T> => {
    try {
      return await send();
    } finally {
      void settle();
    }
  };

  /**
   * Makes a tab of any kind, or a new tab for a null `target`: it gets an id of its own, is in the tree and is returned at once, and the create goes to Nas through the retry queue
   * under that id, so a retry makes one tab. A create the queue gives up on is reported with Retry and the tab goes.
   */
  const make = async (workspace: string, target: NasWebTabTarget | null, { after, folder = null }: TabPlace): Promise<NasWebTab> => {
    const before = held();
    if (before === undefined) {
      throw new Error("The workspaces have not loaded yet.");
    }
    const id = mintTabId();
    const blank = newTabOf(id, workspace);
    const made = withMadeTab(before, target === null ? blank : becomeTab(blank, target), after, folder);
    await queryClient.cancelQueries({ queryKey: WEB_TREE_KEY });
    queryClient.setQueryData(WEB_TREE_KEY, made.tree);
    webOutbox.enqueue({ kind: "create", id, workspace, body: { id, ...(target ?? { kind: "new" }), ...(after === undefined ? {} : { after }), ...(folder === null ? {} : { folder_id: folder }) }, tab: made.tab }, "open the tab", () => void settle(), () => void settle());
    return made.tab;
  };

  const putWorkspace = (id: string, index: number) => queued("move the workspace", (tree) => withWorkspaceAt(tree, id, index), { kind: "workspace", id, body: { order: index } });

  const putFolder = (id: string, index: number) => {
    const tree = held();
    const folder = tree?.folders.find((candidate) => candidate.id === id);
    const section = tree === undefined || folder === undefined ? [] : sectionOf(tree, folder.workspace_id, null, "pinned");
    return queued("move the folder", (current) => withFolderIn(current, id, index), { kind: "folder", id, body: { after: afterOf(section, id, index) ?? "" } });
  };

  /** Puts a tab at `index` of `tier` in `folder` (null is the root); the folder is named to the box only when the tab changes folder, as an older box takes no such field. */
  const putTab = (id: string, tier: Tier, index: number, folder: string | null) => {
    const tree = held();
    const tab = tree?.tabs.find((candidate) => candidate.id === id);
    const section = tree === undefined || tab === undefined ? [] : sectionOf(tree, tab.workspace_id, folder, tier);
    const change = { pinned: tier === "pinned", after: afterOf(section, id, index) ?? "", ...(tab === undefined || folderIdOf(tab) === folder ? {} : { folder_id: folder ?? "" }) };
    return queued(tier === "pinned" ? "pin the tab" : "move the tab", (current) => withTabIn(current, id, tier, index, folder), { kind: "patch", id, body: change });
  };

  return {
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
          recordUndo({ label, undo: () => putTab(id, was, at, wasIn) });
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
      await queryClient.cancelQueries({ queryKey: WEB_TREE_KEY });
      queryClient.setQueryData<NasWebTree>(WEB_TREE_KEY, (tree) => (tree === undefined ? tree : { ...tree, folders: [...tree.folders, folder] }));
      webOutbox.enqueue({ kind: "newFolder", id, workspace, body: { id, name }, folder }, "create the folder", () => void settle(), () => void settle());
      recordUndo({ label: "create the folder", undo: () => waited(() => nas.web.deleteFolder(id)) });
      return folder;
    },
    renameFolder: async (id: string, name: string): Promise<void> => {
      const was = held()?.folders.find((folder) => folder.id === id)?.name;
      await queued("rename the folder", (tree) => ({ ...tree, folders: tree.folders.map((folder) => (folder.id === id ? { ...folder, name } : folder)) }), { kind: "folder", id, body: { name } });
      if (was !== undefined && was !== name) {
        recordUndo({ label: "rename the folder", undo: () => queued("rename the folder", (tree) => ({ ...tree, folders: tree.folders.map((folder) => (folder.id === id ? { ...folder, name: was } : folder)) }), { kind: "folder", id, body: { name: was } }) });
      }
    },
    /** Deletes a folder once Nas has agreed: it refuses (`folder_not_empty`) while the folder holds tabs, and that refusal is thrown as Nas worded it. */
    deleteFolder: async (id: string): Promise<void> => {
      const folder = held()?.folders.find((candidate) => candidate.id === id);
      await waited(() => nas.web.deleteFolder(id));
      if (folder !== undefined) {
        recordUndo({ label: `delete ${folder.name}`, undo: () => waited(() => nas.web.createFolder(folder.workspace_id, { id: folder.id, name: folder.name })).then(() => queued("restore the folder position", (tree) => withFolderIn(tree, folder.id, folder.order), { kind: "folder", id: folder.id, body: { order: folder.order } })) });
      }
    },
    /** Changes a pinned tab's bookmark; the page it is on is left alone. */
    setPinnedUrl: (id: string, url: string) => waited(() => nas.web.patchTab(id, { pinned_url: url })),
    /** Double-clicking a pinned tab: the page running here goes back to the bookmark. A tab not running here is already at it when opened, so nothing is done. */
    goHome: async (tab: NasWebTab): Promise<void> => {
      if (tab.kind === "file") {
        places.ask(tab.id, tab.pinned_path ?? tab.path ?? "");
        await waited(() => nas.web.patchTab(tab.id, { home: true, device: deviceId() }));
        return;
      }
      if (tab.kind === "terminal") {
        await waited(() => nas.web.patchTab(tab.id, { home: true, device: deviceId() }));
        return;
      }
      if (tab.pinned_url !== undefined && tab.pinned_url !== "" && litPage(tab.id) !== undefined) {
        await browserEngine().control(tab.id, { op: "navigate", url: tab.pinned_url });
      }
    },
    /** Update pinned tab, in whichever of its cases the tab is in. */
    updatePinned: (tab: NasWebTab) => tab.kind === "file" || tab.kind === "terminal" ? updatePinnedHome(tab, { file: places.get(tab.id) }, { setHome: (one, home) => waited(() => nas.web.patchTab(one.id, one.kind === "file" ? { pinned_path: home } : { pinned_cwd: home })), failure: failureWords }) : updatePinnedTab(tab, { setPinnedUrl: (id, url) => waited(() => nas.web.patchTab(id, { pinned_url: url })), failure: failureWords }),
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
                const used = (held()?.tabs ?? []).filter((tab) => tab.workspace_id === made.id && tab.kind !== "new");
                if (used.length > 0) {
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
    renameWorkspace: async (id: string, name: string) => {
      const was = held()?.workspaces.find((workspace) => workspace.id === id)?.name;
      const renamed = await waited(() => nas.web.patchWorkspace(id, { name }));
      if (was !== undefined && was !== name) {
        recordUndo({ label: "rename the workspace", undo: () => waited(() => nas.web.patchWorkspace(id, { name: was })) });
      }
      return renamed;
    },
    deleteWorkspace: (id: string) => {
      forgetSnapshots((held()?.tabs ?? []).filter((tab) => tab.workspace_id === id).map((tab) => tab.id));
      return waited(() => nas.web.deleteWorkspace(id));
    },
    /** Opens a new tab, which becomes whatever is chosen in it (see {@link become}): last among the temporary tabs, or right after `after` (`""` is the first of them). */
    createNewTab: (workspace: string, after?: string): Promise<NasWebTab> => make(workspace, null, { after }),
    /**
     * Opens a page. A tab of Ankur's runs on this device when it has the local engine and is shown at once (see {@link make}); without the engine the page runs on the box, which makes the tab, so this waits for it.
     */
    createTab: (workspace: string, url: string, after?: string): Promise<NasWebTab> =>
      localEngineAvailable() ? make(workspace, { kind: "web", url, where: "local" }, { after }) : adopt(() => nas.web.createTab(workspace, { url, after })),
    /** Makes a file tab pointing at a box path, in `folder` (left out or null is the workspace root). */
    createFileTab: (workspace: string, target: FileTarget, place: TabPlace = {}): Promise<NasWebTab> => make(workspace, fileTab(target), place),
    /** Makes a terminal in a user workspace, its shell starting in `cwd` (left out, the box home). The box chooses the terminal's own id. */
    createTerminal: (workspace: string, place: TabPlace = {}, cwd?: string): Promise<NasWebTab> => make(workspace, terminalTab(cwd), place),
    /**
     * Turns a new tab into what was chosen in it, in place: the same tab, where it stood. It shows at once and the one operation reaches Nas through the retry queue, which may send it
     * twice with the same result. When Nas refuses it (a folder that is gone), the tab is a new tab again and a toast says why.
     */
    become: async (tab: NasWebTab, chosen: { kind: "web"; url: string } | { kind: "file"; target: FileTarget } | { kind: "terminal"; cwd?: string }): Promise<void> => {
      const target: NasWebTabTarget = chosen.kind === "web" ? { kind: "web", url: chosen.url, ...(localEngineAvailable() ? { where: "local" } : {}) } : chosen.kind === "file" ? fileTab(chosen.target) : terminalTab(chosen.cwd);
      const shown = (tree: NasWebTree): NasWebTree => ({ ...tree, tabs: tree.tabs.map((other) => (other.id === tab.id && other.kind === "new" ? becomeTab(other, target) : other)) });
      await queryClient.cancelQueries({ queryKey: WEB_TREE_KEY });
      queryClient.setQueryData<NasWebTree>(WEB_TREE_KEY, (tree) => (tree === undefined ? tree : shown(tree)));
      webOutbox.enqueue(
        { kind: "become", id: tab.id, body: target, tab: becomeTab(tab, target) },
        "open that",
        () => {
          // A tree read while this waited holds the new tab; the queue no longer covers for it.
          queryClient.setQueryData<NasWebTree>(WEB_TREE_KEY, (tree) => (tree === undefined ? tree : shown(tree)));
          void settle();
        },
        () => void settle(),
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
    /** Opens a page in a workspace: the tab already showing that page when there is one, else a new tab. Resolves with the tab to show. */
    open: async (workspace: string, url: string): Promise<NasWebTab> => {
      const tree = held();
      return (tree === undefined ? null : findOpenTab(tree, workspace, url)) ?? adopt(() => nas.web.createTab(workspace, localEngineAvailable() ? { url, where: "local" } : { url }));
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
        // The row dims at once; the engine reads the page's sign-ins and shuts it behind that.
        const closing = browserEngine().close(id).catch(() => undefined);
        markDim(id);
        // Undoing puts the pointer back on the page it showed and opens it again.
        recordUndo({
          label: "close the tab",
          undo: async () => {
            await queued("reopen the tab", (tree) => ({ ...tree, tabs: tree.tabs.map((tab) => (tab.id === id ? { ...tab, url: page.url } : tab)) }), { kind: "local", id, body: { url: page.url, title: page.title } });
            setOpenTab(id);
          },
        });
        // Nas has no close route for a local tab, so the device reports the page it was on as the pointer's address. A pinned tab is not sent home: its drifted address, history and scroll stay the shared current place, and only the double-click returns it to the bookmark.
        if (page.url !== "" && page.url !== local.url) {
          await queued("close the tab", (tree) => ({ ...tree, tabs: tree.tabs.map((tab) => (tab.id === id ? { ...tab, url: page.url } : tab)) }), { kind: "local", id, body: { url: page.url, title: page.title } });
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
      const gone = (tree: NasWebTree): NasWebTree => ({ ...tree, tabs: tree.tabs.filter((other) => other.id !== tab.id) });
      if (tab.kind !== "web") {
        await queued("delete the tab", gone, { kind: "delete", id: tab.id });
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
        await queued("delete the tab", gone, { kind: "close", id: tab.id });
        return;
      }
      const lit = litPage(tab.id) !== undefined;
      if (lit) {
        dropReport(tab.id);
        markDim(tab.id);
      }
      const siblings = held() === undefined ? [] : siblingsOf(held()!, tab)[tab.pinned ? "pinned" : "temporary"];
      const before = siblings[siblings.findIndex((other) => other.id === tab.id) - 1];
      await queued("delete the tab", gone, { kind: "delete", id: tab.id });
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
    /** Reopens a tab in another workspace as a temporary tab there (out of any folder, unpinned, whatever it was); resolves with the tab's new id. Undo puts it back as it was. */
    moveTab: async (id: string, workspace: string) => {
      const was = held()?.tabs.find((tab) => tab.id === id);
      const moved = await waited(() => nas.web.moveTab(id, { workspace_id: workspace, pinned: false }));
      if (was !== undefined && was.workspace_id !== workspace) {
        const folder = folderIdOf(was);
        recordUndo({ label: "move the tab", undo: () => waited(() => nas.web.moveTab(moved.tab.id, { workspace_id: was.workspace_id, pinned: was.pinned, ...(folder === null ? {} : { folder_id: folder }) })) });
      }
      return moved;
    },
  };
}

/** What {@link useWebActions} returns. */
export type WebActions = ReturnType<typeof useWebActions>;

export { failureWords };
