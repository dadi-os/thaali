import { logLine } from "../../../shared/lib/log";
import { H264Splitter, type H264Config, type H264Frame } from "../../agents/h264";
import type { NasWebInputAck, NasWebTabMeta } from "../../../types/nas";
import type { InputMessage, MetaMessage, Viewport } from "./protocol";
import type { Session, SessionFrame, SessionState } from "./session";
import { RETRY_MS, runAttempts } from "./sessionRun";
import { createViewportGate, VIEWPORT_WAIT_MS } from "./viewportGate";

/** Longest wait for the next frame before the stream counts as stalled. */
export const STALL_MS = 6_000;

/** How long a picture may sit unfinished before the quiet stream is taken to have ended it: Nas writes a whole access unit at once, so a longer silence is the end of the frame and not a slow network. */
export const FRAME_IDLE_MS = 25;

/** One decoded picture and its release. */
export type DecodedFrame = { image: CanvasImageSource; width: number; height: number; close: () => void };

/** What decodes H.264 frames; WebCodecs in the app, a fake in a test. */
export interface FrameDecoder {
  configure(config: H264Config): void;
  decode(frame: H264Frame, timestampUs: number): void;
  close(): void;
}

/** What the chunked session needs of Nas, the clock and the decoder. */
export type ChunkedDeps = {
  openStream: (signal: AbortSignal) => Promise<ReadableStream<Uint8Array>>;
  sendInput: (messages: readonly InputMessage[]) => Promise<NasWebInputAck>;
  /** `PUT .../viewport`: the size the stream is encoded for, set before it opens. */
  setViewport: (viewport: Viewport) => Promise<void>;
  /** Hears the tab's `tab_meta` events (cursor, scroll, acknowledged input); returns the unsubscribe. */
  onTabMeta: (listener: (meta: NasWebTabMeta) => void) => () => void;
  createDecoder: (output: (frame: DecodedFrame) => void, error: (error: Error) => void) => FrameDecoder;
  now: () => number;
  retryMs?: readonly number[];
  stallMs?: number;
  frameIdleMs?: number;
  viewportWaitMs?: number;
};

/** The decoder of this webview, which is WebCodecs; it is absent from webviews that cannot decode H.264. */
export function createWebCodecsDecoder(output: (frame: DecodedFrame) => void, error: (error: Error) => void): FrameDecoder {
  if (typeof VideoDecoder === "undefined") {
    throw new Error("this webview cannot decode H.264 (no WebCodecs)");
  }
  let decoder: VideoDecoder | null = null;
  let awaitingKey = true;
  const make = () =>
    new VideoDecoder({
      output: (frame) => output({ image: frame, width: frame.displayWidth, height: frame.displayHeight, close: () => frame.close() }),
      error: (cause) => error(new Error(`decoder failed: ${cause.message}`)),
    });
  return {
    configure(config) {
      decoder?.close();
      decoder = make();
      decoder.configure({ ...config, optimizeForLatency: true });
      awaitingKey = true;
    },
    decode(frame, timestampUs) {
      if (decoder !== null && (!awaitingKey || frame.key)) {
        awaitingKey = false;
        decoder.decode(new EncodedVideoChunk({ type: frame.key ? "key" : "delta", timestamp: timestampUs, data: frame.data }));
      }
    },
    close() {
      if (decoder !== null && decoder.state !== "closed") {
        decoder.close();
      }
    },
  };
}

/** Two messages that can stand for each other: a newer move replaces an older, and wheel deltas add. */
function merge(held: InputMessage, next: InputMessage): InputMessage | null {
  if (held.t === "move" && next.t === "move") {
    return next;
  }
  if (held.t === "wheel" && next.t === "wheel") {
    return { ...next, delta_x: held.delta_x + next.delta_x, delta_y: held.delta_y + next.delta_y };
  }
  return null;
}

/**
 * The tab's live view over the contract's fallback transport: `GET /web/tabs/:id/stream` read as one H.264 response, and input posted to
 * `POST /web/tabs/:id/input` one request at a time, in order. The viewer's size goes to `PUT .../viewport` before each stream opens, and `tab_meta` supplies the cursor shape, scroll and acknowledged input. A 429 or 503 on the stream ends the session as refused rather than retrying. A frame is closed when its last slice has arrived and the stream has been quiet for {@link FRAME_IDLE_MS}, so it shows without waiting for the next frame's delimiter. While a post is in flight, later messages queue; a queued move or wheel
 * folds into its neighbour, every other message keeps its place. A failed post drops its batch (it is not retried: a replayed click is a second click) and says input is down until one
 * succeeds. The stream reconnects on {@link RETRY_MS}, a stall counts as a drop, and a drop with no retries left fails the session.
 */
export function createChunkedSession(deps: ChunkedDeps): Session {
  const retryMs = deps.retryMs ?? RETRY_MS;
  const stallMs = deps.stallMs ?? STALL_MS;
  const frameIdleMs = deps.frameIdleMs ?? FRAME_IDLE_MS;
  const gate = createViewportGate(deps.viewportWaitMs ?? VIEWPORT_WAIT_MS);
  const frames = new Set<(frame: SessionFrame) => void>();
  const metas = new Set<(meta: MetaMessage) => void>();
  const states = new Set<(state: SessionState) => void>();
  let state: SessionState = { phase: "connecting" };
  let closed = new AbortController();
  let running = false;
  let queue: InputMessage[] = [];
  let sending = false;
  let streaming = false;
  let stopMeta: (() => void) | null = null;

  const setState = (next: SessionState): void => {
    state = next;
    for (const listener of states) {
      listener(state);
    }
  };

  const tell = (meta: MetaMessage): void => {
    for (const listener of metas) {
      listener(meta);
    }
  };

  const hearTabMeta = (): (() => void) => {
    let cursor = "";
    return deps.onTabMeta((meta) => {
      if (meta.cursor !== cursor) {
        cursor = meta.cursor;
        tell({ t: "cursor", cursor });
      }
      tell({ t: "frame", seq: meta.frame_seq, ack_seq: meta.ack_seq, scroll_x: meta.scroll_x, scroll_y: meta.scroll_y, scale: meta.scale, viewport: meta.viewport, server_ts: meta.server_ts });
    });
  };

  async function pump(signal: AbortSignal, onFrame: () => void): Promise<void> {
    const connection = new AbortController();
    const abort = () => connection.abort();
    signal.addEventListener("abort", abort);
    let stalled = false;
    let fault: Error | null = null;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => {
        stalled = true;
        connection.abort();
      }, stallMs);
    };
    const splitter = new H264Splitter();
    let decoder: FrameDecoder | null = null;
    let timestamp = 0;
    let idle: ReturnType<typeof setTimeout> | undefined;
    const decodeAll = (events: ReturnType<H264Splitter["push"]>): void => {
      for (const event of events) {
        if (event.kind === "config") {
          decoder?.configure(event.config);
        } else {
          decoder?.decode(event.frame, timestamp);
          timestamp += 33_333;
        }
      }
    };
    arm();
    try {
      await gate.known(connection.signal);
      const sized = gate.latest;
      if (sized !== null) {
        await deps.setViewport({ width: sized.width, height: sized.height, dpr: sized.dpr });
      }
      const reader = (await deps.openStream(connection.signal)).getReader();
      streaming = true;
      if (gate.latest !== sized && gate.latest !== null) {
        queue.push(gate.latest);
        void drain();
      }
      decoder = deps.createDecoder(
        (frame) => {
          arm();
          onFrame();
          if (state.phase !== "live") {
            setState({ phase: "live", inputDown: state.inputDown });
          }
          const shown: SessionFrame = { image: frame.image, width: frame.width, height: frame.height, at: deps.now(), release: frame.close };
          for (const listener of frames) {
            listener(shown);
          }
          shown.release();
        },
        (error) => {
          fault = error;
          connection.abort();
        },
      );
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          throw new Error("Nas ended the stream");
        }
        clearTimeout(idle);
        decodeAll(splitter.push(value));
        if (splitter.open) {
          idle = setTimeout(() => decodeAll(splitter.flush()), frameIdleMs);
        }
      }
    } catch (error) {
      if (fault !== null) {
        throw fault;
      }
      if (stalled) {
        throw new Error(`no frame for ${stallMs / 1000}s`);
      }
      throw error;
    } finally {
      streaming = false;
      clearTimeout(idle);
      clearTimeout(watchdog);
      signal.removeEventListener("abort", abort);
      connection.abort();
      decoder?.close();
    }
  }

  async function run(): Promise<void> {
    running = true;
    await runAttempts({ signal: closed.signal, retryMs, attempt: (delivered) => pump(closed.signal, delivered), state: () => state, setState, transport: "stream" });
  }

  async function drain(): Promise<void> {
    if (sending) {
      return;
    }
    sending = true;
    while (queue.length > 0 && !closed.signal.aborted) {
      const batch = queue;
      queue = [];
      try {
        const answer = await deps.sendInput(batch);
        if (state.inputDown === true) {
          setState({ ...state, inputDown: false });
        }
        tell({ t: "ack", ack_seq: answer.ack_seq });
      } catch (error) {
        logLine("warn", `tab input failed: ${error instanceof Error ? error.message : String(error)}`, "web_input_failed");
        setState({ ...state, inputDown: true });
      }
    }
    sending = false;
  }

  return {
    capabilities: { cursor: true, scrollBleed: 0 },
    connect() {
      stopMeta ??= hearTabMeta();
      if (!running) {
        void run();
      }
    },
    sendInput(message) {
      if (message.t === "viewport") {
        gate.set(message);
        if (!streaming) {
          return;
        }
      }
      const last = queue[queue.length - 1];
      const merged = last === undefined || !sending ? null : merge(last, message);
      if (merged !== null) {
        queue[queue.length - 1] = merged;
      } else {
        queue.push(message);
      }
      void drain();
    },
    onFrame(listener) {
      frames.add(listener);
      return () => frames.delete(listener);
    },
    onMeta(listener) {
      metas.add(listener);
      return () => metas.delete(listener);
    },
    onState(listener) {
      states.add(listener);
      listener(state);
      return () => states.delete(listener);
    },
    retry() {
      closed.abort();
      closed = new AbortController();
      running = false;
      setState({ phase: "connecting", inputDown: state.inputDown });
      void run();
    },
    close() {
      stopMeta?.();
      stopMeta = null;
      closed.abort();
      queue = [];
      frames.clear();
      metas.clear();
      states.clear();
    },
  };
}
