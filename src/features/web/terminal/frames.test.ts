import { describe, expect, it } from "vitest";
import { OutputQueue, clampSize, eventOf } from "./frames";

describe("eventOf", () => {
  it("reads bytes as output and the control events by their type", () => {
    expect(eventOf(new Uint8Array([104, 105]).buffer)).toEqual({ kind: "output", bytes: new Uint8Array([104, 105]) });
    expect(eventOf({ type: "closed", reason: "terminal_ended" })).toEqual({ kind: "closed", reason: "terminal_ended" });
    expect(eventOf({ type: "dropped", reason: "slow" })).toEqual({ kind: "dropped", reason: "slow" });
  });

  it("refuses anything else rather than guessing", () => {
    expect(() => eventOf({ type: "resize" })).toThrow("pty_frame_unknown");
    expect(() => eventOf("text")).toThrow("pty_frame_unknown");
  });
});

describe("clampSize", () => {
  it("keeps a viewport inside what Nas accepts", () => {
    expect(clampSize(0, 5000)).toEqual({ cols: 1, rows: 1000 });
    expect(clampSize(80.7, 24.2)).toEqual({ cols: 80, rows: 24 });
  });
});

describe("OutputQueue", () => {
  it("hands back everything pushed, in order, as one chunk", () => {
    const queue = new OutputQueue();
    queue.push(new Uint8Array([1, 2]));
    queue.push(new Uint8Array([3]));
    expect(queue.size).toBe(3);
    expect([...queue.take()]).toEqual([1, 2, 3]);
    expect(queue.size).toBe(0);
  });
});
