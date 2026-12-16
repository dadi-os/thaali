import type { NasFileEntry, NasFileList, NasFilePath, NasUploaded } from "../../../types/nas";
import type { Transport } from "../transport";
import { createWebClient } from "./web";

/** One pointer or key event for Nas POST /browsers/:id/input; `x`/`y` are fractions (0 to 1) of the display. */
export type NasBrowserInputEvent =
  | {
      type: "move" | "down" | "up";
      x: number;
      y: number;
      button: "none" | "left" | "middle" | "right";
      /** Held-button bitmask: left 1, right 2, middle 4. */
      buttons: number;
      click_count: number;
      modifiers: number;
    }
  | {
      type: "wheel";
      x: number;
      y: number;
      button: "none";
      buttons: number;
      delta_x: number;
      delta_y: number;
      modifiers: number;
    }
  | {
      type: "key_down" | "key_up";
      key: string;
      code: string;
      key_code: number;
      /** The character the key types, empty for keys that type none. */
      text: string;
      /** Held-modifier bitmask: alt 1, ctrl 2, meta 4, shift 8. */
      modifiers: number;
    };

/** One helper task as Nas GET /tasks lists it. */
export type NasTask = {
  /** The task's address, such as `task/browser/3`. */
  task: string;
  kind: "browser" | "terminal";
  id: string;
  /** The agent that started the task. */
  owner: string;
  /** The agent whose steer the task last answered. */
  steered_by: string;
  purpose: string;
  status: "working" | "paused" | "idle" | "asking" | "asleep" | "stopped";
  /** The live thing the task holds: a browser slot or a terminal id; absent while it sleeps. */
  resource?: string;
  /** The helper's state summary. */
  state: string;
  /** A browser task's page in front, the one its screen shows; absent for terminals and while no page is in front. */
  active_url?: string;
  created_at: string;
  last_activity: string;
};

/** Per-CPU sample from Nas GET /status. */
export type NasCpuStatus = {
  name: string;
  used_percent: number;
};

/** Memory sample from Nas GET /status. */
export type NasMemoryStatus = {
  name?: string;
  used_bytes: number;
  total_bytes: number;
  used_percent: number;
};

/** GPU sample from Nas GET /status. */
export type NasGpuStatus = {
  name: string;
  used_percent?: number;
};

/** One physical disk sample from Nas GET /status `disks`. */
export type NasDiskVolume = {
  name: string;
  model?: string;
  transport?: string;
  mount: string;
  free_bytes: number;
  total_bytes: number;
  used_percent: number;
};

/** Aggregate host + service health from Nas GET /status. */
export type NasStatus = {
  uptime_seconds: number;
  services: Array<{ name: string; healthy: boolean }>;
  /** Writable state volume (legacy single meter). */
  disk: { free_bytes: number; total_bytes: number; used_percent?: number };
  /** Per physical disk capacities when available. */
  disks?: NasDiskVolume[];
  cpu?: NasCpuStatus;
  memory?: NasMemoryStatus;
  gpu?: NasGpuStatus[];
  errors: string[];
};

/** Headscale publish snapshot from GET/POST /headscale/publish. */
export type HeadscalePublishStatus = {
  control_url: string;
  hostname?: string;
  lan_ip?: string;
  wan_ip?: string;
};

/** Log severity filter for Nas GET /logs. */
export type NasLogLevel = "debug" | "info" | "warn" | "error";

/** One Loki-backed log row from Nas GET /logs. */
export type NasLogEntry = {
  time: string;
  service: string;
  level: string;
  msg: string;
  raw?: string;
};

/** Query params for Nas GET /logs. */
export type NasLogsParams = {
  services?: string;
  level?: NasLogLevel;
  q?: string;
  from?: string;
  to?: string;
  limit?: number;
};

/**
 * Nas HTTP client — status, logs, stack, provision.
 * Paths live here; callers pass only domain args.
 */
export function createNasClient(transport: Transport, baseUrl: string) {
  return {
    /** The browsing domain: `/web/*`. */
    web: createWebClient(transport, baseUrl),

    /** GET /status — host + service health. */
    getStatus(): Promise<NasStatus> {
      return transport.request({
        baseUrl,
        path: "/status",
        method: "GET",
      });
    },

    /** GET /logs/services — Loki service labels unioned with health-checked modules. */
    listLogServices(): Promise<{ services: string[] }> {
      return transport.request({
        baseUrl,
        path: "/logs/services",
        method: "GET",
      });
    },

    /** GET /logs — Loki query via Nas. */
    getLogs(params?: NasLogsParams): Promise<{ entries: NasLogEntry[] }> {
      const qs = new URLSearchParams();
      if (params?.services) {
        qs.set("services", params.services);
      }
      if (params?.level) {
        qs.set("level", params.level);
      }
      if (params?.q) {
        qs.set("q", params.q);
      }
      if (params?.from) {
        qs.set("from", params.from);
      }
      if (params?.to) {
        qs.set("to", params.to);
      }
      if (params?.limit !== undefined) {
        qs.set("limit", String(params.limit));
      }
      const query = qs.toString();
      return transport.request({
        baseUrl,
        path: `/logs${query ? `?${query}` : ""}`,
        method: "GET",
      });
    },

    /** POST /modules/:name/restart. */
    restartModule(name: string): Promise<{ status: string }> {
      return transport.request({
        baseUrl,
        path: `/modules/${name}/restart`,
        method: "POST",
      });
    },

    /** POST /stack/up — bring compose stack up. */
    stackUp(): Promise<{ status: string }> {
      return transport.request({
        baseUrl,
        path: "/stack/up",
        method: "POST",
      });
    },

    /** POST /stack/down — take compose stack down. */
    stackDown(): Promise<{ status: string }> {
      return transport.request({
        baseUrl,
        path: "/stack/down",
        method: "POST",
      });
    },

    /** POST /pull_updates — start module and/or OS updates in the background (202 with the run). */
    pullUpdates(scope: "modules" | "os" | "all"): Promise<{
      state: "running";
      scope: "modules" | "os" | "all";
      started_at: string;
      reboot_required: boolean;
    }> {
      return transport.request({
        baseUrl,
        path: "/pull_updates",
        method: "POST",
        body: { scope },
      });
    },

    /** GET /headscale/publish — live LAN-minted control URL plus LAN IP. */
    getHeadscalePublish(): Promise<HeadscalePublishStatus> {
      return transport.request({
        baseUrl,
        path: "/headscale/publish",
        method: "GET",
      });
    },

    /** POST /provision — mint a device setup bundle. */
    provision(nodeName: string): Promise<{ bundle: string }> {
      return transport.request({
        baseUrl,
        path: "/provision",
        method: "POST",
        body: { node_name: nodeName },
      });
    },

    /** GET /clients — Headscale mesh nodes for this appliance user. */
    listClients(): Promise<{
      clients: Array<{
        node_name: string;
        online: boolean;
        pending: boolean;
        last_seen: string | null;
        ip_addresses: string[];
      }>;
    }> {
      return transport.request({
        baseUrl,
        path: "/clients",
        method: "GET",
      });
    },

    /** GET /tasks — every browser and terminal helper task, most recently active first. */
    listTasks(): Promise<NasTask[]> {
      return transport.request({
        baseUrl,
        path: "/tasks",
        method: "GET",
      });
    },

    /** GET /browsers/:id/stream — the virtual monitor as a raw H.264 (Annex B) body at the given frame rate, pixel width and bitrate. */
    browserStream(
      id: number,
      { fps, width, kbps }: { fps: number; width: number; kbps: number },
      signal: AbortSignal,
    ): Promise<ReadableStream<Uint8Array>> {
      return transport.openStream({
        baseUrl,
        path: `/browsers/${id}/stream?fps=${fps}&width=${width}&kbps=${kbps}`,
        signal,
      });
    },

    /** POST /browsers/:id/input — replay pointer and key events on the browser's page, in order. */
    browserInput(id: number, events: NasBrowserInputEvent[]): Promise<void> {
      return transport.request({
        baseUrl,
        path: `/browsers/${id}/input`,
        method: "POST",
        body: { events },
      });
    },

    /** POST /tasks/:kind/:id/pause — take an awake task over: its helper stops at the next step; pausing a paused task changes nothing. */
    pauseTask(task: Pick<NasTask, "kind" | "id">): Promise<NasTask> {
      return transport.request({
        baseUrl,
        path: `/tasks/${task.kind}/${task.id}/pause`,
        method: "POST",
      });
    },

    /** POST /tasks/:kind/:id/resume — hand a paused task back, with the summary of what Ankur did when there is one. */
    resumeTask(task: Pick<NasTask, "kind" | "id">, note?: string): Promise<NasTask> {
      return transport.request({
        baseUrl,
        path: `/tasks/${task.kind}/${task.id}/resume`,
        method: "POST",
        body: note === undefined ? {} : { note },
      });
    },

    /** POST /tasks/:kind/:id/stop — put a paused task to sleep; its agent is told. */
    stopTask(task: Pick<NasTask, "kind" | "id">): Promise<NasTask> {
      return transport.request({
        baseUrl,
        path: `/tasks/${task.kind}/${task.id}/stop`,
        method: "POST",
      });
    },

    /** POST /browsers/:id/navigate — go back one page in the browser's history, or reload the page. */
    navigateBrowser(id: number, action: "back" | "reload"): Promise<void> {
      return transport.request({
        baseUrl,
        path: `/browsers/${id}/navigate`,
        method: "POST",
        body: { action },
      });
    },

    /** POST /terminals/:id/keys — type into the pane: `keys` as text when `literal`, else as tmux key names such as `Enter`. */
    terminalKeys(id: string, keys: string[], literal: boolean): Promise<{ sent: boolean }> {
      return transport.request({
        baseUrl,
        path: `/terminals/${encodeURIComponent(id)}/keys`,
        method: "POST",
        body: { keys, literal },
      });
    },

    /** GET /terminals/:id/capture — the last `lines` lines of the pane as plain text. */
    captureTerminal(id: string, lines: number): Promise<{ output: string }> {
      return transport.request({
        baseUrl,
        path: `/terminals/${encodeURIComponent(id)}/capture?lines=${lines}`,
        method: "GET",
      });
    },

    /** GET /fs/list — a folder's entries (folders first, then by name); dotfiles only with `hidden`. */
    listFiles(path: string, hidden = false): Promise<NasFileList> {
      return transport.request({
        baseUrl,
        path: `/fs/list?path=${encodeURIComponent(path)}${hidden ? "&hidden=1" : ""}`,
        method: "GET",
      });
    },

    /** GET /fs/stat — one entry; rejects with a 404 ApiError when the path does not exist. */
    statFile(path: string): Promise<NasFileEntry> {
      return transport.request({
        baseUrl,
        path: `/fs/stat?path=${encodeURIComponent(path)}`,
        method: "GET",
      });
    },

    /** GET /fs/raw as a URL the webview loads directly, for `<img src>` and `<iframe src>`. */
    fileUrl(path: string): string {
      return transport.mediaUrl({ baseUrl, path: `/fs/raw?path=${encodeURIComponent(path)}` });
    },

    /** GET /fs/raw — a file's bytes, for saving it. */
    getFileBlob(path: string): Promise<Blob> {
      return transport.request({
        baseUrl,
        path: `/fs/raw?path=${encodeURIComponent(path)}`,
        method: "GET",
        responseType: "blob",
      });
    },

    /** GET /fs/raw — a text file's contents. */
    getFileText(path: string): Promise<string> {
      return transport.request({
        baseUrl,
        path: `/fs/raw?path=${encodeURIComponent(path)}`,
        method: "GET",
        responseType: "text",
      });
    },

    /** POST /fs/upload — put `file` in `folder`; a taken name gets " (2)", so the answer's path is where it landed. */
    uploadFile(folder: string, file: File): Promise<NasUploaded> {
      const form = new FormData();
      form.append("path", folder);
      form.append("file", file, file.name);
      return transport.request({ baseUrl, path: "/fs/upload", method: "POST", form });
    },

    /** POST /fs/mkdir — make a folder. */
    makeFolder(path: string): Promise<NasFilePath> {
      return transport.request({ baseUrl, path: "/fs/mkdir", method: "POST", body: { path } });
    },

    /** POST /fs/move — move or rename; a 409 conflict when `to` exists. */
    moveFile(from: string, to: string): Promise<NasFilePath> {
      return transport.request({ baseUrl, path: "/fs/move", method: "POST", body: { from, to } });
    },

    /** POST /fs/trash — move to ~/.trash/<date>/, swept after 14 days. */
    trashFile(path: string): Promise<NasFilePath> {
      return transport.request({ baseUrl, path: "/fs/trash", method: "POST", body: { path } });
    },
  };
}

/** Nas client shape returned by {@link createNasClient}. */
export type NasClient = ReturnType<typeof createNasClient>;
