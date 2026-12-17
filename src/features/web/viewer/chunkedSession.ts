import { ApiError } from "../../../shared/api/errors";
import { logLine } from "../../../shared/lib/log";
import { H264Splitter, type H264Config, type H264Frame } from "../../agents/h264";
import type { InputMessage, MetaMessage } from "./protocol";
import type { Session, SessionFrame, SessionState } from "./session";

/** Delays before each reconnect after a drop; a received frame starts the list over. */
export const RETRY_MS = [1_000, 2_000, 4_000, 8_000] as const;

/** Longest wait for the next frame before the stream counts as stalled. */
export const STALL_MS = 6_000;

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
  sendInput: (messages: readonly InputMessage[]) => Promise<{ ack_seq?: number } | undefined>;
  createDecoder: (output: (frame: DecodedFrame) => void, error: (error: Error) => void) => FrameDecoder;
  now: () => number;
  retryMs?: readonly number[];
  stallMs?: number;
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
 * `POST /web/tabs/:id/input` one request at a time, in order. While a post is in flight, later messages queue; a queued move or wheel
 * folds into its neighbour, every other message keeps its place. A failed post drops its batch (it is not retried: a replayed click is a second click) and says input is down until one
 * succeeds. The stream reconnects on {@link RETRY_MS}, a stall counts as a drop, and a drop with no retries left fails the session.
 */
export function createChunkedSession(deps: ChunkedDeps): Session {
  const retryMs = deps.retryMs ?? RETRY_MS;
  const stallMs = deps.stallMs ?? STALL_MS;
  const frames = new Set<(frame: SessionFrame) => void>();
  const metas = new Set<(meta: MetaMessage) => void>();
  const states = new Set<(state: SessionState) => void>();
  let state: SessionState = { phase: "connecting" };
  let closed = new AbortController();
  let running = false;
  let queue: InputMessage[] = [];
  let sending = false;

  const setState = (next: SessionState): void => {
    state = next;
    for (const listener of states) {
      listener(state);
    }
  };

  const pause = (ms: number, signal: AbortSignal) =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms);
      signal.addEventListener("abort", () => {
        clearTimeout(timer);
        resolve();
      });
    });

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
    arm();
    try {
      const reader = (await deps.openStream(connection.signal)).getReader();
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
        for (const event of splitter.push(value)) {
          if (event.kind === "config") {
            decoder.configure(event.config);
          } else {
            decoder.decode(event.frame, timestamp);
            timestamp += 33_333;
          }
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
      clearTimeout(watchdog);
      signal.removeEventListener("abort", abort);
      connection.abort();
      decoder?.close();
    }
  }

  async function run(): Promise<void> {
    running = true;
    const signal = closed.signal;
    let attempt = 0;
    while (!signal.aborted) {
      let message: string;
      try {
        await pump(signal, () => {
          attempt = 0;
        });
        return;
      } catch (error) {
        if (signal.aborted) {
          return;
        }
        message = error instanceof Error ? error.message : String(error);
        if (error instanceof ApiError && (error.status === 404 || error.status === 409)) {
          setState({ phase: "failed", error: message, inputDown: state.inputDown });
          return;
        }
      }
      const delay = retryMs[attempt];
      if (delay === undefined) {
        logLine("error", `tab stream failed: ${message}`, "web_stream_failed");
        setState({ phase: "failed", error: message, inputDown: state.inputDown });
        return;
      }
      logLine("warn", `tab stream dropped: ${message}; retrying in ${delay}ms`, "web_stream_retry");
      setState({ phase: "reconnecting", error: message, inputDown: state.inputDown });
      attempt += 1;
      await pause(delay, signal);
    }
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
        if (answer?.ack_seq !== undefined) {
          for (const listener of metas) {
            listener({ t: "ack", ack_seq: answer.ack_seq });
          }
        }
      } catch (error) {
        logLine("warn", `tab input failed: ${error instanceof Error ? error.message : String(error)}`, "web_input_failed");
        setState({ ...state, inputDown: true });
      }
    }
    sending = false;
  }

  return {
    capabilities: { cursor: false, scrollBleed: 0 },
    connect() {
      if (!running) {
        void run();
      }
    },
    sendInput(message) {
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
      closed.abort();
      queue = [];
      frames.clear();
      metas.clear();
      states.clear();
    },
  };
}
