import type { NasWebTabTarget } from "../../../shared/api/nas/web";
import { baseName } from "../../../shared/lib/content/fileLink";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { targetOf } from "../file/target";
import { folderTabs, tabsOf, withTabIn } from "../tree";

/** A folder id of the shape the box accepts from a device: `f-` and 8 lowercase hex digits. */
export function mintFolderId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return `f-${[...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

/** A tab id of the shape the box accepts from a device: `t-` and 8 lowercase hex digits. */
export function mintTabId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return `t-${[...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

/** Where a tab sits and whose it is: what stays when it is turned into another kind. */
type Seat = Pick<NasWebTab, "id" | "workspace_id" | "pinned" | "order" | "created_by" | "created_at" | "last_used_at"> & Pick<Partial<NasWebTab>, "folder_id">;

/** The seat of a tab the device is making under `id`: unpinned, at the root, placed by {@link withMadeTab}. */
export function seatOf(id: string, workspace: string): Seat {
  const now = new Date().toISOString();
  return { id, workspace_id: workspace, pinned: false, order: 0, created_by: "user", created_at: now, last_used_at: now };
}

/**
 * The tab in `seat` as it shows once it is `target`, as the box will answer it: the same id, place, pin and folder, and nothing left of what it was before. A page on this device waits to be
 * opened, a shell is live at a prompt, and a pinned tab's home is what it has just become.
 */
export function becomeTab(seat: Seat, target: NasWebTabTarget): NasWebTab {
  const { id, workspace_id, pinned, order, created_by, created_at, last_used_at, folder_id } = seat;
  const bare = { id, workspace_id, pinned, order, created_by, created_at, last_used_at, ...(folder_id === undefined ? {} : { folder_id }), where: "box" as const, url: "", title: "", loading: false, snapshot_version: 0, can_back: false, can_forward: false };
  switch (target.kind) {
    case "web":
      return { ...bare, kind: "web", url: target.url, where: target.where ?? "box", state: target.where === "local" ? "frozen" : "waking", ...(pinned ? { pinned_url: target.url } : {}) };
    case "file":
      return { ...bare, kind: "file", path: target.path, title: target.title ?? baseName(targetOf({ path: target.path }).path), state: "live", ...(pinned ? { pinned_path: target.path } : {}) };
    case "terminal":
      return { ...bare, kind: "terminal", title: target.title ?? "Terminal", state: "live", ...(target.cwd === undefined ? {} : { terminal: { alive: true, busy: false, cwd: target.cwd } }), ...(pinned && target.cwd !== undefined ? { pinned_cwd: target.cwd } : {}) };
  }
}

/**
 * The tree with a tab the device has just made, last among its workspace's temporary tabs or right after `after` (`""` is the first of them), or last in `folder`.
 * The tree numbers the tabs again, so its place is the one the box will give it.
 */
export function withMadeTab(tree: NasWebTree, tab: NasWebTab, after?: string, folder: string | null = null): { tree: NasWebTree; tab: NasWebTab } {
  const among = folder === null ? tabsOf(tree, tab.workspace_id, null).temporary : folderTabs(tree, tab.workspace_id, folder);
  const index = after === undefined ? among.length : after === "" ? 0 : Math.min(among.length, among.findIndex((other) => other.id === after) + 1);
  const placed = withTabIn({ ...tree, tabs: [...tree.tabs, { ...tab, order: among.length }] }, tab.id, "temporary", index, folder);
  return { tree: placed, tab: placed.tabs.find((other) => other.id === tab.id) ?? tab };
}
