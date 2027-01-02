import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NasWebTree } from "../../../types/nas";
import { ApiError, NotSentError } from "../errors";
import { isRetryableStatus, NasLink, probeDeadlineMs, redialMs, type LinkHandlers, type LinkMessage } from "./link";

type Dialled = { query: string; handlers: LinkHandlers; sent: Array<{ type: string; [field: string]: unknown }>; writes: number; closed: boolean | null };

function rig() {
  const dials: Dialled[] = [];
  const link = new NasLink({
    dial: (query, handlers) => {
      const dialled: Dialled = { query, handlers, sent: [], writes: 0, closed: null };
      dials.push(dialled);
      return {
        send: (frames) => {
          dialled.writes += 1;
          dialled.sent.push(...frames.map((frame) => JSON.parse(frame) as Dialled["sent"][number]));
        },
        close: (bye = false) => void (dialled.closed = bye),
      };
    },
    client: "thaali-0a1b2c3d",
    version: "1.2.3",
    baseUrl: "http://nas.dadi",
    now: () => Date.now(),
    setTimeout: (run, ms) => setTimeout(run, ms),
    clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
    random: () => 1,
    log: () => undefined,
  });
  const messages: LinkMessage[] = [];
  link.subscribe((message) => messages.push(message));
  const last = () => dials[dials.length - 1]!;
  /** Nas says hello on the latest socket. */
  const welcome = (resumed: boolean, rev = 7) => {
    last().handlers.onOpen();
    last().handlers.onFrame({ type: "welcome", boot: "b1", rev, heartbeat_ms: 10_000, resumed });
    if (!resumed) {
      last().handlers.onFrame({ type: "snapshot", rev, tree: { rev } });
    }
  };
  return { link, dials, messages, last, welcome };
}

describe("the sync link", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("redials at once, then from half a second doubling to 15 s, and waits at least a second for a pong", () => {
    expect([0, 1, 2, 3, 6, 9].map((attempt) => redialMs(attempt, 1))).toEqual([0, 500, 1000, 2000, 15000, 15000]);
    expect(redialMs(3, 0)).toBe(1000);
    expect([probeDeadlineMs(null), probeDeadlineMs(100), probeDeadlineMs(600)]).toEqual([1000, 1000, 2400]);
    expect([500, 502, 408, 429, 409, 404].map(isRetryableStatus)).toEqual([true, true, true, true, false, false]);
  });

  it("says who it is, and sends what is loaded here and every waiting change in one write before Nas has said a word", () => {
    const { link, last } = rig();
    link.setLoaded(["t-2", "t-1"]);
    void link.op("patch", { target: "t-1", body: { pinned: true } }, { id: "k1" });
    void link.op("delete", { target: "t-2" }, { id: "k2" });
    link.start();
    expect(last().query).toBe("v=1&client=thaali-0a1b2c3d&app=thaali&ver=1.2.3");
    expect(last().sent).toEqual([]);
    last().handlers.onOpen();
    expect(last().writes).toBe(1);
    expect(last().sent.map((frame) => frame.type)).toEqual(["loaded", "op", "op", "ping"]);
    expect(last().sent[0]).toEqual({ type: "loaded", tabs: ["t-1", "t-2"] });
    expect(last().sent[1]).toEqual({ type: "op", id: "k1", kind: "patch", target: "t-1", body: { pinned: true } });
  });

  it("writes a change the moment it is made, without waiting for the answer to the one before, and settles each by its ack", async () => {
    const { link, last, welcome } = rig();
    link.start();
    welcome(false);
    const first = link.op<{ id: string }>("create", { workspace: "w", body: { id: "t-9" } });
    const second = link.op("patch", { target: "t-9", body: { pinned: true } });
    expect(last().sent.filter((frame) => frame.type === "op").map((frame) => frame.kind)).toEqual(["create", "patch"]);
    const ids = last().sent.filter((frame) => frame.type === "op").map((frame) => frame.id);
    expect(new Set(ids).size).toBe(2);
    last().handlers.onFrame({ type: "ack", id: ids[0], result: { id: "t-9" } });
    last().handlers.onFrame({ type: "ack", id: ids[1] });
    await expect(first).resolves.toEqual({ id: "t-9" });
    await expect(second).resolves.toBeUndefined();
  });

  it("hands on what Nas sends in order, and resumes from the revision it holds after a drop", () => {
    const { link, messages, last, welcome, dials } = rig();
    link.start();
    welcome(false);
    last().handlers.onFrame({ type: "commit", rev: 8, changes: [{ type: "tab_remove", id: "t-1" }] });
    last().handlers.onFrame({ type: "state", state: { type: "tab_state", tab: "t-2", rev: 8 } });
    last().handlers.onFrame({ type: "event", event: { type: "fs_changed" } });
    expect(messages.map((message) => message.type)).toEqual(["open", "snapshot", "commit", "state", "event"]);
    last().handlers.onClose({ code: 0, reason: "reset" });
    expect(messages[messages.length - 1]).toEqual({ type: "down" });
    vi.advanceTimersByTime(0);
    expect(dials).toHaveLength(2);
    expect(last().query).toBe("v=1&client=thaali-0a1b2c3d&boot=b1&rev=8&app=thaali&ver=1.2.3");
    welcome(true, 8);
    expect(messages[messages.length - 1]).toEqual({ type: "open", resumed: true });
  });

  it("sends the changes Nas has not answered again on the next socket, in order and under the same ids", async () => {
    const { link, last, welcome } = rig();
    link.start();
    welcome(false);
    const one = link.op("patch", { target: "a" }, { id: "k1" });
    void link.op("patch", { target: "b" }, { id: "k2" });
    last().handlers.onFrame({ type: "ack", id: "k1" });
    await one;
    last().handlers.onClose({ code: 0, reason: "reset" });
    void link.op("patch", { target: "c" }, { id: "k3" });
    vi.advanceTimersByTime(0);
    last().handlers.onOpen();
    expect(last().sent.filter((frame) => frame.type === "op").map((frame) => frame.id)).toEqual(["k2", "k3"]);
  });

  it("rejects a refused change with the route's status, and the ones after a change that must be sent again as not sent", async () => {
    const { link, last, welcome } = rig();
    link.start();
    welcome(false);
    const refused = link.op("patch", { target: "a" }, { id: "k1" });
    const after = link.op("patch", { target: "b" }, { id: "k2" });
    last().handlers.onFrame({ type: "nack", id: "k1", status: 409, code: "terminal_busy", message: "busy" });
    await expect(refused).rejects.toMatchObject({ status: 409, message: expect.stringContaining('"type":"terminal_busy"') });
    const failed = link.op("patch", { target: "c" }, { id: "k3" });
    const behind = link.op("patch", { target: "d" }, { id: "k4" });
    last().handlers.onFrame({ type: "nack", id: "k3", status: 502, code: "profile_unavailable", message: "no" });
    await expect(failed).rejects.toBeInstanceOf(ApiError);
    await expect(behind).rejects.toBeInstanceOf(NotSentError);
    // One asked before the failed change is still Nas's to answer.
    last().handlers.onFrame({ type: "ack", id: "k2" });
    await expect(after).resolves.toBeUndefined();
  });

  it("says what is loaded only when the set changes", () => {
    const { link, last, welcome } = rig();
    link.start();
    welcome(false);
    const loaded = () => last().sent.filter((frame) => frame.type === "loaded");
    link.setLoaded(["a"]);
    link.setLoaded(["a"]);
    link.setLoaded(["b", "a"]);
    link.setLoaded(["a", "b"]);
    expect(loaded().map((frame) => frame.tabs)).toEqual([["a"], ["a", "b"]]);
  });

  it("checks a link that may have died with a ping, and redials at once when no pong comes in time", () => {
    const { link, last, welcome, dials, messages } = rig();
    link.start();
    welcome(false);
    const opening = last().sent.find((frame) => frame.type === "ping")!;
    vi.advanceTimersByTime(120);
    last().handlers.onFrame({ type: "pong", t: opening.t });
    expect(link.roundTripMs).toBe(120);
    link.check();
    const asked = last().sent.filter((frame) => frame.type === "ping").pop()!;
    last().handlers.onFrame({ type: "pong", t: asked.t });
    vi.advanceTimersByTime(5000);
    expect(dials).toHaveLength(1);
    link.check();
    vi.advanceTimersByTime(999);
    expect(dials).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(last().closed === null && dials.length === 1).toBe(false);
    expect(messages[messages.length - 1]).toEqual({ type: "down" });
    vi.advanceTimersByTime(1);
    expect(dials).toHaveLength(2);
  });

  it("answers Nas's ping, and says goodbye when it is stopped on purpose", () => {
    const { link, last, welcome } = rig();
    link.start();
    welcome(false);
    last().handlers.onFrame({ type: "ping", t: 42 });
    expect(last().sent[last().sent.length - 1]).toEqual({ type: "pong", t: 42 });
    link.stop(true);
    expect(last().closed).toBe(true);
  });

  it("reports a box without the link once, refuses readers of the tree as a 404, and keeps trying slowly", async () => {
    const { link, last, messages, dials } = rig();
    link.start();
    last().handlers.onClose({ code: 0, reason: "refused", status: 404, body: "404 page not found" });
    expect(messages).toEqual([{ type: "unsupported" }]);
    expect(link.boxTooOld).toBe(true);
    await expect(link.held.read()).rejects.toMatchObject({ status: 404 });
    vi.advanceTimersByTime(14_999);
    expect(dials).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(dials).toHaveLength(2);
  });

  it("holds the tree for readers: at once while the link is up, and after the next one while it is down", async () => {
    const { link, last, welcome } = rig();
    const tree = { rev: 7, workspaces: [], folders: [], tabs: [] } as NasWebTree;
    const early = link.held.read();
    link.start();
    welcome(false);
    link.held.set(tree);
    await expect(early).resolves.toBe(tree);
    await expect(link.held.read()).resolves.toBe(tree);
    last().handlers.onClose({ code: 0, reason: "reset" });
    let got: NasWebTree | null = null;
    void link.held.read().then((read) => void (got = read));
    await Promise.resolve();
    expect(got).toBeNull();
    vi.advanceTimersByTime(0);
    welcome(true);
    await Promise.resolve();
    expect(got).toBe(tree);
  });

  it("forgets its revision to have the tree whole again", () => {
    const { link, last, welcome, dials } = rig();
    link.start();
    welcome(false);
    link.resync();
    expect(dials).toHaveLength(2);
    expect(last().query).not.toContain("rev=");
  });
});
