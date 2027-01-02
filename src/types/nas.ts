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
  /** A file's validator (`/fs/stat`, `/fs/list`): sent back as `if_match` on a write. Absent on a folder. */
  etag?: string;
};

/** Nas event `fs_changed`: a path in the home was written, moved or trashed. `mtime` is 0 when the path is gone; `by` is `user`, `helper:<task id>` or `unknown`. Not replayed. */
export type NasFsChanged = { type: "fs_changed"; path: string; mtime: number; by: string; at: string };

/** Nas POST /fs/write: what was written and the file's new etag. */
export type NasFileWritten = { bytes: number; etag: string };

/** One file or folder a search found, by its absolute path. */
export type NasFindEntry = { path: string; is_dir: boolean };

/** What Nas POST /fs/find is asked: words or a path (empty lists the newest first), under `cwd` (the home when left out), with what lies in `near` ahead of the rest and only one `kind` when given. */
export type NasFindRequest = { query: string; cwd?: string; near?: string; kind?: "file" | "folder" };

/** One page of Nas POST /fs/find, best first. `next` is the offset of the following page, absent on the last; `indexing` says the box is still reading its folders, so more may match in a moment. */
export type NasFound = {
  entries: NasFindEntry[];
  next?: number;
  indexing: boolean;
  /** While `indexing`: the folders that first read has read, of those it has found so far (more are found as it reads). Each is absent while it is zero: Nas omits zero values. */
  indexing_read?: number;
  indexing_found?: number;
};

/**
 * Nas GET /fs/folders: every folder of the home, as paths under it. With no `since` (or one the box can no longer answer from) it is the whole list in `folders`, newest first;
 * with one it is what was `added` and `removed` since. `epoch` names the box's index as it runs now and `rev` counts its changes; `indexing` says the home is still being read.
 */
export type NasFolders = { epoch: string; rev: number; indexing: boolean; folders?: string[]; added?: string[]; removed?: string[] };

/** Nas event `fs_folders`: the folders of the home went from `from` to `rev`. A batch too large to carry leaves the lists out, and the list is asked for again. */
export type NasFoldersChanged = { type: "fs_folders"; epoch: string; from: number; rev: number; added?: string[]; removed?: string[] };

/** A file's git status letter: modified, added, deleted, renamed, copied, type changed, conflicted, untracked, or `.` for unchanged on that side. */
export type NasGitCode = "M" | "A" | "D" | "R" | "C" | "T" | "U" | "?" | ".";

/** One changed file of Nas GET /git/status; `path` is relative to the repository's `root`. */
export type NasGitFile = { path: string; index: NasGitCode; worktree: NasGitCode; renamed_from?: string };

/** Nas GET /git/status inside a repository. `truncated` says the file list was cut; `watch_partial` that some folders are not watched live. */
export type NasGitStatus = {
  root: string;
  branch: string;
  /** Left out before the first commit. */
  head?: string;
  upstream?: string;
  ahead: number;
  behind: number;
  detached: boolean;
  state: string;
  files: NasGitFile[];
  truncated: boolean;
  watch_partial?: boolean;
};

/** One changed stretch of a file against HEAD (Nas GET /git/hunks): lines `start` for `count` now, replacing the `removed` lines that were `old_count` long. */
export type NasGitHunk = { kind: "added" | "deleted" | "modified"; start: number; count: number; old_start: number; old_count?: number; removed?: string[] };

/** One branch of Nas GET /git/branches; `upstream`, `ahead` and `behind` are a local branch's, `at` the time of its last commit in Unix seconds. */
export type NasGitBranch = { name: string; head: string; upstream?: string; ahead?: number; behind?: number; at: number };

/** Nas GET /git/branches: the local and remote-tracking branches, newest commit first. `current` is empty while HEAD is detached. */
export type NasGitBranches = { root: string; current: string; local: NasGitBranch[]; remote: NasGitBranch[]; truncated: boolean };

/**
 * Nas GET /git/staging and the answer of POST /git/stage: a file's two unified diffs, each empty when there is nothing. `unstaged` is the index against the working file and `staged` is HEAD against
 * the index; `rev` names the pair and goes back with a patch made from them.
 */
export type NasGitStaging = { path: string; rev: string; unstaged: string; staged: string };

/** A place in a file as the Language Server Protocol counts it: line and character from 0, character in UTF-16 code units (an editor's own). */
export type NasCodePosition = { line: number; character: number };

/** A stretch of a file, as the Language Server Protocol counts it. */
export type NasCodeRange = { start: NasCodePosition; end: NasCodePosition };

/** A place a symbol is defined: a file of the owner's home and the name there. */
export type NasCodeTarget = { path: string; range: NasCodeRange };

/** Nas POST /code/hover: what the box's language server says of the symbol at a place. `contents` is Markdown (a signature, then its documentation), empty when there is nothing there. */
export type NasCodeHover = {
  /** The id of the language whose server answered, as GET /code/languages lists it. */
  language: string;
  contents: string;
  /** The stretch of the file the answer is about, when the server named one. */
  range?: NasCodeRange;
  /** Where the symbol is defined, when that is a file of the owner's home other than the place asked about. */
  definition?: NasCodeTarget;
};

/** Nas POST /code/definition: where the symbol at a place is defined. `targets` are the places in the owner's home, those in the asked file first; `outside` counts the ones that are not and are never named. */
export type NasCodeDefinition = { language: string; targets: NasCodeTarget[]; outside: number };

/** A language the box has a server for: the files it is asked about, by extension (lower case, with the dot) or by whole name. */
export type NasCodeLanguage = { id: string; name: string; extensions: string[]; filenames: string[] };

/** One language server of a project on the box, as GET /code/languages lists it and the `code_language` event says it changed. `stopped` arrives only as an event: the server is no longer listed. */
export type NasCodeServer = { language: string; root: string; state: "starting" | "ready" | "failed" | "stopped"; reason?: string };

/** Nas GET /code/languages: what the box can be asked about, and the servers it runs now. */
export type NasCodeLanguages = { languages: NasCodeLanguage[]; servers: NasCodeServer[] };

/** Nas `code_language` event: a language server changed state. Not replayed; GET /code/languages is read again when the stream reopens. */
export type NasCodeLanguageEvent = NasCodeServer & { type: "code_language" };

/** One line of Nas POST /fs/grep that matched. */
export type NasGrepMatch = { path: string; line: number; text: string };

/** Nas POST /fs/grep: matches in the order ripgrep found them, cut at the limit. */
export type NasGrep = { matches: NasGrepMatch[]; truncated: boolean };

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

/** The agent a system-owned workspace belongs to. */
export type NasWebOwner = { kind: "agent"; agent_id: string };

/**
 * A Nas workspace (`/web/workspaces`): one browser profile with its own cookies, sign-ins and tabs. A user workspace is ordinary and flat; an agent's
 * workspace carries `owner`, is system-owned (Nas refuses every change to it with `workspace_system_owned`) and is shown only while `live`.
 */
export type NasWebWorkspace = {
  id: string;
  name: string;
  /** Position among the user workspaces, or among the agent workspaces when `owner` is present; ascending. */
  order: number;
  /** Present only on an agent's workspace. */
  owner?: NasWebOwner;
  /** Present only on an agent's workspace: it holds at least one tab. The rest stay in the tree, unshown. */
  live?: boolean;
  created_at: string;
  /** What pages in this workspace may use, by CDP permission name; names not listed are denied. Omitted when empty. */
  permissions?: Record<string, "granted" | "denied">;
};

/** Whether a tab holds a live page, is frozen to a snapshot, is being woken (set by Nas) or lost its page involuntarily. `unsupported` is set by this app, never by Nas, for a state it does not know (see `shared/api/decode.ts`). */
export type NasWebTabState = "live" | "frozen" | "waking" | "crashed" | "gone" | "unsupported";

/** The helper run working in an agent's tab; present only while it works, and never stored. */
export type NasWebDriving = {
  /** The run's address, `task/browser/<run id>`; the id is what the interrupt route takes. */
  task: string;
  /** RFC 3339: when the run started. */
  since: string;
  /** The steer, cut to 500 characters. */
  instruction: string;
};

/** What a tab is: a page (`web`), a pointer to a box file, a box terminal, a helper's session, or a composed tab, which shows two to four of the others at once. `unsupported` is set by this app, never by Nas, for a kind it does not know (see `shared/api/decode.ts`). */
export type NasWebTabKind = "web" | "file" | "terminal" | "session" | "composed" | "unsupported";

/** How a composed tab arranges its panes: a pane by its tab's id, or a split whose children share it by `sizes`, fractions that sum to 1. A row runs left to right and a column top to bottom. */
export type NasWebLayout = { pane: string } | { split: "row" | "column"; sizes: number[]; children: NasWebLayout[] };

/** A folder of a user workspace (`/web/folders`): a flat, ordered group of tabs. Folders never nest and agent workspaces have none. */
export type NasWebFolder = {
  id: string;
  workspace_id: string;
  name: string;
  /** Position among the pinned root tabs and the folders, ascending; unique across both kinds. A folder is always in the pinned tier. */
  order: number;
};

/** The two views of a file that has both: rendered (`view`) or its text (`edit`). */
export type NasFileView = "view" | "edit";

/** A file tab's view state, as the viewer last left it. */
export type NasWebViewState = {
  scroll?: { x: number; y: number };
  cursor?: { line: number; col: number };
  /** Which view the tab's file is in; absent reads as `edit`. `diff` is never written by this app. */
  mode?: NasFileView | "diff";
  /** The files open in the tab (absolute paths or `file://` links). */
  open_files?: string[];
  /** The file on show among them. */
  active?: string;
  /** The folders open in the tree. */
  expanded?: string[];
};

/** What a helper is doing in the shell it works in. */
export type NasHelperState = "working" | "idle" | "asking";

/** A terminal tab's live state: whether the shell is alive, whether a command occupies it, where it is, and for a helper's shell what the helper is doing. */
export type NasWebTerminalState = {
  alive: boolean;
  busy: boolean;
  /** The command that occupies it, as typed where the system still knows it (`npm run dev`); absent at a prompt. */
  command?: string;
  cwd?: string;
  helper?: NasHelperState;
};

/** A Nas tab (`/web/tabs`). Pinned tabs never expire; the others do at `expires_at`. */
export type NasWebTab = {
  id: string;
  workspace_id: string;
  /** The folder the tab sits in; absent at the workspace's root. A session tab always has one. */
  folder_id?: string;
  /** Absent only from a box that predates kinds, which reads as `web`; the decoder always sets it. */
  kind: NasWebTabKind;
  /** `file`: the box path the tab points at (`file://…` or absolute). */
  path?: string;
  /** `file`: where the viewer left off. */
  view_state?: NasWebViewState;
  /** `terminal`: the box terminal the tab shows. */
  terminal_id?: string;
  /** `terminal`: the shell's live state, present after the box's first reconcile. */
  terminal?: NasWebTerminalState;
  /** `session`: the helper task kind and id the tab follows. */
  task_kind?: string;
  task_id?: string;
  /** `composed`: what it is called, "Composed Tab" until renamed. */
  name?: string;
  /** `composed`: the arrangement on screen; its leaves are exactly the tabs whose `composed_in` is this tab. */
  layout?: NasWebLayout;
  /** `composed`: the arrangement a double-click returns to; present exactly while the tab is pinned. */
  pinned_layout?: NasWebLayout;
  /** The composed tab this tab is a pane of. A pane has no seat of its own: its workspace, folder and tier are the composed tab's, and `order` is its place in the layout's reading order. */
  composed_in?: string;
  /** Who wrote the live place last, a device id; set by a `tab_state` event, never by the tree. */
  by?: string;
  pinned: boolean;
  /** A pinned tab's bookmark: the address it goes back to, while `url` is the page it is on now. Absent on an unpinned tab (and, until the box that sets it is deployed, on a pinned one). */
  pinned_url?: string;
  /** A pinned file tab's home: the `file://` link it goes back to, while `path` stays where it was opened. Absent on an unpinned tab. */
  pinned_path?: string;
  /** The view a pinned file tab goes home to with `pinned_path`: the file rendered (`view`) or its text (`edit`). Every pinned file tab has one from a box that keeps it; absent from an older box, which is how the app knows not to send one. */
  pinned_view?: NasFileView;
  /** A pinned terminal tab's home: the directory its shell goes back to, while `terminal.cwd` is where it is now. Absent on an unpinned tab. */
  pinned_cwd?: string;
  /** Where the page runs: on the box, or in this device's own webview. */
  where: "box" | "local" | "unsupported";
  /** A local tab only, set on this device from its page, never by Nas: it is making sound, or has been muted here. */
  audio?: "playing" | "muted";
  /** A local tab only: when a device last lit the pointer; the 36 hours of an unpinned tab count from it. */
  last_opened_at?: string;
  /** A local tab only: where the page was scrolled. */
  scroll?: { x: number; y: number };
  /** A local tab only: the last pages visited, oldest first, at most 20. */
  history?: Array<{ url: string; title?: string }>;
  history_index?: number;
  /** How many pages `history` holds; the list itself arrives only from `GET /web/tabs/:id`. */
  history_len?: number;
  /** Position among the tabs of its workspace with the same `pinned`, ascending. */
  order: number;
  url: string;
  title: string;
  /** Where the page's icon is served from, relative to Nas (`/web/tabs/:id/favicon?v=`); absent until the page has one. Never an address on the page's own site. */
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
  /** The host name of `url`; absent for `about:blank`. */
  domain?: string;
  /** `user` or `agent:<id>`. */
  created_by: string;
  /** The tab that opened this one as a popup. */
  opened_by?: string;
  /** RFC 3339 when the tab will be closed: 36 h after last use for Ankur's unpinned tabs, one hour for an agent's; absent for a pinned tab. */
  expires_at?: string;
  created_at: string;
  /** RFC 3339 of the tab's last use: for an agent's tab the start or end of a steer or any input of Ankur's (a pointer move does not count). */
  last_used_at: string;
  /** The helper run working on the tab now; absent when none is. */
  driving?: NasWebDriving;
};

/** Nas GET /web/tree: everything the sidebar draws, at one `rev`. */
export type NasWebTree = {
  rev: number;
  workspaces: NasWebWorkspace[];
  folders: NasWebFolder[];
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
  domain?: string;
  last_used_at?: string;
  expires_at?: string;
  /** Absent (the key missing from the event) means no helper is working. */
  driving?: NasWebDriving;
  /** A local tab only. The history list is not in the event: read `GET /web/tabs/:id` when `history_len` or `history_index` differs from the copy held. */
  last_opened_at?: string;
  scroll?: { x: number; y: number };
  history_len?: number;
  history_index?: number;
  /** A file tab: where it is now, which another device may have changed. */
  path?: string;
  view_state?: NasWebViewState;
  pinned_view?: NasFileView;
  /** A composed tab: its arrangement, which every one of its events carries. */
  layout?: NasWebLayout;
  /** The device that wrote the place, view or arrangement this event carries, when one did. */
  by?: string;
};

/** Nas's answer to a compose, a pane joining and a pane leaving: the composed tab unless it ended, its panes in reading order, the tab taken out, and the one left when it ended. */
export type NasWebComposition = { composed?: NasWebTab; panes: NasWebTab[]; removed?: NasWebTab; survivor?: NasWebTab };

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

/** The questions a tab can be waiting on (`tab_prompt`), as Nas names them. */
export type NasWebPromptKind = "dialog" | "beforeunload" | "auth" | "file_chooser" | "passkey";

/** A JavaScript alert, confirm or prompt. Answered with `{accept, text?}`. */
export type NasWebDialogPayload = { type: "alert" | "confirm" | "prompt"; message: string; default?: string };

/** A page asking whether to leave. Answered with `{accept}`; accepting leaves. */
export type NasWebBeforeUnloadPayload = { message: string };

/** An HTTP authentication challenge. Answered with `{username, password}` or `{cancel: true}`. */
export type NasWebAuthPayload = { origin: string; scheme: string; realm: string; proxy: boolean };

/** A page asking for files. Answered with `{paths: [box paths]}` or `{cancel: true}`. */
export type NasWebFileChooserPayload = { multiple: boolean; accept: string[] };

/** A stored passkey that could answer a passkey request. */
export type NasWebPasskeyCandidate = { item: string; username: string; created: string };

/** A page asking for a passkey. Answered with `{action: "use" | "password" | "cancel", item?}`; creating one is answered `cancel` until Chaavi can store it. */
export type NasWebPasskeyPayload = { op: "get" | "create"; rp_id: string; origin: string; candidates: NasWebPasskeyCandidate[] };

/** One question a tab is waiting on, with its payload narrowed by `kind`. */
export type NasWebPrompt = { id: string; created_at: string } & (
  | { kind: "dialog"; payload: NasWebDialogPayload }
  | { kind: "beforeunload"; payload: NasWebBeforeUnloadPayload }
  | { kind: "auth"; payload: NasWebAuthPayload }
  | { kind: "file_chooser"; payload: NasWebFileChooserPayload }
  | { kind: "passkey"; payload: NasWebPasskeyPayload }
);

/** Nas GET /web/tabs/:id: the tab and the prompts it is waiting on, which a client reads to reconcile after a missed event. */
export type NasWebTabDetail = NasWebTab & { prompts: NasWebPrompt[] };

/** What answers a prompt (`POST /web/tabs/:id/prompts/:prompt`): the shape depends on the prompt's kind. */
export type NasWebPromptAnswer = { accept: boolean; text?: string } | { username: string; password: string } | { paths: string[] } | { action: "use" | "password" | "cancel"; item?: string } | { cancel: true };

/** Nas event `tab_prompt`: a tab raised a prompt. */
export type NasWebPromptEvent = { type: "tab_prompt"; tab: string; prompt: NasWebPrompt };

/** Why a prompt went away. */
export type NasWebPromptClosedBy = "user" | "task" | "page" | "frozen" | "navigation";

/** Nas event `tab_prompt_closed`: the prompt is gone. */
export type NasWebPromptClosed = { type: "tab_prompt_closed"; tab: string; id: string; by: NasWebPromptClosedBy };

/** Nas event `tab_download`: a download a tab started; `path` is the box path of the finished file. */
export type NasWebDownload = { type: "tab_download"; tab: string; id: string; name: string; state: "started" | "progress" | "done" | "failed"; progress?: number; path?: string };

/** Nas event `tab_meta`: what the RTC `meta` channel carries, sent over SSE while a stream viewer watches. A hint, not state: the picture is the truth, and nothing replays it. */
export type NasWebTabMeta = {
  type: "tab_meta";
  tab: string;
  /** The CSS cursor name under the pointer; a `url()` cursor arrives as its fallback keyword. */
  cursor: string;
  scroll_x: number;
  scroll_y: number;
  scale: number;
  viewport: { width: number; height: number; dpr: number };
  /** The highest input `seq` Chromium has applied. */
  ack_seq: number;
  frame_seq: number;
  server_ts: number;
};

/** How a WebRTC session carries the picture: an RTP H.264 track the webview plays, or length-prefixed access units on a data channel for WebCodecs. */
export type NasWebRtcPath = "video" | "datachannel";

/** Nas `POST /web/tabs/:id/rtc/offer` body: a complete offer with its candidates gathered, and the viewer's ceilings (absent: 2500 kbps, 30 fps, 1280 px). `codecs`, when given, must include `H264`. */
export type NasWebRtcOffer = { sdp: string; kbps_max?: number; fps_max?: number; width_max?: number; codecs?: string[]; path?: NasWebRtcPath };

/** A data channel the answer names; both sides create it negotiated at this id, so the offer carries the application section. */
export type NasWebRtcChannel = { label: "input" | "move" | "meta" | "video"; id: number; ordered: boolean; max_retransmits?: number };

/** Nas answer to the offer: the session, the SDP answer, the server's fixed host candidates (it is ICE-lite), the channels and the ceilings applied. */
export type NasWebRtcAnswer = {
  session: string;
  path: NasWebRtcPath;
  sdp: string;
  ice: { candidates: string[] };
  data_channels: NasWebRtcChannel[];
  limits: { kbps_max: number; fps_max: number; width_max: number };
};

/** Nas answer to `POST /web/tabs/:id/input`: the highest `seq` of the batch, once Chromium applied it. */
export type NasWebInputAck = { ack_seq: number };

/** A rectangle in the tab's viewport, in CSS px. */
export type NasWebRect = { x: number; y: number; width: number; height: number };

/** What a device reports about a local tab (`PATCH /web/tabs/:id/local`): any subset. */
export type NasWebLocalPatch = {
  url?: string;
  title?: string;
  can_back?: boolean;
  can_forward?: boolean;
  loading?: boolean;
  scroll?: { x: number; y: number };
  history?: Array<{ url: string; title?: string }>;
  history_index?: number;
};
