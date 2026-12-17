import { describe, expect, it } from "vitest";
import { ApiError } from "../../../shared/api/errors";
import type { H264Config, H264Frame } from "../../agents/h264";
import type { NasWebTabMeta } from "../../../types/nas";
import type { InputMessage, PointerMessage, ViewportMessage } from "./protocol";
import { createChunkedSession, type ChunkedDeps, type DecodedFrame, type FrameDecoder } from "./chunkedSession";
import type { SessionState } from "./session";

const START = [0, 0, 0, 1];
const nal = (...bytes: number[]) => [...START, ...bytes];
const AUD = nal(0x09, 0xf0);
const SPS = nal(0x67, 0x42, 0xc0, 0x1f, 0xaa);
const PPS = nal(0x68, 0xce, 0x3c);
const IDR = nal(0x65, 0x88, 0x84, 0x00);
const P = nal(0x41, 0x9a, 0x02);

/** A recorded-shape Annex B sample: parameter sets and a keyframe, then a delta frame, each closed by the next delimiter. The last unit stays pending until a later start code arrives, as on a live stream, so it yields two frames. */
const SAMPLE = Uint8Array.from([...AUD, ...SPS, ...PPS, ...IDR, ...AUD, ...P, ...AUD, ...P, ...AUD]);

/** A response body that, like fetch's, errors when its request is aborted. */
const streamOf =
  (chunks: Uint8Array[], { end = true }: { end?: boolean } = {}) =>
  (signal: AbortSignal): ReadableStream<Uint8Array> =>
    new ReadableStream({
      start(controller) {
        chunks.forEach((chunk) => controller.enqueue(chunk));
        if (end) {
          controller.close();
        }
        signal.addEventListener("abort", () => {
          try {
            controller.error(new DOMException("aborted", "AbortError"));
          } catch {
            // already closed
          }
        });
      },
    });

const slices = (bytes: Uint8Array, size: number) => Array.from({ length: Math.ceil(bytes.length / size) }, (_, i) => bytes.slice(i * size, (i + 1) * size));

function harness(opened: (n: number) => Promise<(signal: AbortSignal) => ReadableStream<Uint8Array>>, extra: Partial<ChunkedDeps> = {}) {
  const log = { configured: [] as H264Config[], decoded: [] as H264Frame[], opens: 0, order: [] as string[], viewports: [] as unknown[] };
  const metaListeners = new Set<(meta: NasWebTabMeta) => void>();
  const decoder = (output: (frame: DecodedFrame) => void): FrameDecoder => ({
    configure: (config) => log.configured.push(config),
    decode: (frame) => {
      log.decoded.push(frame);
      output({ image: {} as CanvasImageSource, width: 640, height: 400, close: () => undefined });
    },
    close: () => undefined,
  });
  const states: SessionState[] = [];
  const session = createChunkedSession({
    openStream: async (signal) => {
      log.order.push("stream");
      return (await opened(log.opens++))(signal);
    },
    sendInput: async (messages) => ({ ack_seq: last(messages)?.seq ?? 0 }),
    setViewport: async (viewport) => {
      log.order.push("viewport");
      log.viewports.push(viewport);
    },
    onTabMeta: (listener) => {
      metaListeners.add(listener);
      return () => metaListeners.delete(listener);
    },
    createDecoder: (output) => decoder(output),
    now: () => 0,
    retryMs: [5, 5],
    stallMs: 60,
    viewportWaitMs: 0,
    frameIdleMs: 10,
    ...extra,
  });
  session.onState((state) => states.push(state));
  const emitMeta = (meta: NasWebTabMeta) => metaListeners.forEach((listener) => listener(meta));
  return { session, log, states, emitMeta };
}

const last = <T,>(items: readonly T[]): T | undefined => items[items.length - 1];

const until = async (check: () => boolean, ms = 1000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) {
      throw new Error("condition not met");
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};

describe("chunked session stream", () => {
  it("decodes the sample from a configuration then a keyframe first, whatever the chunking", async () => {
    for (const size of [1, 3, 7, SAMPLE.length]) {
      const { session, log, states } = harness(async (n) => (n === 0 ? streamOf(slices(SAMPLE, size), { end: false }) : streamOf([], { end: false })));
      const frames: number[] = [];
      session.onFrame(() => frames.push(1));
      session.connect();
      await until(() => log.decoded.length === 2);
      expect(log.configured).toHaveLength(1);
      expect(log.decoded.map((frame) => frame.key)).toEqual([true, false]);
      expect(frames).toHaveLength(2);
      expect(last(states)?.phase).toBe("live");
      session.close();
    }
  });

  it("reconnects after the stream ends and goes live again on the next frame", async () => {
    const { session, log, states } = harness(async (n) => (n === 0 ? streamOf(slices(SAMPLE, 16)) : streamOf(slices(SAMPLE, 16), { end: false })));
    session.connect();
    await until(() => log.opens >= 2 && log.decoded.length >= 4);
    expect(states.map((state) => state.phase)).toContain("reconnecting");
    expect(last(states)?.phase).toBe("live");
    session.close();
  });

  it("fails once its retries are spent", async () => {
    const { session, states } = harness(async () => streamOf([]));
    session.connect();
    await until(() => last(states)?.phase === "failed");
    expect(states.filter((state) => state.phase === "reconnecting")).toHaveLength(2);
    session.close();
  });

  it("fails at once when Nas says the tab is gone", async () => {
    const { session, states } = harness(async () => {
      throw new ApiError("HTTP 404: no such tab", "http://nas.dadi", "req", 404);
    });
    session.connect();
    await until(() => last(states)?.phase === "failed");
    expect(states.some((state) => state.phase === "reconnecting")).toBe(false);
    session.close();
  });

  it("counts a stream that stops sending frames as a drop", async () => {
    const { session, states } = harness(async (n) => (n === 0 ? streamOf(slices(SAMPLE, 64), { end: false }) : streamOf([], { end: false })));
    session.connect();
    await until(() => states.some((state) => state.phase === "reconnecting"), 2000);
    expect(states.find((state) => state.phase === "reconnecting")?.error).toMatch(/no frame/);
    session.close();
  });
});

const move = (seq: number, x: number): PointerMessage => ({ t: "move", seq, ts: 0, x, y: 0, button: "none", buttons: 0, click_count: 0, delta_x: 0, delta_y: 0, modifiers: 0 });
const down = (seq: number): PointerMessage => ({ ...move(seq, 0), t: "down", button: "left", buttons: 1, click_count: 1 });

describe("chunked session input", () => {
  it("posts one batch at a time, merges moves queued behind it and keeps every click in order", async () => {
    const batches: InputMessage[][] = [];
    let release: () => void = () => undefined;
    const first = new Promise<void>((resolve) => (release = resolve));
    const { session } = harness(async () => streamOf([], { end: false }), {
      sendInput: async (messages) => {
        batches.push([...messages]);
        if (batches.length === 1) {
          await first;
        }
        return { ack_seq: last(messages)!.seq };
      },
    });
    session.sendInput(move(1, 0.1));
    session.sendInput(move(2, 0.2));
    session.sendInput(move(3, 0.3));
    session.sendInput(down(4));
    release();
    await until(() => batches.length === 2);
    expect(batches[0]!.map((message) => message.seq)).toEqual([1]);
    expect(batches[1]!.map((message) => message.t)).toEqual(["move", "down"]);
    expect(batches[1]![0]).toMatchObject({ x: 0.3 });
    session.close();
  });

  it("drops a failed batch, says input is down, and recovers on the next success", async () => {
    let fail = true;
    const acks: number[] = [];
    const { session, states } = harness(async () => streamOf([], { end: false }), {
      sendInput: async (messages) => {
        if (fail) {
          throw new Error("offline");
        }
        return { ack_seq: last(messages)!.seq };
      },
    });
    session.onMeta((meta) => meta.t === "ack" && acks.push(meta.ack_seq));
    session.sendInput(down(1));
    await until(() => states.some((state) => state.inputDown === true));
    fail = false;
    session.sendInput(down(2));
    await until(() => acks.length === 1);
    expect(acks).toEqual([2]);
    expect(last(states)?.inputDown).toBe(false);
    session.close();
  });
});

const sized = (seq: number, width: number): ViewportMessage => ({ t: "viewport", seq, ts: 0, width, height: 600, dpr: 2 });

describe("chunked session contract", () => {
  it("ends as refused, without retrying, on 429 and 503", async () => {
    for (const [status, code] of [[429, "stream_limit"], [503, "encoder_unavailable"]] as const) {
      const { session, states, log } = harness(async () => {
        throw new ApiError(`HTTP ${status}`, "http://nas.dadi", "req", status);
      });
      session.connect();
      await until(() => last(states)?.phase === "failed");
      expect(last(states)?.refused).toBe(code);
      expect(states.some((state) => state.phase === "reconnecting")).toBe(false);
      expect(log.opens).toBe(1);
      session.close();
    }
  });

  it("sets the viewport before it opens the stream, and not through the input queue", async () => {
    const posted: InputMessage[][] = [];
    const { session, log } = harness(async () => streamOf([], { end: false }), { sendInput: async (messages) => (posted.push([...messages]), { ack_seq: 1 }), viewportWaitMs: 500 });
    session.connect();
    session.sendInput(sized(1, 1280));
    session.sendInput(sized(2, 1440));
    await until(() => log.opens === 1);
    expect(log.order).toEqual(["viewport", "stream"]);
    expect(log.viewports).toEqual([{ width: 1440, height: 600, dpr: 2 }]);
    expect(posted).toEqual([]);
    session.close();
  });

  it("opens the stream at the server's size when the viewer never reports one", async () => {
    const { session, log } = harness(async () => streamOf([], { end: false }));
    session.connect();
    await until(() => log.opens === 1);
    expect(log.order).toEqual(["stream"]);
    session.close();
  });

  it("sends a viewport change after the stream is open as input", async () => {
    const posted: InputMessage[][] = [];
    const { session, log } = harness(async () => streamOf([], { end: false }), { sendInput: async (messages) => (posted.push([...messages]), { ack_seq: 2 }) });
    session.connect();
    await until(() => log.opens === 1);
    await new Promise((resolve) => setTimeout(resolve, 5));
    session.sendInput(sized(2, 900));
    await until(() => posted.length === 1);
    expect(posted[0]![0]).toMatchObject({ t: "viewport", width: 900 });
    session.close();
  });

  it("turns tab_meta into cursor, frame and acknowledged-input meta", async () => {
    const { session, emitMeta } = harness(async () => streamOf([], { end: false }));
    const heard: string[] = [];
    session.onMeta((meta) => heard.push(meta.t === "frame" ? `frame ${meta.ack_seq} ${meta.scroll_y}` : meta.t === "cursor" ? `cursor ${meta.cursor}` : meta.t));
    session.connect();
    const event = (cursor: string, ack: number): NasWebTabMeta => ({ type: "tab_meta", tab: "t", cursor, scroll_x: 0, scroll_y: 40, scale: 1, viewport: { width: 1, height: 1, dpr: 1 }, ack_seq: ack, frame_seq: ack, server_ts: 0 });
    emitMeta(event("pointer", 3));
    emitMeta(event("pointer", 4));
    emitMeta(event("text", 5));
    expect(heard).toEqual(["cursor pointer", "frame 3 40", "frame 4 40", "cursor text", "frame 5 40"]);
    expect(session.capabilities.cursor).toBe(true);
    session.close();
    emitMeta(event("default", 6));
    expect(heard).toHaveLength(5);
  });

  it("answers a posted batch with the server's ack_seq", async () => {
    const { session } = harness(async () => streamOf([], { end: false }), { sendInput: async () => ({ ack_seq: 9 }) });
    const acks: number[] = [];
    session.onMeta((meta) => meta.t === "ack" && acks.push(meta.ack_seq));
    session.sendInput(down(9));
    await until(() => acks.length === 1);
    expect(acks).toEqual([9]);
    session.close();
  });

  it("shows a frame when the stream goes quiet after it, without waiting for the next delimiter", async () => {
    const lone = Uint8Array.from([...AUD, ...SPS, ...PPS, ...IDR]);
    const { session, log } = harness(async () => streamOf([lone], { end: false }));
    session.connect();
    await until(() => log.decoded.length === 1);
    expect(log.decoded[0]!.key).toBe(true);
    session.close();
  });
});
