import { installFillSource, type FillSource } from "../features/web/viewer/fill";
import type { InputMessage, MetaMessage } from "../features/web/viewer/protocol";
import { installSessionFactory, type Session, type SessionFrame, type SessionState } from "../features/web/viewer/session";
import type { NasWebFillItem, NasWebFillOffer } from "../types/nas";
import { ago, DAY, HOUR } from "./fixtures/time";
import { paintPage, type MockPageState } from "./mockPage";

/** What a visual flow or a person at the console can change about every mock session. */
export type MockControls = {
  /** Milliseconds from an input arriving to its frame, as the network and the encoder would make it. */
  latency: number;
  /** Starts the next phase of every open session ("reconnecting" then back, or "failed"). */
  drop: (phase: "reconnecting" | "failed" | "inputDown") => void;
  /** Brings every dropped session back. */
  restore: () => void;
  /** Where the mock page's sign-in field is, in the page's px, for a flow to focus. */
  field: () => { x: number; y: number; width: number; height: number };
};

declare global {
  interface Window {
    __mock?: MockControls;
  }
}

const FRAME_MS = 33;

type Open = { setState: (state: SessionState) => void };
const open = new Set<Open>();
const size = { width: 960, height: 600 };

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
    capabilities: { cursor: true, scrollBleed: 0 },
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
      if (message.t === "viewport") {
        size.width = Math.max(320, Math.round(message.width));
        size.height = Math.max(240, Math.round(message.height));
        canvas.width = size.width;
        canvas.height = size.height;
      }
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

const LOGIN: NasWebFillItem = { id: "i-northwind", name: "Northwind careers", username: "ankur@example.com", folder: "Applications", type: "login", match: "exact", last_used: { at: ago(2 * HOUR), by: "browser-helper:application-manager", how: "autofill" } };
const LOGIN_OLD: NasWebFillItem = { id: "i-northwind-2", name: "Northwind (old)", username: "ankur.d@example.com", folder: "Applications", type: "login", match: "exact", last_used: { at: ago(9 * DAY), by: "thaali", how: "autofill" } };
const CARD: NasWebFillItem = { id: "i-visa", name: "Visa", type: "card", match: "other", hint: "Visa ending 4242" };

/** The mock vault answers by the form's name: `single` has one login for the domain, `none` has nothing, a payment field has a card, and any other form has two logins. */
function fillSource(): FillSource {
  return {
    async offer(focus) {
      const items = focus.kind === "payment" ? [CARD] : focus.form === "single" ? [LOGIN] : focus.form === "none" ? [] : [LOGIN, LOGIN_OLD, CARD];
      return { offer: "offer-1", items } satisfies NasWebFillOffer;
    },
    async fill() {
      await new Promise((resolve) => setTimeout(resolve, 200));
    },
  };
}

/** Puts the mock session, the mock fill source and the console controls where the real ones go; called once by the fixtures at start. */
export function installMockSessions(): void {
  installSessionFactory(createMockSession);
  installFillSource(fillSource());
  window.__mock = {
    latency: 40,
    drop: (phase) => open.forEach((session) => session.setState(phase === "inputDown" ? { phase: "live", inputDown: true } : { phase, error: phase === "failed" ? "the stream ended" : "the connection dropped" })),
    field: () => ({ x: size.width - 340, y: 100, width: 300, height: 44 }),
    restore: () => open.forEach((session) => session.setState({ phase: "live" })),
  };
}
