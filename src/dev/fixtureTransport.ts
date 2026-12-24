import { faviconDataUrl, snapshotDataUrl } from "./mockPage";
import { ApiError } from "../shared/api/errors";
import type { ConnectionState, Transport } from "../shared/api/transport";
import { thinkingScript, THINKING_PERIOD_MS } from "./fixtures/hath";
import { Fixtures, type Host } from "./fixtures/routes";
import { LIVE_HOSTS, liveAllowed, liveProxyPath, type LiveHost } from "./liveAllow";
import { consumeSseBuffer } from "../shared/api/sse";
import type { Scenario } from "./scenario";

/** How long a fixture answer takes, so a loading state is seen before the data. */
const LATENCY_MS = 160;
/** How long the live Nas event stream may stay silent before it counts as dropped. */
const NAS_LIVE_IDLE_MS = 45_000;
/** How long a fixture stop takes. */
const STOP_MS = 1500;
/** When the `blip` scenario loses the mesh after connecting. */
const BLIP_AFTER_MS = 4_000;
/** Services the `module-offline` scenario answers 502 for. */
const DOWN_IN_MODULE_OFFLINE: readonly Host[] = ["ghar", "yaad", "chaavi"];

/** The `X-Request-Id` every fixture failure carries, so a failure reads the same in every run and in the design's boards. */
const FIXTURE_REQUEST_ID = "7be0c2d4-1f9a-4a68-b5c3-2a84e0d91c57";

type Stream = { host: Host; path: string; onEvent: (data: unknown) => void; onClose?: () => void };

declare global {
  interface Window {
    /** Dev-only handle: push an event onto a fixture event stream, and read the hand-back notes the page sent to Nas. */
    __fixtures?: {
      emit: (host: Host, path: string, data: unknown) => void;
      close: (host: Host, path: string) => void;
      resumeNotes: () => Array<{ task: string; note: string | undefined }>;
      /** Ends the agent's work: it reads idle and its running block closes on the next read. */
      endWork: (agentId: string) => void;
      /** Writes a file as `by` (`helper:b-1`) and announces it on Nas's event stream, as a helper's `/fs/write` does. */
      writeAs: (path: string, content: string, by: string) => void;
      /** Makes every file request fail with this status, or work again with null. */
      failFiles: (status: number | null) => void;
    };
  }
}

/** The dev server path that proxies to the real Nas. */
function nasLivePath(path: string): string {
  return `/__nas${path.startsWith("/") ? path : `/${path}`}`;
}

/** Only the browser tree and its events go to the real Nas; the rest of Nas stays on fixtures. */
function isNasLivePath(path: string): boolean {
  return path.startsWith("/web/") || path === "/events";
}

function hostOf(baseUrl: string): Host {
  const name = new URL(baseUrl).hostname.split(".")[0];
  if (name === "hath" || name === "nas" || name === "yaad" || name === "ghar" || name === "chaavi") {
    return name;
  }
  throw new Error(`fixtures: unknown service host ${baseUrl}`);
}

function apiError(baseUrl: string, status: number, text: string): ApiError {
  return new ApiError(`HTTP ${status}: ${text}`, baseUrl, FIXTURE_REQUEST_ID, status);
}

/**
 * A Transport that answers from typed fixtures instead of the mesh: dev-only, chosen with
 * `?fixtures=<scenario>`. It never touches the network, so every page can be reached in
 * every state (loading, offline, a module down, errors, empty, long text, many rows, a task
 * asking for Ankur). Event streams stay open and quiet until `window.__fixtures.emit` pushes
 * one, which is how the visual loop provokes a toast or a live refetch.
 */
export class FixtureTransport implements Transport {
  private state: ConnectionState = "disconnected";
  private active = false;
  private readonly listeners = new Set<(state: ConnectionState) => void>();
  private readonly streams = new Set<Stream>();
  private readonly fixtures: Fixtures;
  private blipTimer: ReturnType<typeof setTimeout> | null = null;
  /** How many times Ghar's device list has been read; the `ghar-stale` scenario answers only the first. */
  private gharDeviceReads = 0;

  constructor(private readonly scenario: Scenario) {
    this.fixtures = new Fixtures(scenario);
    window.__fixtures = {
      resumeNotes: () => this.fixtures.resumeNotes,
      endWork: (agentId) => this.fixtures.endWork(agentId),
      failFiles: (status) => this.fixtures.failFiles(status),
      writeAs: (path, content, by) => window.__fixtures!.emit("nas", "/events", this.fixtures.writeAs(path, content, by)),
      emit: (host, path, data) => {
        for (const stream of this.streams) {
          if (stream.host === host && stream.path === path) {
            stream.onEvent(data);
          }
        }
      },
      close: (host, path) => {
        for (const stream of [...this.streams]) {
          if (stream.host === host && stream.path === path) {
            this.streams.delete(stream);
            stream.onClose?.();
          }
        }
      },
    };
  }

  isActive(): boolean {
    return this.active;
  }

  connectionState(): ConnectionState {
    return this.state;
  }

  onConnectionChange(listener: (state: ConnectionState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private setState(next: ConnectionState): void {
    this.state = next;
    for (const listener of this.listeners) {
      listener(next);
    }
  }

  async connect(): Promise<void> {
    this.active = true;
    if (this.scenario === "offline") {
      this.setState("disconnected");
      return;
    }
    if (this.scenario === "connecting") {
      this.setState("connecting");
      return new Promise<void>(() => undefined);
    }
    this.setState("connected");
    if (this.scenario === "blip") {
      this.blipTimer = setTimeout(() => this.setState("reconnecting"), BLIP_AFTER_MS);
    }
  }

  async disconnect(): Promise<void> {
    this.active = false;
    if (this.blipTimer !== null) {
      clearTimeout(this.blipTimer);
    }
    this.setState("disconnected");
  }

  async request<T>(opts: {
    baseUrl: string;
    path: string;
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    body?: unknown;
    bodyText?: string;
    form?: FormData;
    headers?: Record<string, string>;
    responseType?: "json" | "text" | "blob";
  }): Promise<T> {
    if (!this.active || this.state === "disconnected") {
      throw new Error("Not connected");
    }
    const host = hostOf(opts.baseUrl);
    if (this.scenario === "nas-live" && host === "nas" && isNasLivePath(opts.path)) {
      return this.nasLive<T>(opts);
    }
    if (this.scenario === "live" && (LIVE_HOSTS as readonly string[]).includes(host)) {
      return this.live<T>(host as LiveHost, opts);
    }
    if (this.scenario === "loading") {
      return new Promise<T>(() => undefined);
    }
    await new Promise((resolve) => setTimeout(resolve, LATENCY_MS));
    if (this.state === "reconnecting") {
      throw new Error("Network error: the mesh is reconnecting");
    }
    if (this.scenario === "errors") {
      throw apiError(opts.baseUrl, 500, `${host} failed while handling ${opts.method} ${opts.path}`);
    }
    if (this.scenario === "tasks-error" && host === "nas" && opts.path === "/tasks") {
      throw apiError(opts.baseUrl, 500, `nas failed while handling ${opts.method} ${opts.path}`);
    }
    if (this.scenario === "nodes-error" && host === "nas" && opts.path === "/clients") {
      throw apiError(opts.baseUrl, 500, `nas failed while handling ${opts.method} ${opts.path}`);
    }
    if (this.scenario === "planner-tasks-error" && host === "yaad" && opts.path === "/planner/tasks") {
      throw apiError(opts.baseUrl, 500, `yaad failed while handling ${opts.method} ${opts.path}`);
    }
    if (this.scenario === "errors-error" && host === "nas" && opts.path.startsWith("/logs?") && opts.path.includes("level=error")) {
      throw apiError(opts.baseUrl, 500, `nas failed while handling ${opts.method} ${opts.path}`);
    }
    if (this.scenario === "refused" && host === "ghar" && opts.method === "POST" && opts.path.endsWith("/command")) {
      throw apiError(opts.baseUrl, 409, `{"error":{"type":"command_rejected","message":"The device refused the command."}}`);
    }
    if (this.scenario === "ghar-stale" && host === "ghar" && opts.method === "GET" && opts.path === "/devices") {
      this.gharDeviceReads += 1;
      if (this.gharDeviceReads > 1) {
        throw apiError(opts.baseUrl, 500, `ghar failed while handling ${opts.method} ${opts.path}`);
      }
    }
    if (this.scenario === "module-offline" && DOWN_IN_MODULE_OFFLINE.includes(host)) {
      throw apiError(opts.baseUrl, 502, `${host}.dadi is not answering`);
    }
    if (host === "hath" && opts.method === "POST" && opts.path.endsWith("/stop")) {
      // A stop takes a moment on the box (it ends the run and halts helpers), long enough to see "Stopping…".
      await new Promise((resolve) => setTimeout(resolve, STOP_MS));
    }
    return this.fixtures.respond({ host, method: opts.method, path: opts.path, body: opts.body, form: opts.form, responseType: opts.responseType }) as T;
  }

  /** A read of the real Yaad or Hath through the dev server's proxy; any write is refused before it leaves the page. */
  private async live<T>(host: LiveHost, opts: { baseUrl: string; path: string; method: string; body?: unknown }): Promise<T> {
    if (!liveAllowed(host, opts.method, opts.path)) {
      throw new Error(`live mode never writes: ${opts.method} ${host}${opts.path}`);
    }
    const response = await fetch(liveProxyPath(host, opts.path), {
      method: opts.method,
      headers: opts.body === undefined ? undefined : { "content-type": "application/json" },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    const text = await response.text();
    if (!response.ok) {
      throw apiError(opts.baseUrl, response.status, text);
    }
    return JSON.parse(text) as T;
  }

  /** A call to the real Nas through the dev server's `/__nas` proxy (`NAS_LIVE_URL`): the browser viewer's end-to-end run. Every other service stays on fixtures. */
  private async nasLive<T>(opts: { path: string; method: string; body?: unknown; bodyText?: string; form?: FormData; responseType?: "json" | "text" | "blob" }): Promise<T> {
    const hasJson = opts.body !== undefined;
    const response = await fetch(nasLivePath(opts.path), {
      method: opts.method,
      headers: hasJson ? { "content-type": "application/json" } : undefined,
      body: hasJson ? JSON.stringify(opts.body) : opts.bodyText ?? opts.form,
    });
    if (!response.ok) {
      throw apiError("http://nas.dadi", response.status, await response.text());
    }
    if (opts.responseType === "blob") {
      return (await response.blob()) as T;
    }
    const text = await response.text();
    if (opts.responseType === "text") {
      return text as T;
    }
    return (text === "" ? undefined : JSON.parse(text)) as T;
  }

  mediaUrl(opts: { baseUrl: string; path: string }): string {
    if (this.scenario === "nas-live" && hostOf(opts.baseUrl) === "nas" && isNasLivePath(opts.path)) {
      return nasLivePath(opts.path);
    }
    const icon = /^\/web\/tabs\/([^/]+)\/favicon/.exec(opts.path);
    if (icon !== null) {
      return faviconDataUrl(icon[1]!);
    }
    if (opts.path.includes("/snapshot")) {
      return snapshotDataUrl("Snapshot");
    }
    return new URL(opts.path, opts.baseUrl).toString();
  }

  async openStream(opts: { baseUrl: string; path: string; signal: AbortSignal }): Promise<ReadableStream<Uint8Array>> {
    if (this.scenario === "nas-live" && hostOf(opts.baseUrl) === "nas" && isNasLivePath(opts.path)) {
      const response = await fetch(nasLivePath(opts.path), { signal: opts.signal });
      if (!response.ok || response.body === null) {
        throw apiError(opts.baseUrl, response.status, await response.text());
      }
      return response.body;
    }
    return new Promise((_resolve, reject) => {
      opts.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    });
  }

  /** Nas's `/events` over the dev proxy; a dropped stream calls `onClose` like the mesh transport's. */
  private nasLiveEvents(opts: { path: string; onEvent: (data: unknown) => void; onClose?: () => void }): () => void {
    const abort = new AbortController();
    const idle = new AbortController();
    let idleTimer: ReturnType<typeof setTimeout> | undefined;
    // The dev proxy leaves the browser's stream open when Nas dies, so silence (Nas pings every few seconds) ends it, as the mesh transport's does.
    const armIdle = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => idle.abort(), NAS_LIVE_IDLE_MS);
    };
    armIdle();
    void (async () => {
      try {
        const response = await fetch(nasLivePath(opts.path), { headers: { Accept: "text/event-stream" }, signal: AbortSignal.any([abort.signal, idle.signal]) });
        if (!response.ok || response.body === null) {
          throw new Error(`HTTP ${response.status}`);
        }
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) {
            break;
          }
          armIdle();
          buffer = consumeSseBuffer(buffer + decoder.decode(value, { stream: true }), opts.onEvent);
        }
      } catch {
        // an abort or a drop both end here
      }
      clearTimeout(idleTimer);
      if (!abort.signal.aborted) {
        opts.onClose?.();
      }
    })();
    return () => {
      clearTimeout(idleTimer);
      abort.abort();
    };
  }

  /** Plays the `thinking` script onto a Hath event stream, over and over, and returns the function that stops it. */
  private playThinking(entry: Stream): () => void {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const round = () => {
      for (const { afterMs, event } of thinkingScript()) {
        const timer = setTimeout(() => {
          timers.delete(timer);
          entry.onEvent(event);
        }, afterMs);
        timers.add(timer);
      }
      const next = setTimeout(round, THINKING_PERIOD_MS);
      timers.add(next);
    };
    round();
    return () => {
      for (const timer of timers) {
        clearTimeout(timer);
      }
    };
  }

  stream(opts: { baseUrl: string; path: string; onEvent: (data: unknown) => void; onOpen?: () => void; onClose?: () => void }): () => void {
    const entry: Stream = { host: hostOf(opts.baseUrl), path: opts.path, onEvent: opts.onEvent, onClose: opts.onClose };
    if (this.scenario === "nas-live" && entry.host === "nas" && isNasLivePath(opts.path)) {
      return this.nasLiveEvents(opts);
    }
    this.streams.add(entry);
    queueMicrotask(() => (this.streams.has(entry) ? opts.onOpen?.() : undefined));
    const stopScript = this.scenario === "thinking" && entry.host === "hath" && entry.path === "/events" ? this.playThinking(entry) : null;
    return () => {
      stopScript?.();
      this.streams.delete(entry);
    };
  }
}
