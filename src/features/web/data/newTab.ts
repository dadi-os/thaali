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

/** A new tab as the device shows it before the box has answered: no page, no place of its own yet. */
export function newTabOf(id: string, workspace: string): NasWebTab {
  const now = new Date().toISOString();
  return { id, workspace_id: workspace, kind: "new", pinned: false, where: "box", order: 0, url: "", title: "", state: "frozen", loading: false, snapshot_version: 0, can_back: false, can_forward: false, created_by: "user", created_at: now, last_used_at: now };
}

/** `tab` as it shows once it is `target`: the same tab in the same place, as the box will answer it. A page on this device waits to be opened, a shell is live. */
export function becomeTab(tab: NasWebTab, target: NasWebTabTarget): NasWebTab {
  switch (target.kind) {
    case "web":
      return { ...tab, kind: "web", url: target.url, title: "", where: target.where ?? "box", state: target.where === "local" ? "frozen" : "waking" };
    case "file":
      return { ...tab, kind: "file", path: target.path, title: target.title ?? baseName(targetOf({ path: target.path }).path), state: "live" };
    case "terminal":
      return { ...tab, kind: "terminal", title: target.title ?? "Terminal", state: "live" };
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
