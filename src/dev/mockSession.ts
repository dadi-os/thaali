import type { InputMessage, MetaMessage } from "../features/web/viewer/protocol";
import { installSessionFactory, type Session, type SessionFrame, type SessionState } from "../features/web/viewer/session";
import { paintPage, type MockPageState } from "./mockPage";

/** What a visual flow or a person at the console can change about every mock session. */
export type MockControls = {
  /** Milliseconds from an input arriving to its frame, as the network and the encoder would make it. */
  latency: number;
  /** Starts the next phase of every open session ("reconnecting" then back, or "failed"). */
  drop: (phase: "reconnecting" | "failed" | "inputDown") => void;
  /** Brings every dropped session back. */
  restore: () => void;
};

declare global {
  interface Window {
    __mock?: MockControls;
  }
}

const FRAME_MS = 33;

type Open = { setState: (state: SessionState) => void };
const open = new Set<Open>();
/** Every tab is rendered at the browser-wide default, as Nas does. */
const size = { width: 1920, height: 1080 };

/** A session that paints the dev mock page and answers input after `window.__mock.latency`. */
export function createMockSession(tab: string): Session {
  const frames = new Set<(frame: SessionFrame) => void>();
  const metas = new Set<(meta: MetaMessage) => void>();
  const states = new Set<(state: SessionState) => void>();
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const state: MockPageState = { title: tab, clicks: [], typed: "", scroll: 0, hover: false };
  let timer: ReturnType<typeof setInterval> | null = null;
  let frame = 0;
  let acked = 0;
  let phase: SessionState = { phase: "connecting" };
  const pending = new Set<ReturnType<typeof setTimeout>>();
  const setState = (next: SessionState) => {
    phase = next;
    states.forEach((listener) => listener(next));
  };
  const draw = () => {
    const context = canvas.getContext("2d");
    if (context === null || phase.phase === "failed" || phase.phase === "reconnecting") {
      return;
    }
    state.clicks = state.clicks.map((click) => ({ ...click, age: click.age + FRAME_MS })).filter((click) => click.age < 400);
    paintPage(context, canvas.width, canvas.height, state);
    frame += 1;
    const at = performance.now();
    frames.forEach((listener) => listener({ image: canvas, width: canvas.width, height: canvas.height, at, release: () => undefined }));
    metas.forEach((listener) => listener({ t: "frame", seq: frame, ack_seq: acked, scroll_x: 0, scroll_y: state.scroll, scale: 1, viewport: { width: canvas.width, height: canvas.height, dpr: 1 }, server_ts: Date.now() }));
  };
  const apply = (message: InputMessage) => {
    if (message.t === "down") {
      state.clicks.push({ x: message.x, y: message.y, age: 0 });
    } else if (message.t === "move") {
      const over = message.y > 0.35 && message.y < 0.42 && message.x < 0.2;
      if (over !== state.hover) {
        state.hover = over;
        metas.forEach((listener) => listener({ t: "cursor", cursor: over ? "pointer" : "default" }));
      }
    } else if (message.t === "wheel") {
      state.scroll = Math.max(0, Math.min(400, state.scroll + message.delta_y));
    } else if (message.t === "key_down" && message.text !== "") {
      state.typed += message.text;
    } else if (message.t === "text") {
      state.typed += message.text;
    }
  };
  const controls: Open = { setState };
  return {
    capabilities: { cursor: true },
    connect() {
      open.add(controls);
      const connected = setTimeout(() => {
        setState({ phase: "live" });
        metas.forEach((listener) => listener({ t: "ready" }));
        timer = setInterval(draw, FRAME_MS);
      }, 250);
      pending.add(connected);
    },
    sendInput(message) {
      if (phase.inputDown === true || phase.phase !== "live") {
        return;
      }
      const wait = window.__mock?.latency ?? 40;
      const answered = setTimeout(() => {
        pending.delete(answered);
        apply(message);
        acked = Math.max(acked, message.seq);
      }, wait);
      pending.add(answered);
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
      listener(phase);
      return () => states.delete(listener);
    },
    retry() {
      setState({ phase: "live" });
    },
    close() {
      if (timer !== null) {
        clearInterval(timer);
      }
      pending.forEach(clearTimeout);
      open.delete(controls);
      frames.clear();
      metas.clear();
      states.clear();
    },
  };
}

/** Puts the mock session and the console controls where the real ones go; called once by the fixtures at start. */
export function installMockSessions(): void {
  installSessionFactory(createMockSession);
  window.__mock = {
    latency: 40,
    drop: (phase) => open.forEach((session) => session.setState(phase === "inputDown" ? { phase: "live", inputDown: true } : { phase, error: phase === "failed" ? "the stream ended" : "the connection dropped" })),
    restore: () => open.forEach((session) => session.setState({ phase: "live" })),
  };
}
