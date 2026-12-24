/** Mesh reachability for the shell chrome. */
export type ConnectionState =
  | "connected"
  | "connecting"
  | "reconnecting"
  | "disconnected";

/** True while the mesh is usable or mid-recover (not left / never joined). */
export function isMeshOnline(state: ConnectionState): boolean {
  return state === "connected" || state === "reconnecting";
}

/**
 * Wire abstraction for domain clients.
 * `baseUrl` is the mesh host (e.g. `http://hath.dadi`); `path` is the route.
 * Implementations may proxy through the local mesh `/@host` listener.
 */
export interface Transport {
  request<T>(opts: {
    baseUrl: string;
    path: string;
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    body?: unknown;
    /** When set, sent as text/plain instead of JSON.stringify(body). */
    bodyText?: string;
    /** When set, sent as multipart/form-data with the parts in the order they were appended. */
    form?: FormData;
    /** Extra request headers, such as the caller's `X-Dadi-Actor`. */
    headers?: Record<string, string>;
    /** Default json. Use text for .env / config.toml payloads; blob for screenshots. */
    responseType?: "json" | "text" | "blob";
    /** Aborting it ends the request; the caller sees the abort, and the connection is not judged by it. */
    signal?: AbortSignal;
  }): Promise<T>;

  /**
   * Open an SSE subscription. Returns an abort function.
   * Concurrent callers each get their own connection; one must not abort another.
   * No-op unsubscribe when not connected.
   */
  stream(opts: {
    baseUrl: string;
    path: string;
    onEvent: (data: unknown) => void;
    /** The service has answered and the stream is live. */
    onOpen?: () => void;
    onClose?: () => void;
  }): () => void;

  /**
   * Absolute URL the webview loads itself (`<img src>`), for long-lived media that
   * `request` cannot hand over as one response.
   * @throws When not connected, like `request`.
   */
  mediaUrl(opts: { baseUrl: string; path: string }): string;

  /**
   * Open a long-lived binary response (Nas's H.264 browser stream) through the transport's
   * own HTTP client and hand back its body. Aborting `signal` closes it.
   * @throws ApiError with the service's message on a non-2xx; "Not connected" like `request`.
   */
  openStream(opts: {
    baseUrl: string;
    path: string;
    signal: AbortSignal;
  }): Promise<ReadableStream<Uint8Array>>;

  /** True after connect() until disconnect() — drives event-stream reconnect. */
  isActive(): boolean;
  connectionState(): ConnectionState;
  onConnectionChange(listener: (state: ConnectionState) => void): () => void;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  /**
   * Immediate health probe (wake / focus). No-op when not joined.
   * Optional — browser transport ignores it.
   */
  nudgeHealth?(): void;
}
