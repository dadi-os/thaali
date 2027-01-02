import { describe, expect, it, vi } from "vitest";
import { ApiError, NotSentError } from "../../../shared/api/errors";
import type { NasWebFolder, NasWebTab } from "../../../types/nas";
import { backoffMs, Outbox, type OutboxDeps, type OutboxOp } from "./outbox";

const memory = () => {
  const held = new Map<string, string>();
  return { getItem: (k: string) => held.get(k) ?? null, setItem: (k: string, v: string) => void held.set(k, v) };
};
const refused = (status: number) => new ApiError("no", "http://nas.dadi", "r", status);
const make = (send: OutboxDeps["send"]) => {
  const deps = { send: vi.fn(send), sleep: vi.fn(async () => undefined), storage: memory(), reconnecting: vi.fn(), settled: vi.fn(), dropped: vi.fn(), failed: vi.fn() } satisfies OutboxDeps;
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

  it("sends a tab's create before what it was turned into, and shows it as that until the box has heard", async () => {
    const shown = { id: "t", kind: "terminal" } as NasWebTab;
    const { deps, box } = make(async () => undefined);
    box.enqueue({ kind: "create", id: "t", workspace: "w", body: { id: "t", url: "https://a.example/" }, tab: { id: "t", kind: "web" } as NasWebTab }, "open the tab");
    box.enqueue({ kind: "become", id: "t", body: { kind: "terminal" }, tab: shown }, "open that");
    expect(box.shown().map((op) => op.kind)).toEqual(["create", "become"]);
    await flush();
    expect(deps.send.mock.calls.map(([op]) => op.kind)).toEqual(["create", "become"]);
    expect(box.shown()).toEqual([]);
  });

  it("never saves or restores leave to end a running command", async () => {
    const forced = { kind: "become", id: "t", body: { kind: "file", path: "file:///a" }, tab: { id: "t" }, endRunning: true } as unknown as OutboxOp;
    const storage = memory();
    const waiting = new Outbox({ ...make(() => new Promise(() => undefined)).deps, storage });
    waiting.enqueue(forced, "open that");
    expect(storage.getItem("thaali.webOutbox")).not.toContain("endRunning");

    storage.setItem("thaali.webOutbox", JSON.stringify([{ op: forced, label: "open that" }]));
    const { deps } = make(async () => undefined);
    new Outbox({ ...deps, storage });
    await flush();
    expect(deps.send).toHaveBeenCalledOnce();
    expect(deps.send.mock.calls[0]![0]).not.toHaveProperty("endRunning");
  });

  it("forgets a refused change that is dropped, so Retry does not send it again", async () => {
    const { deps, box } = make(async () => {
      throw refused(409);
    });
    const op: OutboxOp = { kind: "become", id: "t", body: { kind: "terminal" }, tab: { id: "t", kind: "terminal" } as NasWebTab };
    box.enqueue(op, "open that", undefined, () => (box.drop(op), true));
    await flush();
    box.retry();
    await flush();
    expect(deps.send).toHaveBeenCalledOnce();
    expect(deps.failed).not.toHaveBeenCalled();
    expect(box.shown()).toEqual([]);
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

  it.each([{ view_state: {} }, { path: "file:///a/" }])("drops a refused note of where a file tab was left without a word on screen: %j", async (body) => {
    const { deps, box } = make(async () => {
      throw refused(400);
    });
    const fail = vi.fn();
    box.enqueue({ kind: "patch", id: "t", body }, "follow the file tab", undefined, fail);
    await flush();
    expect(deps.failed).not.toHaveBeenCalled();
    expect(deps.dropped).toHaveBeenCalledOnce();
    expect(fail).toHaveBeenCalledOnce();
    expect(JSON.parse(deps.storage.getItem("thaali.webOutbox")!)).toEqual([]);
    box.retry();
    await flush();
    expect(deps.send).toHaveBeenCalledOnce();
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
    const stuck = new Outbox({ send: () => new Promise(() => undefined), sleep: async () => undefined, storage, reconnecting: () => undefined, settled: () => undefined, dropped: () => undefined, failed: () => undefined });
    stuck.reachable(false);
    stuck.enqueue({ kind: "delete", id: "first" }, "delete the tab");
    stuck.enqueue({ kind: "patch", id: "t", body: { pinned: true } }, "pin the tab");
    stuck.enqueue({ kind: "patch", id: "t", body: { after: "x" } }, "move the tab");
    const sent: OutboxOp[] = [];
    const again = new Outbox({ send: async (op) => void sent.push(op), sleep: async () => undefined, storage, reconnecting: () => undefined, settled: () => undefined, dropped: () => undefined, failed: () => undefined });
    await flush();
    expect(sent).toEqual([
      { kind: "delete", id: "first" },
      { kind: "patch", id: "t", body: { pinned: true, after: "x" } },
    ]);
    expect(again.pending).toBe(0);
  });

  it("sends a view state alone: it never merges with a pin, and a newer one replaces the older", async () => {
    const storage = memory();
    const stuck = new Outbox({ send: () => new Promise(() => undefined), sleep: async () => undefined, storage, reconnecting: () => undefined, settled: () => undefined, dropped: () => undefined, failed: () => undefined });
    stuck.reachable(false);
    stuck.enqueue({ kind: "delete", id: "first" }, "delete the tab");
    stuck.enqueue({ kind: "patch", id: "t", body: { view_state: { mode: "view" } } }, "remember the view");
    stuck.enqueue({ kind: "patch", id: "t", body: { pinned: true } }, "pin the tab");
    stuck.enqueue({ kind: "patch", id: "t", body: { view_state: { mode: "edit" } } }, "remember the view");
    const sent: OutboxOp[] = [];
    new Outbox({ send: async (op) => void sent.push(op), sleep: async () => undefined, storage, reconnecting: () => undefined, settled: () => undefined, dropped: () => undefined, failed: () => undefined });
    await flush();
    expect(sent).toEqual([
      { kind: "delete", id: "first" },
      { kind: "patch", id: "t", body: { view_state: { mode: "edit" } } },
      { kind: "patch", id: "t", body: { pinned: true } },
    ]);
  });

  it("sends a home's view with its path as one bookmark, after the view state that was turned to before it", async () => {
    const storage = memory();
    const stuck = new Outbox({ send: () => new Promise(() => undefined), sleep: async () => undefined, storage, reconnecting: () => undefined, settled: () => undefined, dropped: () => undefined, failed: () => undefined });
    stuck.reachable(false);
    stuck.enqueue({ kind: "delete", id: "first" }, "delete the tab");
    stuck.enqueue({ kind: "patch", id: "t", body: { view_state: { mode: "view" } } }, "remember the view");
    stuck.enqueue({ kind: "patch", id: "t", body: { pinned_path: "file:///a.md" } }, "update the pinned tab");
    stuck.enqueue({ kind: "patch", id: "t", body: { pinned_view: "view" } }, "update the pinned tab");
    const sent: OutboxOp[] = [];
    new Outbox({ send: async (op) => void sent.push(op), sleep: async () => undefined, storage, reconnecting: () => undefined, settled: () => undefined, dropped: () => undefined, failed: () => undefined });
    await flush();
    expect(sent).toEqual([
      { kind: "delete", id: "first" },
      { kind: "patch", id: "t", body: { view_state: { mode: "view" } } },
      { kind: "patch", id: "t", body: { pinned_path: "file:///a.md", pinned_view: "view" } },
    ]);
  });

  it("keeps a current path apart from a view state and from a pin", async () => {
    const storage = memory();
    const stuck = new Outbox({ send: () => new Promise(() => undefined), sleep: async () => undefined, storage, reconnecting: () => undefined, settled: () => undefined, dropped: () => undefined, failed: () => undefined });
    stuck.reachable(false);
    stuck.enqueue({ kind: "delete", id: "first" }, "delete the tab");
    stuck.enqueue({ kind: "patch", id: "t", body: { path: "file:///a/" } }, "follow");
    stuck.enqueue({ kind: "patch", id: "t", body: { view_state: { mode: "view" } } }, "remember the view");
    stuck.enqueue({ kind: "patch", id: "t", body: { path: "file:///b/" } }, "follow");
    const sent: OutboxOp[] = [];
    new Outbox({ send: async (op) => void sent.push(op), sleep: async () => undefined, storage, reconnecting: () => undefined, settled: () => undefined, dropped: () => undefined, failed: () => undefined });
    await flush();
    expect(sent).toEqual([
      { kind: "delete", id: "first" },
      { kind: "patch", id: "t", body: { path: "file:///b/" } },
      { kind: "patch", id: "t", body: { view_state: { mode: "view" } } },
    ]);
  });

  it("makes a folder before the tabs put in it, merges its renames and moves, and shows it while it is unsent", async () => {
    const stuck = new Outbox({ send: () => new Promise(() => undefined), sleep: async () => undefined, storage: memory(), reconnecting: () => undefined, settled: () => undefined, dropped: () => undefined, failed: () => undefined });
    stuck.reachable(false);
    const folder = { id: "f-0000000a", workspace_id: "w", name: "New folder", order: 0 } satisfies NasWebFolder;
    stuck.enqueue({ kind: "delete", id: "first" }, "delete the tab");
    stuck.enqueue({ kind: "newFolder", id: folder.id, workspace: "w", body: { id: folder.id, name: folder.name }, folder }, "create the folder");
    stuck.enqueue({ kind: "folder", id: folder.id, body: { name: "Course" } }, "rename the folder");
    stuck.enqueue({ kind: "folder", id: folder.id, body: { order: 2 } }, "move the folder");
    expect(stuck.shown().map((op) => op.kind)).toEqual(["delete", "newFolder", "folder"]);
    const sent: OutboxOp[] = [];
    const again = new Outbox({ send: async (op) => void sent.push(op), sleep: async () => undefined, storage: { getItem: () => JSON.stringify([{ op: { kind: "newFolder", id: folder.id, workspace: "w", body: { id: folder.id, name: "New folder" }, folder }, label: "x" }, { op: { kind: "folder", id: folder.id, body: { name: "Course", order: 2 } }, label: "y" }]), setItem: () => undefined }, reconnecting: () => undefined, settled: () => undefined, dropped: () => undefined, failed: () => undefined });
    await flush();
    expect(sent.map((op) => op.kind)).toEqual(["newFolder", "folder"]);
    expect(again.shown()).toEqual([]);
  });

  it("reports the box's refusal of a folder change once", async () => {
    const { deps, box } = make(async () => {
      throw refused(409);
    });
    box.enqueue({ kind: "folder", id: "f-0000000b", body: { name: "Same" } }, "rename the folder");
    await flush();
    expect(deps.failed).toHaveBeenCalledOnce();
  });

  const created = (id: string): OutboxOp => ({ kind: "create", id, workspace: "w", body: { id, url: "about:blank", where: "local" }, tab: { id } as NasWebTab });

  it("sends a create before anything queued after it for that tab", async () => {
    const sent: string[] = [];
    const { box } = make(async (op: OutboxOp) => void sent.push(`${op.kind}:${op.id}`));
    box.enqueue(created("t-0000000a"), "open the tab");
    box.enqueue({ kind: "local", id: "t-0000000a", body: { url: "https://a.test/" } }, "update the tab");
    box.enqueue({ kind: "opened", id: "t-0000000a" }, "update the tab");
    await flush();
    expect(sent).toEqual(["create:t-0000000a", "local:t-0000000a", "opened:t-0000000a"]);
  });

  it("drops a create that was never sent, and what followed it, when the tab is closed or deleted first", async () => {
    const sent: OutboxOp[] = [];
    const { box } = make(() => new Promise(() => undefined));
    box.enqueue({ kind: "delete", id: "busy" }, "delete the tab");
    const { box: quiet, deps } = make(async (op: OutboxOp) => void sent.push(op));
    // The box cannot be reached, so the create is still waiting.
    box.reachable(false);
    box.enqueue(created("t-0000000b"), "open the tab");
    box.enqueue({ kind: "local", id: "t-0000000b", body: { url: "https://b.test/" } }, "update the tab");
    const done = vi.fn();
    box.enqueue({ kind: "delete", id: "t-0000000b" }, "delete the tab", done);
    expect(done).toHaveBeenCalledOnce();
    expect(box.shown()).toEqual([{ kind: "delete", id: "busy" }]);
    expect(deps.send).not.toHaveBeenCalled();
    quiet.enqueue({ kind: "delete", id: "never-made" }, "delete the tab");
    await flush();
    expect(sent).toEqual([{ kind: "delete", id: "never-made" }]);
  });

  it("keeps a new tab through a dead box and sends it once, with its own id, when the box is back", async () => {
    let up = false;
    const sent: OutboxOp[] = [];
    const { deps, box } = make(async (op: OutboxOp) => {
      if (!up) throw new Error("mesh proxy dial nas.dadi connection timed out");
      sent.push(op);
    });
    deps.sleep.mockImplementation(async () => {
      if (deps.sleep.mock.calls.length >= 3) up = true;
    });
    box.enqueue(created("t-0000000c"), "open the tab");
    expect(box.shown()).toEqual([created("t-0000000c")]);
    await flush();
    expect(sent).toEqual([created("t-0000000c")]);
    expect(deps.reconnecting).toHaveBeenCalledOnce();
    expect(deps.failed).not.toHaveBeenCalled();
    expect(box.shown()).toEqual([]);
  });

  it("lets the caller take a refused create back quietly", async () => {
    const { deps, box } = make(async () => {
      throw refused(400);
    });
    const fail = vi.fn(() => true);
    box.enqueue(created("t-0000000d"), "open the tab", undefined, fail);
    await flush();
    expect(fail).toHaveBeenCalledOnce();
    expect(deps.failed).not.toHaveBeenCalled();
  });

  it("keeps a tab off the tree while its delete waits, whichever way the box is asked to remove it", () => {
    const { box } = make(() => new Promise(() => undefined));
    box.enqueue({ kind: "delete", id: "t-local" }, "delete the tab");
    box.enqueue({ kind: "close", id: "t-box" }, "delete the tab");
    expect(box.shown().map((op) => op.id)).toEqual(["t-local", "t-box"]);
  });

  it("sends a move by itself: no pin or reorder of the tab merges into it, into one queued before it, or into one already on its way", async () => {
    const sent: OutboxOp[] = [];
    const { box } = make(() => new Promise(() => undefined));
    box.enqueue({ kind: "delete", id: "busy" }, "delete the tab");
    box.enqueue({ kind: "patch", id: "t", body: { pinned: true, after: "a" } }, "pin the tab");
    box.enqueue({ kind: "move", id: "t", body: { workspace_id: "v", pinned: false } }, "move the tab");
    box.enqueue({ kind: "patch", id: "t", body: { pinned: false, after: "b" } }, "move the tab");
    box.enqueue({ kind: "patch", id: "t", body: { after: "c" } }, "move the tab");
    box.enqueue({ kind: "move", id: "t", body: { workspace_id: "w", pinned: true, after: "a" } }, "move the tab");
    expect(box.shown().slice(1)).toEqual([
      { kind: "patch", id: "t", body: { pinned: true, after: "a" } },
      { kind: "move", id: "t", body: { workspace_id: "v", pinned: false } },
      { kind: "patch", id: "t", body: { pinned: false, after: "c" } },
      { kind: "move", id: "t", body: { workspace_id: "w", pinned: true, after: "a" } },
    ]);
    let land: () => void = () => undefined;
    const { box: one } = make((op) => (sent.push(op), new Promise<void>((resolve) => (land = resolve))));
    one.enqueue({ kind: "patch", id: "t", body: { pinned: true, after: "" } }, "pin the tab");
    one.enqueue({ kind: "patch", id: "t", body: { after: "a" } }, "move the tab");
    land();
    await flush();
    land();
    await flush();
    expect(sent).toEqual([{ kind: "patch", id: "t", body: { pinned: true, after: "" } }, { kind: "patch", id: "t", body: { after: "a" } }]);
  });

  it("keeps a bookmark apart from a pin, so an unpin asked for after it does not undo both", () => {
    const { box } = make(() => new Promise(() => undefined));
    box.enqueue({ kind: "delete", id: "busy" }, "delete the tab");
    box.reachable(false);
    box.enqueue({ kind: "patch", id: "t", body: { pinned_url: "https://a.example/" } }, "update the pinned tab");
    box.enqueue({ kind: "patch", id: "t", body: { pinned: false } }, "unpin the tab");
    box.enqueue({ kind: "patch", id: "t", body: { pinned_url: "https://b.example/" } }, "update the pinned tab");
    expect(box.shown().slice(1)).toEqual([{ kind: "patch", id: "t", body: { pinned_url: "https://b.example/" } }, { kind: "patch", id: "t", body: { pinned: false } }]);
  });

  it("sends an unpin asked for after a pin and a new bookmark after both, so the bookmark is not refused as one of an unpinned tab", () => {
    const { box } = make(() => new Promise(() => undefined));
    box.enqueue({ kind: "delete", id: "busy" }, "delete the tab");
    box.enqueue({ kind: "patch", id: "t", body: { pinned: true, after: "a" } }, "pin the tab");
    box.enqueue({ kind: "patch", id: "t", body: { pinned_url: "https://a.example/" } }, "update the pinned tab");
    box.enqueue({ kind: "patch", id: "t", body: { pinned: false } }, "unpin the tab");
    expect(box.shown().slice(1)).toEqual([
      { kind: "patch", id: "t", body: { pinned: true, after: "a" } },
      { kind: "patch", id: "t", body: { pinned_url: "https://a.example/" } },
      { kind: "patch", id: "t", body: { pinned: false } },
    ]);
  });

  it("turns what is queued for a tab the box reopened under a new id to that id, and what names it as the tab to sit after", () => {
    const { box } = make(() => new Promise(() => undefined));
    box.enqueue({ kind: "delete", id: "busy" }, "delete the tab");
    box.enqueue({ kind: "patch", id: "old", body: { pinned: true, after: "" } }, "pin the tab");
    box.enqueue({ kind: "patch", id: "other", body: { after: "old" } }, "move the tab");
    box.enqueue({ kind: "delete", id: "old" }, "delete the tab");
    box.retarget("old", "new");
    expect(box.shown().slice(1)).toEqual([{ kind: "patch", id: "new", body: { pinned: true, after: "" } }, { kind: "patch", id: "other", body: { after: "new" } }, { kind: "delete", id: "new" }]);
  });

  it("stops showing a change it gave up on, until Retry takes it up again", async () => {
    let refuse = true;
    const { deps, box } = make(async () => {
      if (refuse) throw refused(409);
    });
    const seen = vi.fn();
    box.subscribe(seen);
    box.enqueue({ kind: "move", id: "t", body: { workspace_id: "v", pinned: false } }, "move the tab");
    expect(box.shown()).toHaveLength(1);
    await flush();
    expect(deps.failed).toHaveBeenCalledOnce();
    expect(box.shown()).toEqual([]);
    refuse = false;
    seen.mockClear();
    box.retry();
    expect(seen).toHaveBeenCalled();
    await flush();
    expect(deps.send).toHaveBeenCalledTimes(2);
  });

  it("sends changes at once and in order without waiting for the answers, and again in order from one the box could not take", async () => {
    const answers: Array<{ op: OutboxOp; resolve: () => void; reject: (error: unknown) => void }> = [];
    const { deps, box } = make((op) => new Promise<void>((resolve, reject) => void answers.push({ op, resolve, reject })));
    box.enqueue(created("t-0000000c"), "open the tab");
    box.enqueue({ kind: "patch", id: "t-0000000c", body: { pinned: true } }, "pin the tab");
    box.enqueue({ kind: "delete", id: "other" }, "delete the tab");
    expect(answers.map((asked) => asked.op.kind)).toEqual(["create", "patch", "delete"]);
    // The box could not take the first and applied nothing after it.
    answers[0]!.reject(refused(502));
    answers[1]!.reject(new NotSentError("behind"));
    answers[2]!.reject(new NotSentError("behind"));
    await flush();
    expect(deps.reconnecting).toHaveBeenCalledOnce();
    expect(answers.slice(3).map((asked) => asked.op.kind)).toEqual(["create", "patch", "delete"]);
    answers.slice(3).forEach((asked) => asked.resolve());
    await flush();
    expect(box.pending).toBe(0);
    expect(deps.failed).not.toHaveBeenCalled();
    expect(deps.settled).toHaveBeenCalled();
  });

  it("waits for a new workspace's or a moved tab's answer before sending what follows, which may name the id it gives", async () => {
    const answers: Array<{ op: OutboxOp; resolve: () => void }> = [];
    const { box } = make((op) => new Promise<void>((resolve) => void answers.push({ op, resolve })));
    box.enqueue({ kind: "move", id: "t", body: { workspace_id: "v", pinned: false } }, "move the tab");
    box.enqueue({ kind: "patch", id: "t", body: { after: "c" } }, "move the tab");
    box.enqueue({ kind: "delete", id: "other" }, "delete the tab");
    expect(answers.map((asked) => asked.op.kind)).toEqual(["move"]);
    box.retarget("t", "t2");
    answers[0]!.resolve();
    await flush();
    expect(answers.slice(1).map((asked) => [asked.op.kind, asked.op.id])).toEqual([["patch", "t2"], ["delete", "other"]]);
  });

  it("keeps changes while the box cannot be reached, and sends them when it can", async () => {
    const sent: OutboxOp[] = [];
    const { box } = make(async (op: OutboxOp) => void sent.push(op));
    box.reachable(false);
    box.enqueue({ kind: "patch", id: "t", body: { pinned: true } }, "pin the tab");
    box.enqueue({ kind: "patch", id: "t", body: { after: "a" } }, "move the tab");
    await flush();
    expect(sent).toEqual([]);
    box.reachable(true);
    await flush();
    expect(sent).toEqual([{ kind: "patch", id: "t", body: { pinned: true, after: "a" } }]);
  });
});
