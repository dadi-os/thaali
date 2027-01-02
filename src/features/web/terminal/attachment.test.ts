import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Attachment, RECONNECT_MS, STABLE_MS, classify } from "./attachment";
import type { PtyEvent } from "./frames";
import { PtyRefusal, type PtyLink, type PtyOpener } from "./link";

type Open = { emit: (event: PtyEvent) => void; link: PtyLink & { closed: boolean; typed: Uint8Array[]; sizes: Array<[number, number]> } };

function harness(refuse: Array<PtyRefusal | null> = []) {
  const opens: Open[] = [];
  const output: Array<[string, boolean]> = [];
  let now = 0;
  const open: PtyOpener = async (_tab, _cols, _rows, onEvent) => {
    const refusal = refuse.shift();
    if (refusal) {
      throw refusal;
    }
    const link = { closed: false, typed: [] as Uint8Array[], sizes: [] as Array<[number, number]>, input: (bytes: Uint8Array) => void link.typed.push(bytes), resize: (c: number, r: number) => void link.sizes.push([c, r]), close: () => void (link.closed = true) };
    opens.push({ emit: onEvent, link });
    return link;
  };
  const attachment = new Attachment({ tab: "t-1", open, size: () => ({ cols: 80, rows: 24 }), onOutput: (bytes, replay) => output.push([new TextDecoder().decode(bytes), replay]), now: () => now });
  return { attachment, opens, output, tick: (ms: number) => void (now += ms) };
}

const bytes = (text: string) => new TextEncoder().encode(text);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("attaching", () => {
  it("goes live and marks only the first output of an attachment as the replay", async () => {
    const h = harness();
    h.attachment.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.attachment.getState()).toEqual({ phase: "live" });
    h.opens[0]!.emit({ kind: "output", bytes: bytes("replay") });
    h.opens[0]!.emit({ kind: "output", bytes: bytes("more") });
    expect(h.output).toEqual([["replay", true], ["more", false]]);
  });

  it("types only while live", async () => {
    const h = harness();
    h.attachment.start();
    expect(h.attachment.input(bytes("a"))).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(h.attachment.input(bytes("a"))).toBe(true);
    expect(h.opens[0]!.link.typed).toHaveLength(1);
  });
});

describe("a dropped socket", () => {
  it("reattaches after the first wait and replays again", async () => {
    const h = harness();
    h.attachment.start();
    await vi.advanceTimersByTimeAsync(0);
    h.opens[0]!.emit({ kind: "dropped", reason: "slow" });
    expect(h.attachment.getState()).toMatchObject({ phase: "reconnecting", attempt: 1, delayMs: RECONNECT_MS[0] });
    expect(h.attachment.input(bytes("x"))).toBe(false);
    await vi.advanceTimersByTimeAsync(RECONNECT_MS[0]);
    expect(h.attachment.getState()).toEqual({ phase: "live" });
    h.opens[1]!.emit({ kind: "output", bytes: bytes("again") });
    expect(h.output[h.output.length - 1]).toEqual(["again", true]);
  });

  it("ignores what an old attachment says after it was replaced", async () => {
    const h = harness();
    h.attachment.start();
    await vi.advanceTimersByTimeAsync(0);
    h.opens[0]!.emit({ kind: "dropped", reason: "slow" });
    await vi.advanceTimersByTimeAsync(RECONNECT_MS[0]);
    h.opens[0]!.emit({ kind: "output", bytes: bytes("stale") });
    h.opens[0]!.emit({ kind: "dropped", reason: "late" });
    expect(h.output).toEqual([]);
    expect(h.attachment.getState()).toEqual({ phase: "live" });
  });

  it("gives up after the bounded tries and asks for a retry", async () => {
    const down = Array.from({ length: RECONNECT_MS.length + 1 }, () => new PtyRefusal("pty_dial_failed", "no route"));
    const h = harness(down);
    h.attachment.start();
    for (const wait of RECONNECT_MS) {
      await vi.advanceTimersByTimeAsync(wait);
    }
    await vi.advanceTimersByTimeAsync(0);
    expect(h.attachment.getState()).toMatchObject({ phase: "failed", code: "pty_dial_failed" });
    h.attachment.retry();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.attachment.getState()).toEqual({ phase: "live" });
  });

  it("counts the tries again only once an attachment held for a while", async () => {
    const h = harness();
    h.attachment.start();
    await vi.advanceTimersByTimeAsync(0);
    h.opens[0]!.emit({ kind: "dropped", reason: "a" });
    await vi.advanceTimersByTimeAsync(RECONNECT_MS[0]);
    h.opens[1]!.emit({ kind: "dropped", reason: "b" });
    expect(h.attachment.getState()).toMatchObject({ attempt: 2 });
    await vi.advanceTimersByTimeAsync(RECONNECT_MS[1]);
    h.tick(STABLE_MS);
    h.opens[2]!.emit({ kind: "dropped", reason: "c" });
    expect(h.attachment.getState()).toMatchObject({ attempt: 1 });
  });
});

describe("endings", () => {
  it("a closed frame is the shell ending and is not retried", async () => {
    const h = harness();
    h.attachment.start();
    await vi.advanceTimersByTimeAsync(0);
    h.opens[0]!.emit({ kind: "closed", reason: "terminal_ended" });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(h.attachment.getState()).toEqual({ phase: "ended" });
    expect(h.opens).toHaveLength(1);
  });

  it("a vanished session is gone, not ended, and is not retried", async () => {
    const h = harness([new PtyRefusal("terminal_gone", "no longer exists")]);
    h.attachment.start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(h.attachment.getState()).toEqual({ phase: "gone" });
  });

  it("attaches again when the box has started the shell of a tab that was gone", async () => {
    const h = harness();
    h.attachment.start();
    await vi.advanceTimersByTimeAsync(0);
    h.attachment.markGone();
    expect(h.attachment.getState().phase).toBe("gone");
    h.attachment.restart();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.opens.length).toBe(2);
    expect(h.attachment.getState().phase).toBe("live");
  });

  it("an old box is unsupported and a refusal is failed with its code", async () => {
    const old = harness([new PtyRefusal("pty_http_501", "x")]);
    old.attachment.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(old.attachment.getState()).toEqual({ phase: "unsupported" });
    const refused = harness([new PtyRefusal("tab_not_terminal", "not a terminal")]);
    refused.attachment.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(refused.attachment.getState()).toEqual({ phase: "failed", code: "tab_not_terminal", message: "not a terminal" });
  });
});

describe("the mesh", () => {
  it("waits offline without spending tries and reattaches when it is back", async () => {
    const h = harness();
    h.attachment.start();
    await vi.advanceTimersByTimeAsync(0);
    h.attachment.setOnline(false);
    expect(h.attachment.getState()).toEqual({ phase: "offline" });
    expect(h.opens[0]!.link.closed).toBe(true);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(h.opens).toHaveLength(1);
    h.attachment.setOnline(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(h.attachment.getState()).toEqual({ phase: "live" });
  });

  it("an attachment finishing after dispose is closed at once", async () => {
    const h = harness();
    h.attachment.start();
    h.attachment.dispose();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.opens[0]!.link.closed).toBe(true);
  });
});

describe("classify", () => {
  it("sorts refusals", () => {
    expect(classify(new PtyRefusal("web_unavailable", ""))).toBe("transient");
    expect(classify(new PtyRefusal("pty_http_503", ""))).toBe("transient");
    expect(classify(new PtyRefusal("invalid_request", ""))).toBe("failed");
    expect(classify(new PtyRefusal("pty_http_405", ""))).toBe("unsupported");
    expect(classify(new PtyRefusal("not_found", ""))).toBe("transient");
  });
});
