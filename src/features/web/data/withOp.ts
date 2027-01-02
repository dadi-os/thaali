import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { folderIdOf, sectionOf, tierOf, withFolderIn, withTabIn, withWorkspaceAt, workspacesOf, type Tier } from "../tree";
import { withComposed, withoutComposed, withPaneAdded, withPaneRemoved, withPanesFollowing } from "../composed/model";
import { sameLayout } from "../composed/layout";
import { withMadeTab } from "./newTab";
import type { OutboxOp } from "./outbox";

/** Where Nas puts a row told to sit after `after` among `ids`, itself left out: `""` is first, and a missing or unknown one is last. */
function indexAfter(ids: readonly string[], after: string | undefined): number {
  return after === "" ? 0 : after === undefined || !ids.includes(after) ? ids.length : ids.indexOf(after) + 1;
}

/** The tree with `tab` in `tier` of `folder`, after `after`; the same tree when it is there already. */
function withTabAfter(tree: NasWebTree, tab: NasWebTab, tier: Tier, folder: string | null, after: string | undefined): NasWebTree {
  const ids = sectionOf(tree, tab.workspace_id, folder, tier);
  const index = indexAfter(ids.filter((other) => other !== tab.id), after);
  return tierOf(tab) === tier && folderIdOf(tab) === folder && ids.indexOf(tab.id) === index ? tree : withTabIn(tree, tab.id, tier, index, folder);
}

/**
 * What one queued change does to the tree, as Nas will do it: the one rule behind a change showing the moment it is made and staying shown over whatever is read from the box while it is on its way
 * (see `withQueued`). It can be applied again to a tree that already shows it and changes nothing then, giving back the same object. A change whose tab, folder or workspace is
 * not in the tree is skipped. A file tab's view state and current path, and a page lit here, are not shown from the tree and are left alone.
 */
export function withOp(tree: NasWebTree, op: OutboxOp): NasWebTree {
  switch (op.kind) {
    case "delete":
    case "close":
      // A composed tab goes with its panes.
      return tree.tabs.some((tab) => tab.id === op.id) ? withoutComposed(tree, op.id) : tree;
    case "compose":
      return withComposed(tree, op.body, op.made);
    case "addPane":
      return withPaneAdded(tree, op.id, op.body.tab, op.body.layout, op.body.pinned_layout, op.made);
    case "removePane":
      return withPaneRemoved(tree, op.id, op.tab, op.body);
    case "unloadComposed":
      return tree;
    case "create":
      return tree.tabs.some((tab) => tab.id === op.id) ? tree : withMadeTab(tree, op.tab, typeof op.body.after === "string" ? op.body.after : undefined, typeof op.body.folder_id === "string" ? op.body.folder_id : null).tree;
    case "become":
      return tree.tabs.some((tab) => tab.id === op.id && tab.kind !== op.tab.kind) ? { ...tree, tabs: tree.tabs.map((tab) => (tab.id === op.id ? { ...op.tab, order: tab.order } : tab)) } : tree;
    case "newFolder":
      return tree.folders.some((folder) => folder.id === op.id) ? tree : { ...tree, folders: [...tree.folders, op.folder] };
    case "deleteFolder":
      return tree.folders.some((folder) => folder.id === op.id) ? { ...tree, folders: tree.folders.filter((folder) => folder.id !== op.id) } : tree;
    case "newWorkspace":
      return tree.workspaces.some((workspace) => workspace.id === op.id) ? tree : { ...tree, workspaces: [...tree.workspaces, { ...op.workspace, order: workspacesOf(tree).length }] };
    case "workspace": {
      const held = tree.workspaces.find((workspace) => workspace.id === op.id);
      if (held === undefined) {
        return tree;
      }
      const { name, order } = op.body;
      const named = typeof name === "string" && name !== held.name ? { ...tree, workspaces: tree.workspaces.map((workspace) => (workspace.id === op.id ? { ...workspace, name } : workspace)) } : tree;
      return typeof order !== "number" || workspacesOf(named).findIndex((workspace) => workspace.id === op.id) === order ? named : withWorkspaceAt(named, op.id, order);
    }
    case "folder": {
      const held = tree.folders.find((folder) => folder.id === op.id);
      if (held === undefined) {
        return tree;
      }
      const { name, order, after } = op.body;
      const named = typeof name === "string" && name !== held.name ? { ...tree, folders: tree.folders.map((folder) => (folder.id === op.id ? { ...folder, name } : folder)) } : tree;
      const ids = sectionOf(named, held.workspace_id, null, "pinned");
      const index = typeof after === "string" ? indexAfter(ids.filter((other) => other !== op.id), after) : typeof order === "number" ? order : ids.indexOf(op.id);
      return ids.indexOf(op.id) === index ? named : withFolderIn(named, op.id, index);
    }
    case "local": {
      const { url, title } = op.body;
      const scroll = op.body.scroll as NasWebTab["scroll"];
      const shows = (tab: NasWebTab) => (typeof url !== "string" || tab.url === url) && (typeof title !== "string" || tab.title === title) && (scroll === undefined || (tab.scroll?.x === scroll.x && tab.scroll?.y === scroll.y));
      return tree.tabs.some((tab) => tab.id === op.id && !shows(tab)) ? { ...tree, tabs: tree.tabs.map((tab) => (tab.id === op.id ? { ...tab, ...(typeof url === "string" ? { url } : {}), ...(typeof title === "string" ? { title } : {}), ...(scroll === undefined ? {} : { scroll }) } : tab)) } : tree;
    }
    case "patch": {
      const held = tree.tabs.find((tab) => tab.id === op.id);
      if (held === undefined) {
        return tree;
      }
      const { body } = op;
      const folder = typeof body.folder_id === "string" ? (body.folder_id === "" ? null : body.folder_id) : folderIdOf(held);
      // A tab in a folder stays pinned, and one that is unpinned with no place named goes first among the temporary tabs.
      const pinned = folder !== null || (typeof body.pinned === "boolean" ? body.pinned : held.pinned);
      const after = typeof body.after === "string" ? body.after : held.pinned && !pinned ? "" : undefined;
      const stays = after === undefined && pinned === held.pinned && folder === folderIdOf(held);
      const known = folder === null || tree.folders.some((other) => other.id === folder && other.workspace_id === held.workspace_id);
      const placed = stays || !known ? tree : withTabAfter(tree, held, pinned ? "pinned" : "temporary", folder, after);
      const marks: Record<string, unknown> = Object.fromEntries((["pinned_url", "pinned_path", "pinned_cwd", "pinned_view", "name"] as const).flatMap((field) => (typeof body[field] === "string" && held[field] !== body[field] ? [[field, body[field]]] : [])));
      // A composed tab's arrangement and its pinned one are shown as asked, whole.
      for (const field of ["layout", "pinned_layout"] as const) {
        const asked = body[field] as NasWebTab["layout"];
        if (held.kind === "composed" && asked !== undefined && (held[field] === undefined || !sameLayout(held[field], asked, 0))) {
          marks[field] = asked;
        }
      }
      const marked = Object.keys(marks).length === 0 ? placed : { ...placed, tabs: placed.tabs.map((tab) => (tab.id === op.id ? { ...tab, ...marks } : tab)) };
      return held.kind === "composed" ? withPanesFollowing(marked, op.id) : marked;
    }
    case "move": {
      const held = tree.tabs.find((tab) => tab.id === op.id);
      const { workspace_id: workspace, pinned_url: bookmark } = op.body;
      if (held === undefined || held.workspace_id === workspace || !tree.workspaces.some((other) => other.id === workspace)) {
        return tree;
      }
      const folder = op.body.folder_id !== undefined && tree.folders.some((other) => other.id === op.body.folder_id && other.workspace_id === workspace) ? op.body.folder_id : null;
      const pinned = folder !== null || op.body.pinned;
      const { folder_id: _folder, pinned_url: _bookmark, ...rest } = held;
      // A tab that stays pinned keeps its bookmark, and one pinned by the move takes the address it is on, unless the move names one.
      const kept = bookmark ?? (held.pinned ? held.pinned_url : held.url);
      const arrived: NasWebTab = { ...rest, workspace_id: workspace, pinned: false, ...(pinned && kept !== undefined ? { pinned_url: kept } : {}) };
      const there = { ...tree, tabs: tree.tabs.map((tab) => (tab.id === op.id ? arrived : tab)) };
      const tier = pinned ? "pinned" : "temporary";
      return withTabIn(there, op.id, tier, indexAfter(sectionOf(there, workspace, folder, tier).filter((other) => other !== op.id), op.body.after ?? (held.pinned && !pinned ? "" : undefined)), folder);
    }
    case "opened":
      return tree;
  }
}
