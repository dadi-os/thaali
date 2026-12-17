import { nas } from "../../../shared/api";
import { subscribeTabMeta } from "../data/tabMeta";
import { createChunkedSession, createWebCodecsDecoder } from "./chunkedSession";
import { createRtcSession } from "./rtcSession";
import { installedSessionFactory, type Session } from "./session";

/** Which transport carries a tab's picture: the chunked stream, or a WebRTC session asking for the `video` track or the `datachannel` path. */
export type WebTransportChoice = "chunked" | "rtc-video" | "rtc-datachannel";

/** Where the choice is kept: the chunked stream stays the default until measurement against the box says another transport is better. */
export const WEB_TRANSPORT_KEY = "thaali.webTransport";

/** The transport this window uses, from {@link WEB_TRANSPORT_KEY}. */
export function webTransportChoice(): WebTransportChoice {
  const stored = localStorage.getItem(WEB_TRANSPORT_KEY);
  return stored === "rtc-video" || stored === "rtc-datachannel" ? stored : "chunked";
}

/** A video element for the `video` path: muted (so it may play unasked), inline, and out of sight but still laid out. */
function createHiddenVideo(): HTMLVideoElement {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.autoplay = true;
  video.setAttribute("aria-hidden", "true");
  Object.assign(video.style, { position: "fixed", left: "0", top: "0", width: "2px", height: "2px", opacity: "0", pointerEvents: "none" });
  return video;
}

/** Opens a tab's session on the transport `choice` over the contract's endpoints. */
export function openTransport(tab: string, choice: WebTransportChoice): Session {
  if (choice !== "chunked") {
    return createRtcSession({
      path: choice === "rtc-video" ? "video" : "datachannel",
      offer: (request) => nas.web.rtcOffer(tab, request),
      release: (session) => nas.web.rtcRelease(tab, session),
      setViewport: (viewport) => nas.web.setViewport(tab, viewport),
      createPeer: () => new RTCPeerConnection(),
      createDecoder: createWebCodecsDecoder,
      createVideo: createHiddenVideo,
      now: () => performance.now(),
    });
  }
  return createChunkedSession({
    openStream: (signal) => nas.web.openStream(tab, signal),
    sendInput: (messages) => nas.web.sendInput(tab, messages),
    setViewport: (viewport) => nas.web.setViewport(tab, viewport),
    onTabMeta: (listener) => subscribeTabMeta(tab, listener),
    createDecoder: createWebCodecsDecoder,
    now: () => performance.now(),
  });
}

/** Opens the live view of a tab: the installed factory's (the dev fixtures put a mock there), else the transport this window chose. */
export function openSession(tab: string): Session {
  return installedSessionFactory()?.(tab) ?? openTransport(tab, webTransportChoice());
}
