import { describe, expect, it } from "vitest";
import { ApiError } from "../../../shared/api/errors";
import { createViewportGate, refusalOf } from "./viewportGate";

const size = { t: "viewport", seq: 1, ts: 0, width: 800, height: 600, dpr: 1 } as const;

describe("viewport gate", () => {
  it("resolves at once when a size is known", async () => {
    const gate = createViewportGate(1000);
    gate.set(size);
    await gate.known(new AbortController().signal);
    expect(gate.latest).toBe(size);
  });

  it("waits for the first size and gives up after its wait", async () => {
    const gate = createViewportGate(5);
    const started = Date.now();
    await gate.known(new AbortController().signal);
    expect(gate.latest).toBeNull();
    expect(Date.now() - started).toBeGreaterThanOrEqual(4);
  });

  it("wakes when the size arrives, and when aborted", async () => {
    const gate = createViewportGate(5000);
    const waiting = gate.known(new AbortController().signal);
    gate.set(size);
    await waiting;
    const idle = createViewportGate(5000);
    const controller = new AbortController();
    const aborted = idle.known(controller.signal);
    controller.abort();
    await aborted;
  });
});

describe("refusalOf", () => {
  it("names a 429 and a 503 and nothing else", () => {
    const error = (status: number) => new ApiError("x", "http://nas.dadi", "r", status);
    expect(refusalOf(error(429))).toBe("stream_limit");
    expect(refusalOf(error(503))).toBe("encoder_unavailable");
    expect(refusalOf(error(500))).toBeUndefined();
    expect(refusalOf(new Error("x"))).toBeUndefined();
  });
});
