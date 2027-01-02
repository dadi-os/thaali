import type { NasWebPaneTab, NasWebSeat, NasWebTabTarget } from "../../../shared/api/nas/web";
import type { NasWebLayout, NasWebTab, NasWebTree } from "../../../types/nas";
import { recordUndo } from "../../../contexts/undo";
import { getOpenTab, setOpenTab } from "../../../contexts/webTab";
import { deviceId } from "../file/sync";
import { becomeTab, mintTabId, seatOf } from "../data/newTab";
import type { OutboxOp } from "../data/outbox";
import { folderIdOf, isPane, sectionOf, tabName, tierOf, type Tier } from "../tree";
import { hasLeaf, layoutFor, leavesOf, MAX_PANES, replaceLeaf, sameLayout, type DropSpot, type Layout } from "./layout";
import { canBePane, composedOf, isComposed, panesAway, panesOf } from "./model";

/** What joins a view: a tab there is, or one to make as it joins. */
export type Joining = { tab: NasWebTab } | { make: NasWebTabTarget; id?: string };

/** What the composed actions need of {@link useWebActions}: the tree on screen, the queue, and the single-tab actions a composed tab passes on to its panes. */
export type ComposedDeps = {
  held: () => NasWebTree | undefined;
  queued: (label: string, op: OutboxOp) => Promise<void>;
  goHome: (tab: NasWebTab) => Promise<void>;
  updatePinned: (tab: NasWebTab) => Promise<unknown>;
  /** Unloads a page of this device; what runs on the box is unloaded by the box. */
  closeLocal: (id: string) => Promise<boolean>;
  /** Lets go of what this device keeps of tabs that are gone. */
  forget: (tabs: readonly NasWebTab[]) => void;
};

/** A tab to make, as a compose or a joining names it: a page carries no kind. */
function entryOf(id: string, target: NasWebTabTarget): NasWebPaneTab {
  if (target.kind === "web") {
    const { kind: _kind, ...page } = target;
    return { id, ...page };
  }
  return { id, ...target };
}

/** A tab described again, as a request makes it: where it was, as what it was. */
function described(tab: NasWebTab): NasWebTabTarget {
  switch (tab.kind) {
    case "file":
      return { kind: "file", path: tab.path ?? "", ...(tab.title === "" ? {} : { title: tab.title }) };
    case "terminal": {
      const cwd = tab.terminal?.cwd ?? tab.pinned_cwd;
      return { kind: "terminal", ...(cwd === undefined ? {} : { cwd }) };
    }
    default:
      return { kind: "web", url: tab.url === "" ? "about:blank" : tab.url, ...(tab.where === "local" ? { where: "local" as const } : {}) };
  }
}

/** The seat a tab has, for a pane that is sent back to it. */
function seatNow(tree: NasWebTree, tab: NasWebTab): NasWebSeat {
  const folder = folderIdOf(tab);
  const section = sectionOf(tree, tab.workspace_id, folder, tierOf(tab));
  return { pinned: tab.pinned, folder_id: folder ?? "", after: section[section.indexOf(tab.id) - 1] ?? "" };
}

/**
 * Every change to a composed tab. Each is shown at once and reaches Nas through the retry queue in one request; a composed tab is one thing, so hiding, unloading and deleting act on all of it, and a pane leaves only by being taken out.
 * Moving a divider is not on the undo stack; everything else is undone by the request that puts back what was.
 */
export function composedActions({ held, queued, goHome, updatePinned, closeLocal, forget }: ComposedDeps) {
  const find = (id: string) => held()?.tabs.find((tab) => tab.id === id);
  const putLayout = (id: string, layout: NasWebLayout) => queued("arrange the panes", { kind: "patch", id, body: { layout, device: deviceId() } });
  /** Takes a pane out. When that ends the composed tab and it is the one on show, the tab left is shown in its place. */
  const remove = async (id: string, pane: string, body: { layout?: NasWebLayout; to?: NasWebSeat }) => {
    const composed = find(id);
    const rest = composed?.layout === undefined ? [] : leavesOf(composed.layout).filter((leaf) => leaf !== pane);
    await queued("take the pane out", { kind: "removePane", id, tab: pane, body });
    if (rest.length === 1 && getOpenTab() === id) {
      setOpenTab(rest[0]!);
    }
  };

  /** Puts a composed tab back as it was: the panes it had, in the seat of one of them. */
  const restore = async (was: NasWebTab, panes: readonly NasWebTab[], host: string): Promise<void> => {
    if (was.layout === undefined) {
      return;
    }
    await queued("compose the tabs", {
      kind: "compose",
      id: was.id,
      body: { id: was.id, workspace_id: was.workspace_id, host, tabs: panes.map((pane) => ({ id: pane.id })), layout: was.layout, ...(was.name === undefined ? {} : { name: was.name }), ...(was.pinned_layout === undefined ? {} : { pinned_layout: was.pinned_layout }) },
      made: [],
    });
  };

  return {
    /**
     * A tab joins the view of `host` at `spot`: a plain tab becomes the first pane of a new composed tab in its own seat, and a composed tab takes one more pane. `joining` is a tab there is (taken out of another composed tab when it was a pane there) or
     * one made in the same request. Resolves with the ids of the composed tab and the pane, or null when nothing can join (four panes, a tab that cannot be a pane, another workspace).
     */
    join: async (host: NasWebTab, joining: Joining, spot: DropSpot): Promise<{ composed: string; pane: string } | null> => {
      const tree = held();
      if (tree === undefined) {
        return null;
      }
      const paneId = "tab" in joining ? joining.tab.id : (joining.id ?? mintTabId());
      const made = "make" in joining ? becomeTab(seatOf(paneId, host.workspace_id), joining.make) : undefined;
      const entry: NasWebPaneTab = "make" in joining ? entryOf(paneId, joining.make) : { id: paneId };
      if ("tab" in joining && (!canBePane(joining.tab) || joining.tab.workspace_id !== host.workspace_id || joining.tab.id === host.id)) {
        return null;
      }
      const before = "tab" in joining ? composedOf(tree, joining.tab) : undefined;
      const seat = "tab" in joining && before === undefined ? seatNow(tree, joining.tab) : undefined;
      const undoJoin = (composed: string) => async () => {
        const now = find(composed);
        if (now !== undefined && now.layout !== undefined && hasLeaf(now.layout, paneId)) {
          await remove(composed, paneId, seat === undefined ? {} : { to: seat });
        }
        if (made !== undefined) {
          await queued("delete the tab", { kind: "delete", id: paneId });
        }
      };
      if (isComposed(host)) {
        if (host.layout === undefined || (before?.id === host.id ? false : leavesOf(host.layout).length >= MAX_PANES)) {
          return null;
        }
        const layout = layoutFor(host.layout, paneId, spot);
        if (layout === null) {
          return null;
        }
        if (before?.id === host.id) {
          const was = host.layout;
          if (!sameLayout(was, layout, 0)) {
            await putLayout(host.id, layout);
            recordUndo({ label: "move the pane", undo: () => putLayout(host.id, was) });
          }
          return { composed: host.id, pane: paneId };
        }
        const pinnedSpot: DropSpot = spot.kind === "beside" && host.pinned_layout !== undefined && !hasLeaf(host.pinned_layout, spot.at) ? { kind: "edge", side: spot.side } : spot;
        const pinned = host.pinned_layout === undefined ? undefined : (layoutFor(host.pinned_layout, paneId, pinnedSpot) ?? undefined);
        await queued("add the pane", { kind: "addPane", id: host.id, body: { tab: entry, layout, ...(pinned === undefined ? {} : { pinned_layout: pinned }) }, ...(made === undefined ? {} : { made }) });
        recordUndo({ label: "add the pane", undo: undoJoin(host.id) });
        return { composed: host.id, pane: paneId };
      }
      if (!canBePane(host) || isPane(host)) {
        return null;
      }
      const id = mintTabId();
      const layout = layoutFor({ pane: host.id }, paneId, spot);
      if (layout === null) {
        return null;
      }
      await queued("compose the tabs", { kind: "compose", id, body: { id, workspace_id: host.workspace_id, host: host.id, tabs: [{ id: host.id }, entry], layout }, made: made === undefined ? [] : [made] });
      recordUndo({ label: "compose the tabs", undo: undoJoin(id) });
      return { composed: id, pane: paneId };
    },

    /**
     * Takes a pane out of its composed tab, as the ordinary tab it always was: to `place` when one is named, else just after the composed tab's row. With one pane left the composed tab ends and the other tab stands in its seat.
     * Cmd+Z puts the view back as it was.
     */
    takeOut: async (pane: NasWebTab, place?: { tier: Tier; folder: string | null; index: number }): Promise<void> => {
      const tree = held();
      const composed = tree === undefined ? undefined : composedOf(tree, pane);
      if (tree === undefined || composed === undefined || composed.layout === undefined) {
        return;
      }
      const panes = panesOf(tree, composed);
      let to: NasWebSeat | undefined;
      if (place !== undefined) {
        const section = sectionOf(tree, composed.workspace_id, place.folder, place.tier).filter((id) => id !== pane.id);
        // The composed tab's own row is gone when it ends here, and the tab left stands where it was.
        const rest = panes.filter((one) => one.id !== pane.id);
        const before = section[place.index - 1] ?? "";
        to = { pinned: place.tier === "pinned", folder_id: place.folder ?? "", after: before === composed.id && rest.length === 1 ? rest[0]!.id : before };
      }
      await remove(composed.id, pane.id, to === undefined ? {} : { to });
      recordUndo({
        label: "take the pane out",
        undo: async () => {
          const now = find(composed.id);
          if (now === undefined) {
            const host = panes.find((one) => one.id !== pane.id) ?? pane;
            await restore(composed, panes, host.id);
          } else if (composed.layout !== undefined) {
            await queued("add the pane", { kind: "addPane", id: composed.id, body: { tab: { id: pane.id }, layout: composed.layout, ...(composed.pinned_layout === undefined ? {} : { pinned_layout: composed.pinned_layout }) } });
          }
        },
      });
    },

    /** A divider was let go: the arrangement is shown and sent once, the newest replacing one still waiting. Not on the undo stack. */
    resize: (id: string, layout: Layout): Promise<void> => putLayout(id, layout),

    /** Panes changed places. Cmd+Z puts the arrangement back. */
    arrange: async (composed: NasWebTab, layout: Layout): Promise<void> => {
      const was = composed.layout;
      if (was === undefined || sameLayout(was, layout, 0)) {
        return;
      }
      await putLayout(composed.id, layout);
      recordUndo({ label: "move the pane", undo: () => putLayout(composed.id, was) });
    },

    renameComposed: async (composed: NasWebTab, name: string): Promise<void> => {
      const was = tabName(composed);
      const next = name.trim().slice(0, 80);
      if (next === "" || next === was) {
        return;
      }
      await queued("rename the tab", { kind: "patch", id: composed.id, body: { name: next } });
      recordUndo({ label: "rename the tab", undo: () => queued("rename the tab", { kind: "patch", id: composed.id, body: { name: was } }) });
    },

    /** Double-clicking a pinned composed tab: every pane goes back to its own pin and the arrangement to the pinned one. */
    returnComposedHome: async (composed: NasWebTab): Promise<void> => {
      const tree = held();
      if (tree === undefined || !composed.pinned) {
        return;
      }
      const was = composed.layout;
      if (composed.pinned_layout !== undefined && was !== undefined && !sameLayout(was, composed.pinned_layout)) {
        await putLayout(composed.id, composed.pinned_layout);
        recordUndo({ label: "return to the pinned layout", undo: () => putLayout(composed.id, was) });
      }
      await Promise.all(panesOf(tree, composed).map((pane) => goHome(pane)));
    },

    /** Update pinned layout: the arrangement on screen becomes the one a double-click returns to. */
    updatePinnedLayout: async (composed: NasWebTab): Promise<void> => {
      const was = composed.pinned_layout;
      if (!composed.pinned || composed.layout === undefined || (was !== undefined && sameLayout(was, composed.layout, 0))) {
        return;
      }
      await queued("update the pinned layout", { kind: "patch", id: composed.id, body: { pinned_layout: composed.layout } });
      if (was !== undefined) {
        recordUndo({ label: "update the pinned layout", undo: () => queued("update the pinned layout", { kind: "patch", id: composed.id, body: { pinned_layout: was } }) });
      }
    },

    /** Update pinned addresses: every pane that is away from its pin takes where it is now as its pin. `here` is where each file pane is. */
    updatePinnedAddresses: async (composed: NasWebTab, here: (id: string) => string | undefined): Promise<void> => {
      const tree = held();
      if (tree !== undefined) {
        await Promise.all(panesAway(tree, composed, here).map((pane) => updatePinned(pane)));
      }
    },

    /** Unloads a composed tab: every pane as its kind, at once; its row, arrangement and pins stay. A page of this device is unloaded here and the rest by the box. */
    unloadComposed: async (composed: NasWebTab): Promise<void> => {
      const tree = held();
      if (tree === undefined) {
        return;
      }
      const panes = panesOf(tree, composed);
      await Promise.all(panes.filter((pane) => pane.kind === "web" && pane.where === "local").map((pane) => closeLocal(pane.id)));
      if (panes.some((pane) => pane.kind === "terminal" || (pane.kind === "web" && pane.where !== "local"))) {
        await queued("unload the tab", { kind: "unloadComposed", id: composed.id });
      }
    },

    /** Deletes a composed tab and its panes for good. Cmd+Z makes it again: the same arrangement and name, each pane where it was (a terminal as a new shell in its directory). */
    deleteComposed: async (composed: NasWebTab): Promise<void> => {
      const tree = held();
      if (tree === undefined || composed.layout === undefined) {
        return;
      }
      const panes = panesOf(tree, composed);
      const section = sectionOf(tree, composed.workspace_id, folderIdOf(composed), tierOf(composed));
      const before = section[section.indexOf(composed.id) - 1] ?? "";
      forget(panes);
      await queued("delete the tab", { kind: "delete", id: composed.id });
      recordUndo({
        label: `delete ${tabName(composed)}`,
        undo: async () => {
          const again = panes.map((pane) => ({ was: pane, id: mintTabId() }));
          const renamed = (layout: Layout) => again.reduce((held, one) => replaceLeaf(held, one.was.id, one.id), layout);
          const id = mintTabId();
          const host = again[0]!;
          const made = again.map((one) => becomeTab(seatOf(one.id, composed.workspace_id), described(one.was)));
          await queued("restore the tab", {
            kind: "compose",
            id,
            body: { id, workspace_id: composed.workspace_id, host: host.id, tabs: again.map((one) => entryOf(one.id, described(one.was))), layout: renamed(composed.layout!), ...(composed.name === undefined ? {} : { name: composed.name }) },
            made,
          });
          if (composed.pinned || before !== "") {
            await queued("restore the tab", { kind: "patch", id, body: { pinned: composed.pinned, after: before, ...(folderIdOf(composed) === null ? {} : { folder_id: folderIdOf(composed)! }) } });
          }
          if (composed.pinned && composed.pinned_layout !== undefined) {
            await queued("restore the tab", { kind: "patch", id, body: { pinned_layout: renamed(composed.pinned_layout) } });
          }
        },
      });
    },
  };
}

/** What {@link composedActions} returns. */
export type ComposedActions = ReturnType<typeof composedActions>;
