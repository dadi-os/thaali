import { copyText } from "../../shared/desktop/clipboard";
import { note } from "../../contexts/note";
import type { ActionList } from "../../shared/interaction/actions";
import type { ChaaviItem } from "../../types/chaavi";
import { websiteUrl } from "./draft";

/** What the actions on a vault item need from the page that holds the item. */
export type ItemActionDeps = {
  /** Open the item's edit sheet. */
  edit: () => void;
  /** Take the item out of the favorites (starring is a drop on Favorites). */
  toggleFavorite: () => void;
  /** Ask whether to delete the item. */
  remove: () => void;
};

/** What the actions on a folder need from the pane that draws it. */
export type FolderActionDeps = {
  /** A folder change is in flight, so none can start. */
  busy: boolean;
  /** Ask for the name of a folder to add inside it. */
  add: () => void;
  /** Ask for a new name. */
  rename: () => void;
  /** Delete it (its row has asked once already). */
  remove: () => void;
  /** What deleting it does to what is inside, said under its armed row: "Its 2 items move to No folder". */
  removes: string;
};

/** What a person can do to a folder in the tree: add one inside it, rename it, delete it (a folder that exists only as another's path has no vault folder to delete). */
export function folderActions(name: string, exists: boolean, deps: FolderActionDeps): ActionList {
  const busy = deps.busy ? "A folder change is in progress" : undefined;
  return [
    { id: "add", label: `Add a folder inside ${name}`, icon: "plus", quick: true, disabledReason: busy, run: deps.add },
    { id: "rename", label: "Rename", icon: "pencil", quick: true, disabledReason: busy, run: deps.rename },
    ...(exists ? ["separator" as const, { id: "delete", label: "Delete folder", detail: deps.removes, icon: "trash" as const, destructive: true, confirm: "Press again to delete", disabledReason: busy, run: deps.remove }] : []),
  ];
}

/**
 * What a person can do to a vault item, shown on right click and usable from any menu: copy its public
 * name and username, edit, remove it from the favorites, delete. A stored secret is never offered here; it is revealed or copied from the
 * detail pane after the owner check.
 */
export function itemActions(item: ChaaviItem, deps: ItemActionDeps): ActionList {
  const username = item.type === "login" ? item.login.username : null;
  const first = item.type === "login" ? item.login.uris[0] : undefined;
  const website = first === undefined ? null : websiteUrl(first.uri);
  return [
    { id: "edit", label: "Edit", icon: "pencil", quick: true, run: deps.edit },
    ...(item.favorite ? [{ id: "favorite", label: "Remove from favorites", icon: "star" as const, run: deps.toggleFavorite }] : []),
    "separator",
    { id: "copy-name", label: "Copy name", icon: "copy", run: () => copyText(item.name).then(() => note("Name copied")) },
    ...(username === null || username === "" ? [] : [{ id: "copy-username", label: "Copy username", icon: "copy" as const, run: () => copyText(username).then(() => note("Username copied")) }]),
    ...(website === null ? [] : [{ id: "copy-website", label: "Copy website", icon: "link" as const, quick: true, run: () => copyText(website).then(() => note("Website copied")) }]),
    "separator",
    { id: "delete", label: "Delete", detail: "It moves to the vault’s trash on every device", icon: "trash", destructive: true, confirm: "Press again to delete", run: deps.remove },
  ];
}
