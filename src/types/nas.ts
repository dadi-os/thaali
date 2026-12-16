import type { NasTask } from "../shared/api/nas";

/** What an entry of the box's file tree is. */
export type NasFileKind = "file" | "folder" | "symlink";

/** One entry of Nas GET /fs/list and GET /fs/stat; `path` is absolute inside the dadi home. */
export type NasFileEntry = {
  name: string;
  path: string;
  kind: NasFileKind;
  /** Bytes; a folder's is not meaningful. */
  size: number;
  /** RFC 3339. */
  modified: string;
  /** Empty for a folder. */
  media_type: string;
};

/** Nas GET /fs/list: a folder's entries, folders first and then by name. */
export type NasFileList = {
  path: string;
  entries: NasFileEntry[];
};

/** Nas POST /fs/upload: where the file landed, which differs from the name sent when that name was taken. */
export type NasUploaded = {
  path: string;
  name: string;
  size: number;
};

/** Nas POST /fs/mkdir, /fs/move and /fs/trash: where the entry now is. */
export type NasFilePath = {
  path: string;
};

/** A Nas workspace group (`/web/groups`): a flat, user-made folder of workspaces. Any group, including the one agents' workspaces are filed in, can be renamed, moved and deleted. */
export type NasWebGroup = {
  id: string;
  name: string;
  /** Position among the groups, ascending. */
  order: number;
};

/** A Nas workspace (`/web/workspaces`): one browser profile with its own cookies, sign-ins and tabs. */
export type NasWebWorkspace = {
  id: string;
  /** The group it is filed in; null for a workspace at the top level, outside every group. */
  group_id: string | null;
  name: string;
  /** Position inside its group (or among the top-level workspaces), ascending. */
  order: number;
  created_at: string;
};

/** Whether a tab holds a live page, is frozen to a snapshot, is being woken (set by Nas) or lost its page involuntarily. */
export type NasWebTabState = "live" | "frozen" | "waking" | "crashed";

/** A helper task working in a tab, with the task's own status. */
export type NasWebAttachment = {
  /** The task's address, such as `task/browser/3`. */
  task: string;
  status: NasTask["status"];
};

/** A Nas tab (`/web/tabs`). Pinned tabs never expire; the others do at `expires_at`. */
export type NasWebTab = {
  id: string;
  workspace_id: string;
  pinned: boolean;
  /** Position among the tabs of its workspace with the same `pinned`, ascending. */
  order: number;
  url: string;
  title: string;
  /** Absent until the page has one. */
  favicon_url?: string;
  state: NasWebTabState;
  /** A navigation is in flight; it lies over any state. */
  loading: boolean;
  /** Changes when the tab's snapshot image does; the snapshot is cached under it. */
  snapshot_version: number;
  can_back: boolean;
  can_forward: boolean;
  /** Why a crashed tab lost its page. */
  crash_reason?: string;
  /** `user` or `agent:<id>`. */
  created_by: string;
  /** The tab that opened this one as a popup. */
  opened_by?: string;
  /** RFC 3339 when an unpinned tab will be closed; absent for a pinned tab. */
  expires_at?: string;
  created_at: string;
  last_active_at: string;
  attached: NasWebAttachment[];
};

/** Nas GET /web/tree: everything the sidebar draws, at one `rev`. */
export type NasWebTree = {
  rev: number;
  groups: NasWebGroup[];
  workspaces: NasWebWorkspace[];
  tabs: NasWebTab[];
};

/** Nas event `web_changed`: the tree changed in structure; read it again when `rev` is ahead of the one held. */
export type NasWebChanged = {
  type: "web_changed";
  rev: number;
  at?: string;
};

/** Nas event `tab_state`: the fields of one tab that changed, applied in place. */
export type NasWebTabPatch = {
  type: "tab_state";
  tab: string;
  rev: number;
  state?: NasWebTabState;
  url?: string;
  title?: string;
  loading?: boolean;
  can_back?: boolean;
  can_forward?: boolean;
  crash_reason?: string;
  favicon_url?: string;
  snapshot_version?: number;
  expires_at?: string;
};

/** Nas PATCH /web/tabs/:id: the tab after the change. With a `workspace_id` it was closed in its profile and reopened in the destination's under a new id (`reopened`, with the old id as `previous_id`). */
export type NasWebTabPatched = {
  tab: NasWebTab;
  reopened: boolean;
  previous_id?: string;
};

/** Nas POST /web/workspaces: the workspace, and its first tab when a URL was given. */
export type NasWebWorkspaceCreated = {
  workspace: NasWebWorkspace;
  tab?: NasWebTab;
};
