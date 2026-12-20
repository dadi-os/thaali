import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../../shared/api/errors";
import { backoffMs, Outbox, type OutboxDeps, type OutboxOp } from "./outbox";

const memory = () => {
  const held = new Map<string, string>();
  return { getItem: (k: string) => held.get(k) ?? null, setItem: (k: string, v: string) => void held.set(k, v) };
};
const refused = (status: number) => new ApiError("no", "http://nas.dadi", "r", status);
const make = (send: OutboxDeps["send"]) => {
  const deps = { send: vi.fn(send), sleep: vi.fn(async () => undefined), storage: memory(), reconnecting: vi.fn(), settled: vi.fn(), failed: vi.fn() } satisfies OutboxDeps;
  return { deps, box: new Outbox(deps) };
};
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the web outbox", () => {
  it("backs off from 1 s to a 15 s ceiling", () => {
    expect([1, 2, 3, 4, 5, 6].map(backoffMs)).toEqual([1000, 2000, 4000, 8000, 15000, 15000]);
  });

  it("retries a timeout quietly, then sends once, with one Reconnecting notice and no error", async () => {
    let calls = 0;
    const { deps, box } = make(async () => {
      if (++calls < 3) throw new Error("mesh proxy dial nas.dadi connection timed out");
    });
    box.enqueue({ kind: "delete", id: "t" }, "delete the tab");
    await flush();
    expect(deps.send).toHaveBeenCalledTimes(3);
    expect(deps.reconnecting).toHaveBeenCalledOnce();
    expect(deps.failed).not.toHaveBeenCalled();
    expect(deps.settled).toHaveBeenCalled();
    expect(box.pending).toBe(0);
  });

  it("counts a 404 on a delete as done", async () => {
    const { deps, box } = make(async () => {
      throw refused(404);
    });
    const done = vi.fn();
    box.enqueue({ kind: "delete", id: "gone" }, "delete the tab", done);
    await flush();
    expect(done).toHaveBeenCalledOnce();
    expect(deps.failed).not.toHaveBeenCalled();
  });

  it("reports a refusal once, with Retry, and keeps going with the rest", async () => {
    const sent: string[] = [];
    const { deps, box } = make(async (op: OutboxOp) => {
      sent.push(op.id);
      if (op.id === "bad") throw refused(400);
    });
    box.enqueue({ kind: "patch", id: "bad", body: { pinned: true } }, "pin the tab");
    box.enqueue({ kind: "delete", id: "ok" }, "delete the tab");
    await flush();
    expect(sent).toEqual(["bad", "ok"]);
    expect(deps.failed).toHaveBeenCalledOnce();
  });

  it("gives up after its attempts and offers Retry, which sends again", async () => {
    let fail = true;
    const { deps, box } = make(async () => {
      if (fail) throw new Error("timed out");
    });
    box.enqueue({ kind: "close", id: "t" }, "close the tab");
    await flush();
    expect(deps.failed).toHaveBeenCalledOnce();
    fail = false;
    deps.failed.mock.calls[0]![2]();
    await flush();
    expect(box.pending).toBe(0);
  });

  it("merges queued patches of one tab, and keeps the queue across a restart", async () => {
    const storage = memory();
    const stuck = new Outbox({ send: () => new Promise(() => undefined), sleep: async () => undefined, storage, reconnecting: () => undefined, settled: () => undefined, failed: () => undefined });
    stuck.enqueue({ kind: "delete", id: "first" }, "delete the tab");
    stuck.enqueue({ kind: "patch", id: "t", body: { pinned: true } }, "pin the tab");
    stuck.enqueue({ kind: "patch", id: "t", body: { after: "x" } }, "move the tab");
    const sent: OutboxOp[] = [];
    const again = new Outbox({ send: async (op) => void sent.push(op), sleep: async () => undefined, storage, reconnecting: () => undefined, settled: () => undefined, failed: () => undefined });
    await flush();
    expect(sent).toEqual([
      { kind: "delete", id: "first" },
      { kind: "patch", id: "t", body: { pinned: true, after: "x" } },
    ]);
    expect(again.pending).toBe(0);
  });
});
