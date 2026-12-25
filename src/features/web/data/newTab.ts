import { ApiError } from "../../../shared/api/errors";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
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

/**
 * The tab a device shows the moment it opens one: a local tab, nothing loaded, last among the workspace's temporary tabs or right after `after` (`""` is the first of them).
 * The tree it is put in numbers the tabs again, so its place is the one the box will give it.
 */
export function withNewTab(tree: NasWebTree, id: string, workspace: string, url: string, after: string | undefined, folder: string | null = null): { tree: NasWebTree; tab: NasWebTab } {
  const temporary = folder === null ? tabsOf(tree, workspace, null).temporary : folderTabs(tree, workspace, folder);
  const index = after === undefined ? temporary.length : after === "" ? 0 : Math.min(temporary.length, temporary.findIndex((tab) => tab.id === after) + 1);
  const now = new Date().toISOString();
  const tab: NasWebTab = { id, workspace_id: workspace, pinned: false, kind: "web", where: "local", order: temporary.length, url, title: "", state: "frozen", loading: false, snapshot_version: 0, can_back: false, can_forward: false, created_by: "user", created_at: now, last_used_at: now } as NasWebTab;
  const placed = withTabIn({ ...tree, tabs: [...tree.tabs, tab] }, id, "temporary", index, folder);
  return { tree: placed, tab: placed.tabs.find((other) => other.id === id) ?? tab };
}

/** The terminal tab a device shows the moment it makes one: a live shell of Ankur's, last in its folder or at the workspace root, whose shell the box will start under the same id. */
export function withNewTerminal(tree: NasWebTree, id: string, workspace: string, folder: string | null): { tree: NasWebTree; tab: NasWebTab } {
  const temporary = folder === null ? tabsOf(tree, workspace, null).temporary : folderTabs(tree, workspace, folder);
  const now = new Date().toISOString();
  const tab: NasWebTab = { id, workspace_id: workspace, pinned: false, kind: "terminal", where: "box", order: temporary.length, url: "", title: "Terminal", state: "live", loading: false, snapshot_version: 0, can_back: false, can_forward: false, created_by: "user", created_at: now, last_used_at: now } as NasWebTab;
  const placed = withTabIn({ ...tree, tabs: [...tree.tabs, tab] }, id, "temporary", temporary.length, folder);
  return { tree: placed, tab: placed.tabs.find((other) => other.id === id) ?? tab };
}

// BRIDGE: a box older than the client-made tab id refuses `id` as an unknown field (400 invalid_request), and this client then opens tabs the old way, waiting for the box to
// mint the id. Delete this, `refusedClientId` and the old path in `createTab` (useWebActions.ts) once every box accepts `id`.
let refused = false;

/** Whether the box turned a client-made id down: tabs are then made the old way. */
export function clientIdsRefused(): boolean {
  return refused;
}

/** Whether `error` is an old box refusing the client-made id; remembers it for the rest of the run. */
export function refusedClientId(error: unknown): boolean {
  const old = error instanceof ApiError && error.status === 400 && /unknown field "id"/.test(error.message);
  if (old) {
    refused = true;
  }
  return old;
}
