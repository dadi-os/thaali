import { describe, expect, it } from "vitest";
import { measureSession } from "./latencyRun";
import type { Session, SessionFrame, SessionState } from "./session";
import type { InputMessage, MetaMessage } from "./protocol";

/** A session that answers each timed input `delay` ms later with an ack and a frame; `silent` never does. */
function fake(delay: number, { silent = false }: { silent?: boolean } = {}): Session & { sent: InputMessage[]; closed: boolean } {
  const frames = new Set<(frame: SessionFrame) => void>();
  const metas = new Set<(meta: MetaMessage) => void>();
  const states = new Set<(state: SessionState) => void>();
  const session = {
    sent: [] as InputMessage[],
    closed: false,
    capabilities: { cursor: true, scrollBleed: 0 },
    connect() {
      setTimeout(() => states.forEach((listener) => listener({ phase: "live" })), 1);
    },
    sendInput(message: InputMessage) {
      session.sent.push(message);
      if (silent || (message.t !== "down" && message.t !== "up")) {
        return;
      }
      setTimeout(() => {
        metas.forEach((listener) => listener({ t: "ack", ack_seq: message.seq }));
        frames.forEach((listener) => listener({ image: {} as CanvasImageSource, width: 1, height: 1, at: 0, release: () => undefined }));
      }, delay);
    },
    onFrame: (listener: (frame: SessionFrame) => void) => (frames.add(listener), () => frames.delete(listener)),
    onMeta: (listener: (meta: MetaMessage) => void) => (metas.add(listener), () => metas.delete(listener)),
    onState: (listener: (state: SessionState) => void) => (states.add(listener), () => states.delete(listener)),
    retry: () => undefined,
    close() {
      session.closed = true;
    },
  };
  return session;
}

const options = { clicks: 4, gapMs: 5, timeoutMs: 400, viewport: { width: 800, height: 600, dpr: 1 }, now: () => performance.now(), sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)) };

describe("measureSession", () => {
  it("measures each press and release through the ack and the next picture, then closes the session", async () => {
    const session = fake(15);
    const run = await measureSession(session, options);
    expect(run.count).toBe(8);
    expect(run.lost).toBe(0);
    expect(run.p50).toBeGreaterThanOrEqual(10);
    expect(run.p95).toBeLessThan(200);
    expect(session.sent[0]).toMatchObject({ t: "viewport", width: 800 });
    expect(session.closed).toBe(true);
  });

  it("counts clicks that never reach a picture as lost", async () => {
    const run = await measureSession(fake(0, { silent: true }), { ...options, timeoutMs: 60 });
    expect(run.count).toBe(0);
    expect(run.lost).toBe(8);
  });

  it("rejects when the session never goes live, and still closes it", async () => {
    const session = fake(0);
    session.connect = () => undefined;
    await expect(measureSession(session, { ...options, timeoutMs: 30 })).rejects.toThrow(/did not go live/);
    expect(session.closed).toBe(true);
  });
});
