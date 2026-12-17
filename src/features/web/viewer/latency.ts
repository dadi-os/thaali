import type { InputMessage } from "./protocol";

/** One input's click-to-photon measurement: from the input leaving to its effect being on screen. */
export type LatencySample = { seq: number; kind: InputMessage["t"]; ms: number };

/** The middle and the tail of a set of samples, and how many there were. */
export type LatencySummary = { count: number; p50: number; p95: number; max: number };

/** The value at fraction `q` (0 to 1) of `values`, linearly interpolated between neighbours; 0 for none. */
export function percentile(values: readonly number[], q: number): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const at = (sorted.length - 1) * q;
  const low = Math.floor(at);
  const high = Math.ceil(at);
  return sorted[low]! + (sorted[high]! - sorted[low]!) * (at - low);
}

/** p50, p95 and max of the samples' milliseconds, rounded to tenths. */
export function summarize(samples: readonly LatencySample[]): LatencySummary {
  const ms = samples.map((sample) => sample.ms);
  const round = (value: number) => Math.round(value * 10) / 10;
  return { count: ms.length, p50: round(percentile(ms, 0.5)), p95: round(percentile(ms, 0.95)), max: round(ms.length === 0 ? 0 : Math.max(...ms)) };
}

/** Inputs that are worth timing: a move happens too often, and a wheel's effect is spread over frames. */
const TIMED: ReadonlySet<InputMessage["t"]> = new Set(["down", "up", "key_down", "text"]);

/** How many samples and unanswered stamps are kept. */
const KEEP = 512;

/**
 * Measures click-to-photon (frontend.md 3.10). `stamp` records the clock when a timed input leaves; when the server's meta says it applied input up
 * to `ack_seq`, the next frame shown completes every stamp at or below it: `shown(at)` takes the time the frame reached the screen (the
 * `requestVideoFrameCallback` time, or the draw time for a canvas). Memory is bounded: a ring of samples and a cap on stamps never acknowledged.
 */
export function createLatencyTracker() {
  const stamps = new Map<number, { kind: InputMessage["t"]; at: number }>();
  const samples: LatencySample[] = [];
  let acked = 0;
  return {
    /** Notes an input as it leaves. */
    stamp(message: InputMessage, at: number): void {
      if (!TIMED.has(message.t)) {
        return;
      }
      stamps.set(message.seq, { kind: message.t, at });
      if (stamps.size > KEEP) {
        stamps.delete(stamps.keys().next().value as number);
      }
    },
    /** Notes that the server has applied input through `seq`; the next shown frame answers them. */
    ack(seq: number): void {
      acked = Math.max(acked, seq);
    },
    /** A frame reached the screen at `at`: every acknowledged stamp is complete. Returns the samples it made. */
    shown(at: number): LatencySample[] {
      const made: LatencySample[] = [];
      for (const [seq, stamp] of stamps) {
        if (seq <= acked) {
          stamps.delete(seq);
          made.push({ seq, kind: stamp.kind, ms: Math.max(0, at - stamp.at) });
        }
      }
      samples.push(...made);
      if (samples.length > KEEP) {
        samples.splice(0, samples.length - KEEP);
      }
      return made;
    },
    samples: (): readonly LatencySample[] => samples,
    summary: (): LatencySummary => summarize(samples),
    /** Inputs still waiting for their frame. */
    pending: (): number => stamps.size,
  };
}

/** The tracker a viewer makes. */
export type LatencyTracker = ReturnType<typeof createLatencyTracker>;

const listeners = new Set<(tracker: LatencyTracker) => void>();

/** Hears each viewer's tracker as it starts, so a dev tool can read click-to-photon without the viewer knowing about it; returns the unsubscribe. */
export function onLatencyTracker(listener: (tracker: LatencyTracker) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Tells the listeners a viewer started measuring with `tracker`. */
export function announceTracker(tracker: LatencyTracker): void {
  for (const listener of listeners) {
    listener(tracker);
  }
}
