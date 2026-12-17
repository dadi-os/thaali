import { describe, expect, it } from "vitest";
import { createLatencyTracker, percentile, summarize } from "./latency";
import type { InputMessage } from "./protocol";

const down = (seq: number): InputMessage => ({ t: "down", seq, ts: 0, x: 0, y: 0, button: "left", buttons: 1, click_count: 1, delta_x: 0, delta_y: 0, modifiers: 0 });
const move = (seq: number): InputMessage => ({ ...(down(seq) as object), t: "move" }) as InputMessage;

describe("percentile and summary", () => {
  it("interpolates between neighbours", () => {
    expect(percentile([10, 20, 30, 40, 50], 0.5)).toBe(30);
    expect(percentile([10, 20, 30, 40, 50], 0.95)).toBeCloseTo(48);
    expect(percentile([], 0.5)).toBe(0);
  });

  it("summarizes samples", () => {
    const summary = summarize([1, 2, 3, 4, 100].map((ms, seq) => ({ seq, kind: "down" as const, ms })));
    expect(summary).toMatchObject({ count: 5, p50: 3, max: 100 });
  });
});

describe("latency tracker", () => {
  it("completes an input at the first frame shown after its ack", () => {
    const tracker = createLatencyTracker();
    tracker.stamp(down(1), 100);
    expect(tracker.shown(150)).toEqual([]);
    tracker.ack(1);
    expect(tracker.shown(180)).toEqual([{ seq: 1, kind: "down", ms: 80 }]);
    expect(tracker.pending()).toBe(0);
  });

  it("matches an ack to every input up to its seq and none after", () => {
    const tracker = createLatencyTracker();
    tracker.stamp(down(1), 10);
    tracker.stamp(down(2), 20);
    tracker.stamp(down(3), 30);
    tracker.ack(2);
    expect(tracker.shown(100).map((sample) => sample.seq)).toEqual([1, 2]);
    expect(tracker.pending()).toBe(1);
  });

  it("does not time pointer moves", () => {
    const tracker = createLatencyTracker();
    tracker.stamp(move(1), 10);
    expect(tracker.pending()).toBe(0);
  });

  it("reports its summary", () => {
    const tracker = createLatencyTracker();
    for (let seq = 1; seq <= 4; seq += 1) {
      tracker.stamp(down(seq), 0);
      tracker.ack(seq);
      tracker.shown(seq * 10);
    }
    expect(tracker.summary()).toMatchObject({ count: 4, max: 40 });
  });
});
