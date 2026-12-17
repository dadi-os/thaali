import { logLine } from "../../../shared/lib/log";
import { H264Splitter } from "../../agents/h264";
import type { NasWebRtcAnswer, NasWebRtcOffer, NasWebRtcPath } from "../../../types/nas";
import { createAssembler } from "./accessUnits";
import type { FrameDecoder } from "./chunkedSession";
import type { InputMessage, MetaMessage, Viewport } from "./protocol";
import type { Session, SessionFrame, SessionState } from "./session";
import { RETRY_MS, runAttempts } from "./sessionRun";
import { createViewportGate, VIEWPORT_WAIT_MS } from "./viewportGate";

/** Longest the offer waits for the browser to finish gathering its candidates (the server takes no trickle). */
export const ICE_WAIT_MS = 2_000;

/** Longest the negotiated channels may take to open once the answer is applied. */
export const OPEN_MS = 10_000;

/** Longest wait for a picture before a connected session counts as stalled. */
export const STALL_MS = 6_000;

/** Least time between two keyframe requests the viewer sends. */
export const KEYFRAME_GAP_MS = 500;

/** What the viewer's webview can do for WebRTC video, read once and logged: whether the receiver takes codec preferences and whether it has a playout delay control. */
export type RtcFeatures = { codecPreferences: boolean; h264: boolean; jitterBufferTarget: boolean; playoutDelayHint: boolean; frameCallback: boolean; webCodecs: boolean };

/** Reads what this webview offers; `video` is an element made for the check. */
export function detectRtcFeatures(video: HTMLVideoElement | null): RtcFeatures {
  const receiver = typeof RTCRtpReceiver === "undefined" ? undefined : RTCRtpReceiver;
  const capabilities = receiver?.getCapabilities?.("video")?.codecs ?? [];
  return {
    codecPreferences: typeof RTCRtpTransceiver !== "undefined" && "setCodecPreferences" in RTCRtpTransceiver.prototype,
    h264: capabilities.some((codec) => codec.mimeType.toLowerCase() === "video/h264"),
    jitterBufferTarget: receiver !== undefined && "jitterBufferTarget" in receiver.prototype,
    playoutDelayHint: receiver !== undefined && "playoutDelayHint" in receiver.prototype,
    frameCallback: video !== null && "requestVideoFrameCallback" in video,
    webCodecs: typeof VideoDecoder !== "undefined",
  };
}

/** What a WebRTC session needs of Nas, the webview and the clock. */
export type RtcDeps = {
  /** Which carrier to ask for; it is requested per offer, so it can follow measurement. */
  path: NasWebRtcPath;
  offer: (request: NasWebRtcOffer) => Promise<NasWebRtcAnswer>;
  release: (session: string) => Promise<void>;
  /** `PUT .../viewport`, so the encoder starts at the viewer's size. */
  setViewport: (viewport: Viewport) => Promise<void>;
  createPeer: () => RTCPeerConnection;
  /** Decodes the `datachannel` path's pictures. */
  createDecoder: (output: (frame: { image: CanvasImageSource; width: number; height: number; close: () => void }) => void, error: (error: Error) => void) => FrameDecoder;
  /** The element the `video` path plays into; the session adds it to the page (a detached element may not play) and removes it after. */
  createVideo: () => HTMLVideoElement;
  now: () => number;
  ceilings?: Pick<NasWebRtcOffer, "kbps_max" | "fps_max" | "width_max">;
  retryMs?: readonly number[];
  iceWaitMs?: number;
  openMs?: number;
  stallMs?: number;
  viewportWaitMs?: number;
};

type Channels = { input: RTCDataChannel; move: RTCDataChannel; meta: RTCDataChannel; video: RTCDataChannel | null };

/** The mid of the first media or application section of `sdp`, which the server's candidates belong to. */
function firstMid(sdp: string): string {
  return /^a=mid:(\S+)/m.exec(sdp)?.[1] ?? "0";
}

/** Resolves when `peer` has gathered its candidates, or after `ms`. */
function gathered(peer: RTCPeerConnection, ms: number): Promise<void> {
  if (peer.iceGatheringState === "complete") {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      peer.removeEventListener("icegatheringstatechange", check);
      resolve();
    };
    const check = () => {
      if (peer.iceGatheringState === "complete") {
        done();
      }
    };
    const timer = setTimeout(done, ms);
    peer.addEventListener("icegatheringstatechange", check);
  });
}

/** Resolves once `channel` is open, rejects after `ms`. */
function opened(channel: RTCDataChannel, ms: number): Promise<void> {
  if (channel.readyState === "open") {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`the ${channel.label} channel did not open`)), ms);
    channel.addEventListener("open", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/**
 * The tab's live view over WebRTC (contract Phase 5), behind the same {@link Session} as the chunked stream. One offer per connection asks for the `video` path (a recvonly H.264
 * track played into a video element and drawn from its frame callback) or the `datachannel` path (length-prefixed access units decoded with WebCodecs and drawn at once). The `input`,
 * `move` and `meta` channels, and `video` for the second path, are created negotiated at ids 0 to 3, and nothing is sent until they open. Input leaves on `input` (`move` for moves) with the
 * pipe's one `seq` counter; `meta` brings the cursor, the scroll and `ack_seq` ahead of each picture. A drop reconnects on the shared backoff; a 429 or 503 on the offer ends the session as refused.
 */
export function createRtcSession(deps: RtcDeps): Session {
  const retryMs = deps.retryMs ?? RETRY_MS;
  const stallMs = deps.stallMs ?? STALL_MS;
  const frames = new Set<(frame: SessionFrame) => void>();
  const metas = new Set<(meta: MetaMessage) => void>();
  const states = new Set<(state: SessionState) => void>();
  const gate = createViewportGate(deps.viewportWaitMs ?? VIEWPORT_WAIT_MS);
  let state: SessionState = { phase: "connecting" };
  let closed = new AbortController();
  let running = false;
  let channels: Channels | null = null;
  let before: InputMessage[] = [];
  let heldMove: InputMessage | null = null;
  let lastKeyRequest = -Infinity;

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

  const send = (channel: RTCDataChannel, message: unknown): void => {
    try {
      channel.send(JSON.stringify(message));
    } catch (error) {
      logLine("warn", `tab rtc send failed: ${error instanceof Error ? error.message : String(error)}`, "web_rtc_send_failed");
    }
  };

  const requestKeyframe = (): void => {
    const now = deps.now();
    if (channels !== null && channels.input.readyState === "open" && now - lastKeyRequest >= KEYFRAME_GAP_MS) {
      lastKeyRequest = now;
      send(channels.input, { t: "keyframe" });
    }
  };

  async function attempt(signal: AbortSignal, delivered: () => void): Promise<void> {
    const peer = deps.createPeer();
    const connection = new AbortController();
    const stop = () => connection.abort();
    signal.addEventListener("abort", stop);
    let session: string | null = null;
    let video: HTMLVideoElement | null = null;
    let decoder: FrameDecoder | null = null;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    let fail: (error: Error) => void = () => undefined;
    const ended = new Promise<never>((_resolve, reject) => {
      fail = reject;
    });
    ended.catch(() => undefined);
    const arm = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => fail(new Error(`no picture for ${stallMs / 1000}s`)), stallMs);
    };
    const show = (image: CanvasImageSource, width: number, height: number, release: () => void): void => {
      arm();
      delivered();
      if (state.phase !== "live") {
        setState({ phase: "live", inputDown: state.inputDown });
      }
      const shown: SessionFrame = { image, width, height, at: deps.now(), release };
      for (const listener of frames) {
        listener(shown);
      }
      shown.release();
    };
    try {
      await gate.known(connection.signal);
      const sized = gate.latest;
      if (sized !== null) {
        await deps.setViewport({ width: sized.width, height: sized.height, dpr: sized.dpr });
      }
      const input = peer.createDataChannel("input", { negotiated: true, id: 0, ordered: true });
      const move = peer.createDataChannel("move", { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 });
      const meta = peer.createDataChannel("meta", { negotiated: true, id: 2, ordered: true });
      const picture = deps.path === "datachannel" ? peer.createDataChannel("video", { negotiated: true, id: 3, ordered: true, maxRetransmits: 0 }) : null;
      if (picture !== null) {
        picture.binaryType = "arraybuffer";
      } else {
        video = deps.createVideo();
        document.body.append(video);
        const features = detectRtcFeatures(video);
        logLine("info", `webrtc video: ${JSON.stringify(features)}`, "web_rtc_features");
        const transceiver = peer.addTransceiver("video", { direction: "recvonly" });
        const h264 = (RTCRtpReceiver.getCapabilities("video")?.codecs ?? []).filter((codec) => codec.mimeType.toLowerCase() === "video/h264" && /packetization-mode=1/.test(codec.sdpFmtpLine ?? "") && /profile-level-id=42e01f/.test(codec.sdpFmtpLine ?? ""));
        if (h264.length > 0 && features.codecPreferences) {
          transceiver.setCodecPreferences(h264);
        }
        const receiver = transceiver.receiver as RTCRtpReceiver & { jitterBufferTarget?: number | null; playoutDelayHint?: number | null };
        if (features.jitterBufferTarget) {
          receiver.jitterBufferTarget = 0;
        }
        if (features.playoutDelayHint) {
          receiver.playoutDelayHint = 0;
        }
        peer.addEventListener("track", (event) => {
          if (video !== null && event.streams[0] !== undefined) {
            video.srcObject = event.streams[0];
            void video.play();
          }
        });
        const element = video;
        const draw = () => {
          if (element.videoWidth > 0) {
            show(element, element.videoWidth, element.videoHeight, () => undefined);
          }
        };
        if ("requestVideoFrameCallback" in element) {
          const next = () => {
            if (!connection.signal.aborted) {
              element.requestVideoFrameCallback(() => {
                draw();
                next();
              });
            }
          };
          next();
        } else {
          const next = () => {
            if (!connection.signal.aborted) {
              draw();
              requestAnimationFrame(next);
            }
          };
          next();
        }
      }
      peer.addEventListener("connectionstatechange", () => {
        if (peer.connectionState === "failed" || peer.connectionState === "closed") {
          fail(new Error("the connection dropped"));
        }
      });

      let acked = 0;
      let refusedSeq = -1;
      const pieces = createAssembler();
      const splitter = new H264Splitter();
      if (picture !== null) {
        decoder = deps.createDecoder(
          (frame) => show(frame.image, frame.width, frame.height, frame.close),
          (error) => fail(error),
        );
        picture.addEventListener("message", (event: MessageEvent<ArrayBuffer>) => {
          const result = pieces.push(event.data);
          if (result.lost) {
            requestKeyframe();
          }
          if (result.picture !== null) {
            for (const unit of [...splitter.push(result.picture.data), ...splitter.flush()]) {
              if (unit.kind === "config") {
                decoder?.configure(unit.config);
              } else {
                decoder?.decode(unit.frame, result.picture.tsMs * 1000);
              }
            }
          }
        });
      }
      meta.addEventListener("message", (event: MessageEvent<string>) => {
        let message: { t: string } & Record<string, unknown>;
        try {
          message = JSON.parse(event.data);
        } catch {
          return;
        }
        switch (message.t) {
          case "ready":
            tell({ t: "ready" });
            break;
          case "cursor":
            tell({ t: "cursor", cursor: String(message.cursor) });
            break;
          case "frame": {
            const frame = message as unknown as Extract<MetaMessage, { t: "frame" }>;
            acked = frame.ack_seq;
            tell(frame);
            if (state.inputDown === true && acked > refusedSeq) {
              setState({ ...state, inputDown: false });
            }
            break;
          }
          case "error":
            refusedSeq = Number(message.seq);
            logLine("warn", `tab rtc input refused: ${String(message.code)}: ${String(message.message)}`, "web_rtc_input_refused");
            setState({ ...state, inputDown: true });
            break;
          case "closed":
            fail(new Error(`Nas ended the session: ${String(message.reason)}${message.message === undefined ? "" : ` (${String(message.message)})`}`));
            break;
        }
      });

      await gathered(peer, deps.iceWaitMs ?? ICE_WAIT_MS);
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      await gathered(peer, deps.iceWaitMs ?? ICE_WAIT_MS);
      const local = peer.localDescription?.sdp ?? offer.sdp ?? "";
      const answer = await deps.offer({ sdp: local, ...deps.ceilings, path: deps.path, ...(deps.path === "video" ? { codecs: ["H264"] } : {}) });
      session = answer.session;
      await peer.setRemoteDescription({ type: "answer", sdp: answer.sdp });
      const mid = firstMid(answer.sdp);
      for (const candidate of answer.ice.candidates) {
        await peer.addIceCandidate({ candidate, sdpMid: mid }).catch((error: unknown) => logLine("warn", `tab rtc candidate refused: ${error instanceof Error ? error.message : String(error)}`, "web_rtc_candidate"));
      }
      arm();
      await Promise.race([Promise.all([input, move, meta, ...(picture === null ? [] : [picture])].map((channel) => opened(channel, deps.openMs ?? OPEN_MS))), ended]);
      channels = { input, move, meta, video: picture };
      const waiting = before;
      before = [];
      for (const message of waiting) {
        send(message.t === "move" ? move : input, message);
      }
      if (heldMove !== null) {
        send(move, heldMove);
        heldMove = null;
      }
      if (gate.latest !== null && gate.latest !== sized) {
        send(input, gate.latest);
      }
      await Promise.race([ended, new Promise<void>((resolve) => connection.signal.addEventListener("abort", () => resolve()))]);
    } finally {
      channels = null;
      clearTimeout(watchdog);
      signal.removeEventListener("abort", stop);
      connection.abort();
      decoder?.close();
      if (video !== null) {
        video.srcObject = null;
        video.remove();
      }
      peer.close();
      if (session !== null) {
        deps.release(session).catch((error: unknown) => logLine("warn", `tab rtc release failed: ${error instanceof Error ? error.message : String(error)}`, "web_rtc_release_failed"));
      }
    }
  }

  async function run(): Promise<void> {
    running = true;
    await runAttempts({ signal: closed.signal, retryMs, attempt: (delivered) => attempt(closed.signal, delivered), state: () => state, setState, transport: "rtc" });
  }

  return {
    capabilities: { cursor: true, scrollBleed: 0 },
    connect() {
      if (!running) {
        void run();
      }
    },
    sendInput(message) {
      if (message.t === "viewport") {
        gate.set(message);
        if (channels === null) {
          return;
        }
      }
      if (channels === null) {
        if (message.t === "move") {
          heldMove = message;
        } else if (before.length < 256) {
          before.push(message);
        }
        return;
      }
      send(message.t === "move" ? channels.move : channels.input, message);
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
      before = [];
      heldMove = null;
      frames.clear();
      metas.clear();
      states.clear();
    },
  };
}
