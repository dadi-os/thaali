import { describe, expect, it } from "vitest";
import type { InputMessage } from "./protocol";
import { createInputPipe } from "./inputPipe";

function harness() {
  const sent: InputMessage[] = [];
  let frame: (() => void) | null = null;
  let clock = 0;
  const pipe = createInputPipe({
    send: (message) => sent.push(message),
    now: () => (clock += 1),
    schedule: (flush) => {
      frame = flush;
      return 1;
    },
    cancel: () => {
      frame = null;
    },
  });
  return { pipe, sent, runFrame: () => frame?.() };
}

const move = (x: number) => ({ t: "move" as const, x, y: 0.5, button: "none" as const, buttons: 0, click_count: 0, delta_x: 0, delta_y: 0, modifiers: 0 });
const wheel = (dy: number) => ({ ...move(0.5), t: "wheel" as const, delta_y: dy });

describe("input pipe", () => {
  it("sends only the latest of many moves in one frame", () => {
    const { pipe, sent, runFrame } = harness();
    pipe.pointer(move(0.1));
    pipe.pointer(move(0.2));
    pipe.pointer(move(0.3));
    expect(sent).toHaveLength(0);
    runFrame();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ t: "move", x: 0.3 });
  });

  it("adds wheel deltas within a frame", () => {
    const { pipe, sent, runFrame } = harness();
    pipe.pointer(wheel(10));
    pipe.pointer(wheel(-4));
    pipe.pointer(wheel(30));
    runFrame();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ t: "wheel", delta_y: 36 });
  });

  it("sends a held move before a click, so the click lands where the pointer is", () => {
    const { pipe, sent } = harness();
    pipe.pointer(move(0.4));
    pipe.discrete({ ...move(0.4), t: "down", button: "left", buttons: 1, click_count: 1 });
    expect(sent.map((message) => message.t)).toEqual(["move", "down"]);
    expect(sent[0]!.seq).toBeLessThan(sent[1]!.seq);
  });

  it("numbers every message once, across kinds", () => {
    const { pipe, sent, runFrame } = harness();
    pipe.pointer(move(0.1));
    runFrame();
    const seq = pipe.discrete({ t: "text", text: "hi" });
    pipe.pointer(wheel(5));
    runFrame();
    expect(sent.map((message) => message.seq)).toEqual([1, 2, 3]);
    expect(seq).toBe(2);
  });

  it("drops held input on dispose", () => {
    const { pipe, sent, runFrame } = harness();
    pipe.pointer(move(0.1));
    pipe.dispose();
    runFrame();
    expect(sent).toHaveLength(0);
  });
});
