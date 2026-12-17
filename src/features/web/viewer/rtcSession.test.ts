import { describe, expect, it } from "vitest";
import { ApiError } from "../../../shared/api/errors";
import type { NasWebRtcAnswer, NasWebRtcOffer } from "../../../types/nas";
import type { H264Config, H264Frame } from "../../agents/h264";
import { HEADER_BYTES } from "./accessUnits";
import type { FrameDecoder } from "./chunkedSession";
import type { InputMessage, MetaMessage, PointerMessage } from "./protocol";
import { createRtcSession, type RtcDeps } from "./rtcSession";
import type { SessionState } from "./session";

class FakeChannel extends EventTarget {
  readyState: "connecting" | "open" = "connecting";
  binaryType = "blob";
  sent: string[] = [];
  constructor(readonly label: string, readonly init: RTCDataChannelInit) {
    super();
  }
  send(data: string): void {
    this.sent.push(data);
  }
  open(): void {
    this.readyState = "open";
    this.dispatchEvent(new Event("open"));
  }
  receive(data: unknown): void {
    this.dispatchEvent(Object.assign(new Event("message"), { data }));
  }
  messages(): Record<string, unknown>[] {
    return this.sent.map((text) => JSON.parse(text) as Record<string, unknown>);
  }
}

class FakePeer extends EventTarget {
  channels: Record<string, FakeChannel> = {};
  iceGatheringState = "complete";
  connectionState = "new";
  localDescription = { sdp: "v=0 local" };
  remote: string | null = null;
  candidates: unknown[] = [];
  closed = false;
  createDataChannel(label: string, init: RTCDataChannelInit): FakeChannel {
    const channel = new FakeChannel(label, init);
    this.channels[label] = channel;
    return channel;
  }
  async createOffer() {
    return { type: "offer", sdp: "v=0 offer" };
  }
  async setLocalDescription() {}
  async setRemoteDescription(description: { sdp: string }) {
    this.remote = description.sdp;
  }
  async addIceCandidate(candidate: unknown) {
    this.candidates.push(candidate);
  }
  close() {
    this.closed = true;
  }
  openAll() {
    Object.values(this.channels).forEach((channel) => channel.open());
  }
}

const ANSWER: NasWebRtcAnswer = {
  session: "r-1",
  path: "datachannel",
  sdp: "v=0\r\na=mid:0\r\n",
  ice: { candidates: ["candidate:1 1 udp 2130706431 100.64.0.1 4000 typ host"] },
  data_channels: [],
  limits: { kbps_max: 2500, fps_max: 30, width_max: 1280 },
};

const START = [0, 0, 0, 1];
const AUD = [...START, 0x09, 0xf0];
const SPS = [...START, 0x67, 0x42, 0xc0, 0x1f, 0xaa];
const PPS = [...START, 0x68, 0xce, 0x3c];
const IDR = [...START, 0x65, 0x88, 0x84, 0x00];

function unit(seq: number, bytes: number[], key: boolean): ArrayBuffer {
  const buffer = new ArrayBuffer(HEADER_BYTES + bytes.length);
  const view = new DataView(buffer);
  view.setUint8(0, 1);
  view.setUint8(1, key ? 1 : 0);
  view.setUint32(2, seq);
  view.setUint32(6, 33);
  view.setUint16(10, 0);
  view.setUint16(12, 1);
  view.setUint32(14, bytes.length);
  new Uint8Array(buffer, HEADER_BYTES).set(bytes);
  return buffer;
}

const until = async (check: () => boolean, ms = 1000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) {
      throw new Error("condition not met");
    }
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
};

const down = (seq: number): PointerMessage => ({ t: "down", seq, ts: 0, x: 0.5, y: 0.5, button: "left", buttons: 1, click_count: 1, delta_x: 0, delta_y: 0, modifiers: 0 });
const move = (seq: number): PointerMessage => ({ ...down(seq), t: "move", button: "none", buttons: 0, click_count: 0 });

function harness(extra: Partial<RtcDeps> = {}, answer: (n: number) => Promise<NasWebRtcAnswer> = async () => ANSWER) {
  const log = { peers: [] as FakePeer[], offers: [] as NasWebRtcOffer[], released: [] as string[], viewports: [] as unknown[], configured: [] as H264Config[], decoded: [] as H264Frame[], order: [] as string[] };
  let now = 0;
  const session = createRtcSession({
    path: "datachannel",
    offer: async (request) => {
      log.order.push("offer");
      log.offers.push(request);
      return answer(log.offers.length - 1);
    },
    release: async (id) => void log.released.push(id),
    setViewport: async (viewport) => {
      log.order.push("viewport");
      log.viewports.push(viewport);
    },
    createPeer: () => {
      const peer = new FakePeer();
      log.peers.push(peer);
      return peer as unknown as RTCPeerConnection;
    },
    createDecoder: (output): FrameDecoder => ({
      configure: (config) => log.configured.push(config),
      decode: (frame) => {
        log.decoded.push(frame);
        output({ image: {} as CanvasImageSource, width: 640, height: 400, close: () => undefined });
      },
      close: () => undefined,
    }),
    createVideo: () => {
      throw new Error("no video element on the datachannel path");
    },
    now: () => (now += 600),
    retryMs: [5, 5],
    viewportWaitMs: 0,
    iceWaitMs: 5,
    openMs: 80,
    stallMs: 200,
    ...extra,
  });
  const states: SessionState[] = [];
  const metas: MetaMessage[] = [];
  session.onState((state) => states.push(state));
  session.onMeta((meta) => metas.push(meta));
  const peer = async (n = 0) => {
    await until(() => log.peers[n]?.channels.meta !== undefined && log.offers.length > n && log.peers[n]!.remote !== null);
    return log.peers[n]!;
  };
  return { session, log, states, metas, peer };
}

describe("rtc session", () => {
  it("offers on the chosen path with the negotiated channels and the viewer's ceilings", async () => {
    const { session, log, peer } = harness({ ceilings: { kbps_max: 4000, fps_max: 60, width_max: 1920 } });
    session.connect();
    const connected = await peer();
    expect(log.offers[0]).toEqual({ sdp: "v=0 local", kbps_max: 4000, fps_max: 60, width_max: 1920, path: "datachannel" });
    expect(Object.fromEntries(Object.entries(connected.channels).map(([label, channel]) => [label, channel.init]))).toEqual({
      input: { negotiated: true, id: 0, ordered: true },
      move: { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 },
      meta: { negotiated: true, id: 2, ordered: true },
      video: { negotiated: true, id: 3, ordered: true, maxRetransmits: 0 },
    });
    expect(connected.channels.video!.binaryType).toBe("arraybuffer");
    expect(connected.remote).toBe(ANSWER.sdp);
    expect(connected.candidates).toEqual([{ candidate: ANSWER.ice.candidates[0], sdpMid: "0" }]);
    session.close();
  });

  it("sets the viewport before the offer", async () => {
    const { session, log, peer } = harness({ viewportWaitMs: 200 });
    session.connect();
    session.sendInput({ t: "viewport", seq: 1, ts: 0, width: 1280, height: 720, dpr: 2 });
    await peer();
    expect(log.order).toEqual(["viewport", "offer"]);
    expect(log.viewports).toEqual([{ width: 1280, height: 720, dpr: 2 }]);
    session.close();
  });

  it("sends nothing until every channel is open, then in order, moves on their own channel", async () => {
    const { session, peer } = harness();
    session.connect();
    session.sendInput(move(1));
    session.sendInput(down(2));
    session.sendInput(move(3));
    const connected = await peer();
    expect(connected.channels.input!.sent).toEqual([]);
    connected.channels.input!.open();
    connected.channels.move!.open();
    connected.channels.meta!.open();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(connected.channels.input!.sent).toEqual([]);
    connected.channels.video!.open();
    await until(() => connected.channels.input!.sent.length > 0);
    expect(connected.channels.input!.messages().map((message) => message.seq)).toEqual([2]);
    expect(connected.channels.move!.messages().map((message) => message.seq)).toEqual([3]);
    session.sendInput(move(4));
    session.sendInput(down(5));
    expect(connected.channels.move!.messages().map((message) => message.seq)).toEqual([3, 4]);
    expect(connected.channels.input!.messages().map((message) => message.seq)).toEqual([2, 5]);
    session.close();
  });

  it("reads meta: ready, cursor, a frame with its ack, and input refusals until a later ack", async () => {
    const { session, peer, metas, states } = harness();
    session.connect();
    const connected = await peer();
    connected.openAll();
    const meta = connected.channels.meta!;
    meta.receive(JSON.stringify({ t: "ready" }));
    meta.receive(JSON.stringify({ t: "cursor", cursor: "text" }));
    meta.receive(JSON.stringify({ t: "frame", seq: 3, ack_seq: 5, scroll_x: 0, scroll_y: 10, scale: 1, viewport: { width: 1, height: 1, dpr: 1 }, server_ts: 9 }));
    expect(metas.map((item) => item.t)).toEqual(["ready", "cursor", "frame"]);
    meta.receive(JSON.stringify({ t: "error", seq: 7, code: "frozen", message: "wake it" }));
    expect(states[states.length - 1]?.inputDown).toBe(true);
    meta.receive(JSON.stringify({ t: "frame", seq: 4, ack_seq: 6, scroll_x: 0, scroll_y: 10, scale: 1, viewport: { width: 1, height: 1, dpr: 1 }, server_ts: 9 }));
    expect(states[states.length - 1]?.inputDown).toBe(true);
    meta.receive(JSON.stringify({ t: "frame", seq: 5, ack_seq: 8, scroll_x: 0, scroll_y: 10, scale: 1, viewport: { width: 1, height: 1, dpr: 1 }, server_ts: 9 }));
    expect(states[states.length - 1]?.inputDown).toBe(false);
    session.close();
  });

  it("decodes each picture as it arrives and goes live on the first", async () => {
    const { session, peer, log, states } = harness();
    const shown: number[] = [];
    session.onFrame(() => shown.push(1));
    session.connect();
    const connected = await peer();
    connected.openAll();
    connected.channels.video!.receive(unit(1, [...AUD, ...SPS, ...PPS, ...IDR], true));
    await until(() => log.decoded.length === 1);
    expect(log.configured).toHaveLength(1);
    expect(log.decoded[0]!.key).toBe(true);
    expect(shown).toHaveLength(1);
    expect(states[states.length - 1]?.phase).toBe("live");
    session.close();
  });

  it("accepts a new SPS mid-stream by configuring again", async () => {
    const { session, peer, log } = harness();
    session.connect();
    const connected = await peer();
    connected.openAll();
    connected.channels.video!.receive(unit(1, [...AUD, ...SPS, ...PPS, ...IDR], true));
    const wider = [...START, 0x67, 0x42, 0xc0, 0x1f, 0xbb];
    connected.channels.video!.receive(unit(2, [...AUD, ...wider, ...PPS, ...IDR], true));
    await until(() => log.decoded.length === 2);
    expect(log.configured).toHaveLength(2);
    session.close();
  });

  it("asks for a keyframe when a picture is lost, at most once per 500 ms", async () => {
    const { session, peer } = harness({ now: () => 1000 });
    session.connect();
    const connected = await peer();
    connected.openAll();
    await new Promise((resolve) => setTimeout(resolve, 10));
    const video = connected.channels.video!;
    video.receive(unit(1, [...AUD, ...SPS, ...PPS, ...IDR], true));
    video.receive(unit(3, [...AUD, 0x41], false));
    expect(connected.channels.input!.messages().filter((message) => message.t === "keyframe")).toHaveLength(1);
    video.receive(unit(4, [...AUD, ...IDR], true));
    video.receive(unit(6, [...AUD, 0x41], false));
    expect(connected.channels.input!.messages().filter((message) => message.t === "keyframe")).toHaveLength(1);
    session.close();
  });

  it("reconnects when Nas closes the session, and releases the one it left", async () => {
    const { session, peer, log, states } = harness();
    session.connect();
    const first = await peer();
    first.openAll();
    first.channels.meta!.receive(JSON.stringify({ t: "closed", reason: "too_slow" }));
    await until(() => log.offers.length === 2);
    expect(states.map((state) => state.phase)).toContain("reconnecting");
    expect(log.released).toContain("r-1");
    expect(first.closed).toBe(true);
    session.close();
  });

  it("ends as refused on 429 without retrying", async () => {
    const { session, states, log } = harness({}, async () => {
      throw new ApiError("HTTP 429", "http://nas.dadi", "req", 429);
    });
    session.connect();
    await until(() => states[states.length - 1]?.phase === "failed");
    expect(states[states.length - 1]?.refused).toBe("stream_limit");
    expect(log.offers).toHaveLength(1);
    session.close();
  });

  it("fails an attempt whose channels never open, and tells Nas to drop the session", async () => {
    const { session, states, log } = harness({ retryMs: [] });
    session.connect();
    await until(() => states[states.length - 1]?.phase === "failed", 2000);
    expect(states[states.length - 1]?.error).toMatch(/did not open/);
    expect(log.released).toEqual(["r-1"]);
  });

  it("releases the session when closed", async () => {
    const { session, peer, log } = harness();
    session.connect();
    const connected = await peer();
    connected.openAll();
    session.close();
    await until(() => log.released.length === 1);
    expect(connected.closed).toBe(true);
  });

  it("sends a viewport change that came after the offer once the channels open", async () => {
    const { session, peer } = harness();
    session.connect();
    const connected = await peer();
    const size: InputMessage = { t: "viewport", seq: 9, ts: 0, width: 900, height: 500, dpr: 1 };
    session.sendInput(size);
    connected.openAll();
    await until(() => connected.channels.input!.sent.length === 1);
    expect(connected.channels.input!.messages()[0]).toMatchObject({ t: "viewport", width: 900 });
    session.close();
  });
});
