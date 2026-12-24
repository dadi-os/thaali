import type { NasFileEntry, NasFileList, NasFilePath, NasFileWritten, NasGlob, NasGrep, NasUploaded } from "../../../types/nas";
import type { Transport } from "../transport";
import { createWebClient } from "./web";

/**
 * One helper task as Nas GET /tasks lists it. A browser task is one atomic run on one agent tab: `working`, then `finished`. A terminal task keeps
 * its longer life (`working`, `paused`, `idle`, `asking`, `asleep`, `stopped`).
 */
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
  status: "working" | "finished" | "paused" | "idle" | "asking" | "asleep" | "stopped";
  /** What a terminal task holds: its terminal id; absent while it sleeps or is stopped, and for a browser task. */
  resource?: string;
  /** The helper's state summary. */
  state: string;
  /** The id of the agent tab a browser run works on (the tab's own id in the web tree); absent for a terminal. */
  tab?: string;
  /** A browser run's page while it works; absent for terminals and otherwise. */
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
    listClients(): Promise<{ clients: NasNode[] }> {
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

    /** POST /tasks/:kind/:id/pause — take an awake terminal task over: its helper stops at the next step; pausing a paused task changes nothing. */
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

    /** GET /fs/list — a folder's entries (folders first, then by name); dotfiles only with `hidden`. */
    listFiles(path: string, hidden = false, signal?: AbortSignal): Promise<NasFileList> {
      return transport.request({
        baseUrl,
        path: `/fs/list?path=${encodeURIComponent(path)}${hidden ? "&hidden=1" : ""}`,
        method: "GET",
        signal,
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
    getFileText(path: string, signal?: AbortSignal): Promise<string> {
      return transport.request({
        baseUrl,
        path: `/fs/raw?path=${encodeURIComponent(path)}`,
        method: "GET",
        responseType: "text",
        signal,
      });
    },

    /** POST /fs/write — replace a text file; with `ifMatch` the write is refused (409 `file_conflict`) when the file is no longer the one that etag names. Sent as the user. */
    writeFile(path: string, content: string, ifMatch?: string): Promise<NasFileWritten> {
      return transport.request({ baseUrl, path: "/fs/write", method: "POST", body: { path, content, ...(ifMatch === undefined ? {} : { if_match: ifMatch }) }, headers: { "X-Dadi-By": "user" } });
    },

    /** POST /fs/glob — paths under `cwd` matching `pattern`, newest first. */
    globFiles(pattern: string, cwd: string, limit: number, signal?: AbortSignal): Promise<NasGlob> {
      return transport.request({ baseUrl, path: "/fs/glob", method: "POST", body: { pattern, cwd, limit }, signal });
    },

    /** POST /fs/grep — lines under `cwd` that match the ripgrep `pattern`, at most `limit`; `glob` narrows the files searched. */
    grepFiles(pattern: string, cwd: string, limit: number, signal?: AbortSignal): Promise<NasGrep> {
      return transport.request({ baseUrl, path: "/fs/grep", method: "POST", body: { pattern, cwd, limit }, signal });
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

/**
 * A device on dadi as `GET /clients` lists it. `os`, `self`, `relay`, `tags` and `version` are optional: Nas sends each only
 * when the mesh reports it, and the Home tile shows what is present.
 */
export type NasNode = {
  node_name: string;
  online: boolean;
  pending: boolean;
  last_seen: string | null;
  ip_addresses: string[];
  /** The device's operating system as the mesh reports it: "macOS", "iOS", "windows", "linux", "android". */
  os?: string;
  /** True for the box itself. */
  self?: boolean;
  /** The relay carrying the node's traffic (a DERP region name), or null when it is reached directly. */
  relay?: string | null;
  /** The mesh's tags on the node, e.g. "tag:box". */
  tags?: string[];
  /** The Tailscale client version on the device. */
  version?: string;
};

/** Nas client shape returned by {@link createNasClient}. */
export type NasClient = ReturnType<typeof createNasClient>;
