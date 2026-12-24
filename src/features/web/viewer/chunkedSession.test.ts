import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../../shared/api/errors";
import type { H264Config, H264Frame } from "../../agents/h264";
import type { NasWebTabMeta } from "../../../types/nas";
import type { InputMessage, PointerMessage } from "./protocol";
import { H264Splitter } from "../../agents/h264";
import { createChunkedSession, type ChunkedDeps, type DecodedFrame, type FrameDecoder } from "./chunkedSession";
import type { SessionState } from "./session";

const START = [0, 0, 0, 1];
const nal = (...bytes: number[]) => [...START, ...bytes];
const AUD = nal(0x09, 0xf0);
const SPS = nal(0x67, 0x42, 0xc0, 0x1f, 0xaa);
const PPS = nal(0x68, 0xce, 0x3c);
const IDR = nal(0x65, 0x88, 0x84, 0x00);
const P = nal(0x41, 0x9a, 0x02);

/** A synthetic Annex B sample as Nas sends it: parameter sets and a keyframe, then a delta frame, each ended by its delimiter. */
const SAMPLE = Uint8Array.from([...SPS, ...PPS, ...IDR, ...AUD, ...P, ...AUD]);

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
  const log = { configured: [] as H264Config[], decoded: [] as H264Frame[], opens: 0, order: [] as string[] };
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
    onTabMeta: (listener) => {
      metaListeners.add(listener);
      return () => metaListeners.delete(listener);
    },
    createDecoder: (output) => decoder(output),
    now: () => 0,
    retryMs: [5, 5],
    stallMs: 60,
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

  it("opens the stream at once: there is no viewport to set first", async () => {
    const { session, log } = harness(async () => streamOf([], { end: false }));
    session.connect();
    await until(() => log.opens === 1);
    expect(log.order).toEqual(["stream"]);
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

  it("never decodes a frame whose delimiter has not arrived, however long the network pauses", async () => {
    const whole = Uint8Array.from([...SPS, ...PPS, ...IDR, ...AUD]);
    const cut = Uint8Array.from(P);
    const { session, log } = harness(async () => streamOf([whole, cut], { end: false }), { stallMs: 1000 });
    session.connect();
    await until(() => log.decoded.length === 1);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(log.decoded).toHaveLength(1);
    session.close();
  });

  it("aborts the response when the decoder fails, before it reconnects", async () => {
    const signals: AbortSignal[] = [];
    const previousAbortedAtOpen: boolean[] = [];
    const { session, log } = harness(
      async () => (signal) => {
        previousAbortedAtOpen.push(signals.every((earlier) => earlier.aborted));
        signals.push(signal);
        return streamOf([SAMPLE], { end: false })(signal);
      },
      {
        createDecoder: (_output, error) => ({
          configure: () => undefined,
          decode: () => error(new Error("decoder failed: Decoding error.")),
          close: () => undefined,
        }),
      },
    );
    session.connect();
    await until(() => log.opens >= 2);
    expect(previousAbortedAtOpen).toEqual([true, true]);
    session.close();
  });
});

describe("chunked session on a synthetic box tab stream", () => {
  it("decodes whole frames however long the network holds back part of a frame", async () => {
    // The synthetic fixture has a delimiter in front of each frame; Nas sends it after.
    const leading = new Uint8Array(readFileSync(new URL("./fixtures/box-tab.h264", import.meta.url)));
    const marks = [...Buffer.from(leading).entries()].filter(([i]) => leading[i] === 0 && leading[i + 1] === 0 && leading[i + 2] === 1 && (leading[i + 3]! & 0x1f) === 9).map(([i]) => i);
    const parts = marks.map((at, n) => leading.slice(at + 3 + 2, marks[n + 1] ?? leading.length));
    const bytes = Uint8Array.from(parts.flatMap((part) => [...part, ...AUD]));
    const reference = new H264Splitter();
    const expected = reference.push(bytes).flatMap((event) => (event.kind === "frame" ? [event.frame.data.length] : []));
    expect(expected).toHaveLength(3);
    // Seen live: a 97 KB keyframe arriving over 440 ms with a 156 ms hole in it. Hold back more than the old 200 ms guess, in the keyframe and in a delta.
    const idr = Buffer.from(bytes).indexOf(Buffer.from([0, 0, 1, 0x65]));
    const delta = Buffer.from(bytes).lastIndexOf(Buffer.from([0, 0, 1, 0x41]));
    const cuts = [idr + 2000, delta + 1000, bytes.length];
    expect(idr > 0 && delta > idr + 2000).toBe(true);
    const stream = (signal: AbortSignal): ReadableStream<Uint8Array> =>
      new ReadableStream({
        async start(controller) {
          signal.addEventListener("abort", () => controller.error(new DOMException("aborted", "AbortError")));
          let from = 0;
          for (const to of cuts) {
            controller.enqueue(bytes.slice(from, to));
            from = to;
            await new Promise((resolve) => setTimeout(resolve, 300));
          }
        },
      });
    const { session, log, states } = harness(async () => stream, { stallMs: 2000 });
    session.connect();
    await until(() => log.decoded.length === 3, 3000);
    expect(log.decoded.map((frame) => frame.data.length)).toEqual(expected);
    expect(states.some((state) => state.phase === "reconnecting")).toBe(false);
    session.close();
  });
});
