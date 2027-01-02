import type { NasFileView, NasWebFolder, NasWebInputAck, NasWebPromptAnswer, NasWebRtcAnswer, NasWebRtcOffer, NasWebLocalPatch, NasWebTab, NasWebTabDetail, NasWebTabPatched, NasWebViewState, NasWebTree, NasWebWorkspace, NasWebWorkspaceCreated } from "../../../types/nas";
import type { Transport } from "../transport";
import { decodeWebTree } from "../decode";

/** How long a tree call may take before it is reported as unanswered; creating a workspace starts a browser, so writes get longer. */
const READ_TIMEOUT_MS = 15_000;
const WRITE_TIMEOUT_MS = 45_000;

/** Every tab is rendered at the browser-wide 1920 by 1080; the stream is asked for at that width (Nas encodes at most this wide) so the client only ever scales. */
const STREAM_WIDTH = 1920;
/** A bitrate that keeps a full-width page readable; Nas's default (600) is for a 960 px picture. */
const STREAM_KBPS = 3000;

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

/** The `error.type` a Nas failure carried (`conflict`, `busy`, `not_found`, `invalid_request`, ...), or null for anything else. */
export function webErrorType(error: unknown): string | null {
  const match = error instanceof Error ? /"type"\s*:\s*"([a-z_]+)"/.exec(error.message) : null;
  return match === null ? null : match[1]!;
}

/** What a PATCH of a tab may carry: pinning and position in place, or `workspace_id` to move it to another profile. */
export type NasWebTabChange = {
  /** A new title; Nas takes it for file, terminal and session tabs of the user's. */
  title?: string;
  pinned?: boolean;
  /** Sets only the bookmark of a pinned tab: it loads nothing and opens nothing (409 `tab_not_pinned` on a tab that is not pinned, 400 `invalid_url` for a bad address). */
  pinned_url?: string;
  /** Sets only the home of a pinned file tab, a `file://` link. */
  pinned_path?: string;
  /** The view a pinned file tab's home keeps, alone or with `pinned_path` or `pinned: true`. Only a box that sends `pinned_view` takes it; an older one refuses the key. */
  pinned_view?: NasFileView;
  /** Sets only the home of a pinned terminal tab, a directory. */
  pinned_cwd?: string;
  /** The tab to sit after among the tabs with the same `pinned`; `""` puts it first. */
  after?: string;
  workspace_id?: string;
  /** The folder to move the tab into; `""` moves it to the workspace root. Applies with `pinned` and `after` to the partition it lands in. */
  folder_id?: string;
  /** A file tab's scroll, cursor and mode, replaced as a whole; it must be the only field. It changes no revision. */
  view_state?: NasWebViewState;
  /** A file tab's current place, a `file://` link; it must be the only field. The pinned path is untouched. */
  path?: string;
  /** The device making the change, echoed back as `by` so it can tell its own writes. */
  device?: string;
  /** A pinned file or terminal tab goes back to its bookmark; it must be the only field besides `device`. */
  home?: true;
  /** A terminal tab's shell is sent to this directory, only while it is idle at a prompt (409 `terminal_busy` otherwise, and nothing is typed); it must be the only field besides `device`. */
  cwd?: string;
};

/** What a tab is created with besides its page; the box-owned kinds (`file`, `terminal`, `session`) carry their own fields and no `url`. */
export type NasWebTabCreate = {
  /** Client-made `t-` and 8 hex digits, so a retried create makes one tab. */
  id?: string;
  url?: string;
  pinned?: boolean;
  after?: string;
  where?: "box" | "local";
  folder_id?: string;
  kind?: "file" | "terminal" | "session";
  path?: string;
  title?: string;
  /** `terminal`: where the shell starts; the box chooses the terminal's own id. */
  cwd?: string;
  task_kind?: string;
  task_id?: string;
};

/** What a tab is made as, or turned into in place: a page (`where` left out is a page on the box), a file or folder by its `file://` link (a folder's ends in a slash), or a shell in `cwd` (left out, the home). */
export type NasWebTabTarget = { kind: "web"; url: string; where?: "box" | "local" } | { kind: "file"; path: string; title?: string } | { kind: "terminal"; cwd?: string; title?: string };

/** What a folder is created with: a client-made `f-` and 8 hex digits id makes a retried create one folder. */
export type NasWebFolderCreate = { id: string; name: string; after?: string };

/** What a folder PATCH may carry: a name, or a position among the pinned root tabs and folders (`after` is a sibling's id, `""` first). */
export type NasWebFolderChange = { name?: string; order?: number; after?: string };

/** What a tab is told to do next: go to an address, or step through its history, reload or stop. */
export type NasWebNavigation = { url: string } | { action: "back" | "forward" | "reload" | "stop" };

/**
 * Nas browsing client (`/web/*`): the tree of workspaces and tabs and its mutations. Every call is bounded by a timeout. The viewer's calls (a tab's detail, navigation, waking, prompt answers, input, the stream and a helper run's interrupt) follow the tree's.
 */
export function createWebClient(transport: Transport, baseUrl: string) {
  const call = <T>(method: Method, path: string, body?: unknown): Promise<T> => {
    const limit = method === "GET" ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error(`Nas did not answer ${method} ${path} within ${limit / 1000}s`)), limit);
    });
    return Promise.race([transport.request<T>({ baseUrl, path, method, body }), timeout]).finally(() => clearTimeout(timer));
  };
  return {
    /** GET /web/tree — workspaces (the user's, then the agents') and tabs at one `rev`. A Nas without browsing answers 404. */
    tree(): Promise<NasWebTree> {
      return call<unknown>("GET", "/web/tree?v=4").then(decodeWebTree);
    },

    /** POST /web/workspaces — a new workspace with a fresh, signed-out profile and a first tab. */
    createWorkspace(body: { name: string; url?: string; where?: "box" | "local" }): Promise<NasWebWorkspaceCreated> {
      return call("POST", "/web/workspaces", body);
    },

    /** PATCH /web/workspaces/:id — rename, or move to position `order` among the user workspaces. An agent's workspace answers `workspace_system_owned`. */
    patchWorkspace(id: string, change: { name?: string; order?: number }): Promise<NasWebWorkspace> {
      return call("PATCH", `/web/workspaces/${encodeURIComponent(id)}`, change);
    },

    /** DELETE /web/workspaces/:id — deletes the workspace with its tabs, cookies, sign-ins and profile folder. */
    deleteWorkspace(id: string): Promise<unknown> {
      return call("DELETE", `/web/workspaces/${encodeURIComponent(id)}`);
    },

    /** POST /web/workspaces/:id/folders — a folder at the end of the workspace, or after `after`; answers 201, or 200 when `id` already exists. `folder_id_conflict` when `id` belongs to another workspace's folder. */
    createFolder(workspace: string, body: NasWebFolderCreate): Promise<NasWebFolder> {
      return call("POST", `/web/workspaces/${encodeURIComponent(workspace)}/folders`, body);
    },

    /** PATCH /web/folders/:id — rename, reposition or rebind a folder. */
    patchFolder(id: string, change: NasWebFolderChange): Promise<NasWebFolder> {
      return call("PATCH", `/web/folders/${encodeURIComponent(id)}`, change);
    },

    /** DELETE /web/folders/:id — removes an empty folder; `folder_not_empty` (409) while it holds tabs. */
    deleteFolder(id: string): Promise<void> {
      return call("DELETE", `/web/folders/${encodeURIComponent(id)}`);
    },

    /** POST /web/workspaces/:id/tabs — open a page in the workspace. */
    createTab(workspace: string, body: NasWebTabCreate): Promise<NasWebTab> {
      return call("POST", `/web/workspaces/${encodeURIComponent(workspace)}/tabs`, body);
    },

    /**
     * POST /web/tabs/:id/become — turns a tab of his into a page, file or terminal under the same id and in the same place, pin and folder. The box makes the new content first and ends the old
     * (a shell, a page it ran) only once that worked. Already that kind, it is returned as it is. A shell that is running something answers `terminal_busy` (409) unless `endRunning`, which ends it.
     */
    become(id: string, target: NasWebTabTarget, endRunning = false): Promise<NasWebTab> {
      return call("POST", `/web/tabs/${encodeURIComponent(id)}/become`, endRunning ? { ...target, end_running: true } : target);
    },

    /** PATCH /web/tabs/:id — pin, unpin or reposition a tab in its workspace. */
    patchTab(id: string, change: Omit<NasWebTabChange, "workspace_id">): Promise<NasWebTabPatched> {
      return call("PATCH", `/web/tabs/${encodeURIComponent(id)}`, change);
    },

    /**
     * PATCH /web/tabs/:id with `workspace_id` — moves a page tab to another workspace, out of its folder unless `folder_id` names one of the destination's. A tab on a device keeps its id (`reopened` false) and its page
     * is the device's to open in the destination profile; a box tab is reopened there under a new id, frozen and signed out (`reopened` true, `previous_id` the old id). The tab stays pinned or temporary as it was, a pinned one with
     * its bookmark, unless `pinned` says otherwise. Left without `after`, a tab that was pinned and is
     * not any more lands first among the temporary tabs, and any other last in its tier. `pinned_url` sets the bookmark of a tab that lands pinned.
     */
    moveTab(id: string, change: NasWebTabChange & { workspace_id: string }): Promise<NasWebTabPatched> {
      return call("PATCH", `/web/tabs/${encodeURIComponent(id)}`, change);
    },

    /** GET /web/tabs/:id — the tab and the prompts it is waiting on. */
    tab(id: string): Promise<NasWebTabDetail> {
      return call("GET", `/web/tabs/${encodeURIComponent(id)}`);
    },

    /** POST /web/tabs/:id/navigate — go to an address, or back, forward, reload or stop. */
    navigate(id: string, navigation: NasWebNavigation): Promise<void> {
      return call("POST", `/web/tabs/${encodeURIComponent(id)}/navigate`, navigation);
    },

    /** POST /web/tabs/:id/wake — bring a frozen or crashed tab back; `busy` when the box has no memory for it. */
    wake(id: string): Promise<void> {
      return call("POST", `/web/tabs/${encodeURIComponent(id)}/wake`);
    },

    /** POST /web/tabs/:id/prompts/:prompt — answer a prompt; `prompt_closed` when it was already answered. */
    answerPrompt(id: string, prompt: string, answer: NasWebPromptAnswer): Promise<void> {
      return call("POST", `/web/tabs/${encodeURIComponent(id)}/prompts/${encodeURIComponent(prompt)}`, answer);
    },

    /** The address a tab's page icon loads from, through the box: `favicon_url` as Nas gave it, made loadable. Pages' own sites are never asked. */
    faviconUrl(favicon: string): string {
      return transport.mediaUrl({ baseUrl, path: favicon });
    },

    /** The address a tab's snapshot image loads from; it changes with `version`, so a changed snapshot is never served from cache. */
    snapshotUrl(id: string, version: number): string {
      return `${transport.mediaUrl({ baseUrl, path: `/web/tabs/${encodeURIComponent(id)}/snapshot` })}?v=${version}`;
    },

    /** The address of a live tab's picture as it is now (`snapshot?live=1`, never cached, `frozen` when the tab is not live); `at` makes each request its own. */
    liveSnapshotUrl(id: string, at: number): string {
      return `${transport.mediaUrl({ baseUrl, path: `/web/tabs/${encodeURIComponent(id)}/snapshot` })}?live=1&at=${at}`;
    },

    /** POST /web/tabs/:id/input — 1 to 256 input messages, applied in order. The answer names the highest `seq` Chromium applied. */
    sendInput(id: string, messages: readonly unknown[]): Promise<NasWebInputAck> {
      return call("POST", `/web/tabs/${encodeURIComponent(id)}/input`, { events: messages });
    },

    /** GET /web/tabs/:id/stream — the tab's H.264 stream as a long-lived response, encoded at the browser-wide width the picture is then scaled from. */
    openStream(id: string, signal: AbortSignal): Promise<ReadableStream<Uint8Array>> {
      return transport.openStream({ baseUrl, path: `/web/tabs/${encodeURIComponent(id)}/stream?width=${STREAM_WIDTH}&kbps=${STREAM_KBPS}`, signal });
    },

    /** POST /web/tabs/:id/rtc/offer — one WebRTC session on the tab; `stream_limit`, `encoder_unavailable` and `rtc_failed` are refusals. */
    rtcOffer(id: string, offer: NasWebRtcOffer): Promise<NasWebRtcAnswer> {
      return call("POST", `/web/tabs/${encodeURIComponent(id)}/rtc/offer`, offer);
    },

    /** DELETE /web/tabs/:id/rtc/:session — ends a session; 204 once its goroutines are gone. */
    rtcRelease(id: string, session: string): Promise<void> {
      return call("DELETE", `/web/tabs/${encodeURIComponent(id)}/rtc/${encodeURIComponent(session)}`);
    },

    /** POST /tasks/:kind/:id/interrupt — stops the helper working in an agent's browser or terminal tab after the action it is in (a terminal's command and loop are cancelled, its shell stays); its agent hears `interrupted by Ankur`. `conflict` (409) when it is no longer working. `driving` is the tab's `driving.task` address, `task/<kind>/<id>`. */
    interrupt(driving: string): Promise<void> {
      const [, kind, id] = /^task\/([a-z]+)\/(.+)$/.exec(driving) ?? [];
      if (kind === undefined || id === undefined) {
        throw new Error(`interrupt: ${driving} is not a task address`);
      }
      return call("POST", `/tasks/${kind}/${encodeURIComponent(id)}/interrupt`);
    },

    /** PATCH /web/tabs/:id/local — a device reports what its page shows; does not restart the tab's expiry clock. */
    patchLocal(id: string, change: NasWebLocalPatch): Promise<NasWebTab> {
      return call("PATCH", `/web/tabs/${encodeURIComponent(id)}/local`, change);
    },

    /** POST /web/tabs/:id/opened — a device lit the pointer: restarts the 36 hours of an unpinned tab, and starts the shell of an unloaded terminal tab in the folder it was left in, with its history. */
    opened(id: string): Promise<NasWebTab> {
      return call("POST", `/web/tabs/${encodeURIComponent(id)}/opened`);
    },

    /** POST /web/tabs/:id/freeze on a terminal tab — unloads it: its shell ends with everything running in it and the tab stays, `gone`, where it was with its history; {@link opened} starts a shell there again. A box older than this answers `tab_not_web`. */
    unloadTerminal(id: string): Promise<NasWebTab> {
      return call("POST", `/web/tabs/${encodeURIComponent(id)}/freeze`);
    },

    /** DELETE /web/tabs/:id — removes a local tab's record. A box tab is closed with {@link closeTab}; a local one answers `tab_not_on_box` to that. */
    deleteTab(id: string): Promise<void> {
      return call("DELETE", `/web/tabs/${encodeURIComponent(id)}`);
    },

    /** POST /web/tabs/:id/close — closes the tab as the page allows: resolves with null once it is closed, or with the tab when a beforeunload prompt (or a page that does not answer within 2 s) keeps it open. */
    async closeTab(id: string): Promise<NasWebTabDetail | null> {
      const kept = await call<NasWebTabDetail | undefined>("POST", `/web/tabs/${encodeURIComponent(id)}/close`);
      return kept ?? null;
    },
  };
}

/** The web client shape returned by {@link createWebClient}. */
export type WebClient = ReturnType<typeof createWebClient>;
