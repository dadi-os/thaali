import { createInputPipe } from "./inputPipe";
import { createLatencyTracker, type LatencySummary } from "./latency";
import type { Session } from "./session";

/** How a run clicks and how long it waits. */
export type LatencyRunOptions = {
  /** Clicks to make; each is a press and a release 20 ms later. */
  clicks: number;
  /** Time between clicks. */
  gapMs: number;
  /** Longest wait for the session to go live, and again for the last click's picture. */
  timeoutMs: number;
  /** The size the page is asked to be, sent before the session connects. */
  viewport: { width: number; height: number; dpr: number };
  now: () => number;
  sleep: (ms: number) => Promise<void>;
};

/** What a run measured: the click-to-photon summary, and how many clicks never saw their picture. */
export type LatencyRun = LatencySummary & { lost: number };

/**
 * Measures click-to-photon on one session the way the viewer does: the pipe stamps each press and release, the server's `ack_seq` (a `frame` meta, or a POST's answer) names how far input was
 * applied, and the next picture drawn completes the stamps. The page under the session has to repaint on a press, or nothing is ever shown for a click and every click counts as lost.
 * Connects the session, runs, and closes it.
 */
export async function measureSession(session: Session, options: LatencyRunOptions): Promise<LatencyRun> {
  const tracker = createLatencyTracker();
  const pipe = createInputPipe({
    send: (message) => session.sendInput(message),
    now: options.now,
    schedule: (flush) => setTimeout(flush, 0) as unknown as number,
    cancel: (handle) => clearTimeout(handle),
    onStamp: (message) => tracker.stamp(message, options.now()),
  });
  const offMeta = session.onMeta((meta) => {
    if (meta.t === "frame" || meta.t === "ack") {
      tracker.ack(meta.ack_seq);
    }
  });
  const offFrame = session.onFrame(() => {
    tracker.shown(options.now());
  });
  try {
    pipe.discrete({ t: "viewport", ...options.viewport });
    const live = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("the session did not go live")), options.timeoutMs);
      session.onState((state) => {
        if (state.phase === "live") {
          clearTimeout(timer);
          resolve();
        } else if (state.phase === "failed") {
          clearTimeout(timer);
          reject(new Error(state.error ?? "the session failed"));
        }
      });
    });
    session.connect();
    await live;
    const point = { x: 0.5, y: 0.5, button: "left", buttons: 1, click_count: 1, delta_x: 0, delta_y: 0, modifiers: 0 } as const;
    for (let i = 0; i < options.clicks; i++) {
      pipe.discrete({ t: "down", ...point });
      await options.sleep(20);
      pipe.discrete({ t: "up", ...point, buttons: 0 });
      await options.sleep(options.gapMs);
    }
    const end = options.now() + options.timeoutMs;
    while (tracker.pending() > 0 && options.now() < end) {
      await options.sleep(20);
    }
    return { ...tracker.summary(), lost: tracker.pending() };
  } finally {
    offMeta();
    offFrame();
    pipe.dispose();
    session.close();
  }
}
