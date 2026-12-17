import type { InputMessage, MetaMessage } from "./protocol";

/** Whether the viewer is connected to a tab's picture. */
export type ConnectionPhase = "connecting" | "live" | "reconnecting" | "failed";

/** Why Nas will not stream a tab at all, so retrying on a timer would only repeat it: `stream_limit` (two tabs are already streamed) or `encoder_unavailable` (the box cannot encode video). */
export type StreamRefusal = "stream_limit" | "encoder_unavailable";

/** What a session says about itself; `error` is why it is reconnecting or failed, `refused` that it failed because Nas refused the stream (it is not retried), and `inputDown` that input is not getting through while the picture still is. */
export type SessionState = { phase: ConnectionPhase; error?: string; refused?: StreamRefusal; inputDown?: boolean };

/** A picture to draw and the clock time (`performance.now()`) it was ready, for the latency hook. */
export type SessionFrame = { image: CanvasImageSource; width: number; height: number; at: number; release: () => void };

/**
 * One tab's live view, the same whatever carries it. The chunked stream with REST input and a WebRTC peer both implement it, so the modal and
 * its chrome do not change when the transport does. A session is created idle; `connect` opens it, and it reconnects itself on a bounded backoff until it fails.
 */
export interface Session {
  /** What this transport gives the viewer: whether it reports the page's cursor shape (so the viewer draws it locally), and how many px of picture it keeps beyond the viewport for scroll prediction (0 for none, which is all the contract offers today). The chunked stream reports the cursor from `tab_meta` and keeps no bleed. */
  readonly capabilities: { cursor: boolean; scrollBleed: number };
  /** Opens the stream and starts delivering frames, meta and state. Resolves once the first attempt has started, not when a frame arrives. */
  connect(): void;
  /** Sends input: stamped with `seq` and `ts` by the caller. Moves may be dropped in favour of a newer one; every other message arrives, in order. */
  sendInput(message: InputMessage): void;
  /** Hears each decoded frame; the frame is released when the listener returns unless it keeps the image (it must not). */
  onFrame(listener: (frame: SessionFrame) => void): () => void;
  /** Hears cursor shape, frame metadata (with the input acknowledged) and readiness. */
  onMeta(listener: (meta: MetaMessage) => void): () => void;
  /** Hears connection changes. */
  onState(listener: (state: SessionState) => void): () => void;
  /** Starts over now: used by Retry after a failure. */
  retry(): void;
  /** Closes the connection and every listener. */
  close(): void;
}

/** What opens a session for a tab; the viewer asks this and nothing else, so a mock can stand in. */
export type SessionFactory = (tab: string) => Session;

let factory: SessionFactory | null = null;

/** Replaces how sessions are made. Used once at start by the dev fixtures to put a mock where the chunked stream goes. */
export function installSessionFactory(next: SessionFactory): void {
  factory = next;
}

/** The factory installed with {@link installSessionFactory}, or null while the default (the chunked stream) is in use. */
export function installedSessionFactory(): SessionFactory | null {
  return factory;
}
