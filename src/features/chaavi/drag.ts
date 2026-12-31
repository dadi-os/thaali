import type { ChaaviItem } from "../../types/chaavi";

/** The kind a vault item is carried as (see `shared/interaction/drag`). */
export const ITEM_DRAG = "vault-item";

/** Where an item can be dropped: the favorites, a folder by id, or no folder. */
export type DropTarget = { kind: "favorites" } | { kind: "folder"; id: string } | { kind: "none" };

/** Reads a `data-drop` key (`vault:favorites`, `vault:none` or `vault:folder:<id>`). */
export function parseDrop(key: string): DropTarget | null {
  if (key === "vault:favorites") {
    return { kind: "favorites" };
  }
  if (key === "vault:none") {
    return { kind: "none" };
  }
  return key.startsWith("vault:folder:") ? { kind: "folder", id: key.slice("vault:folder:".length) } : null;
}

/** What dropping `item` on `target` changes, or null when it is already there. */
export function dropChange(item: ChaaviItem, target: DropTarget): { favorite: true } | { folderId: string | null } | null {
  if (target.kind === "favorites") {
    return item.favorite ? null : { favorite: true };
  }
  const folderId = target.kind === "folder" ? target.id : null;
  return folderId === item.folderId ? null : { folderId };
}
