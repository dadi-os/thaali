import { describe, expect, it, vi } from "vitest";
import { threadPage } from "../../../dev/fixtures/work";
import type { ThreadItem, ThreadMessage, ThreadPage, WorkBlock, WorkEntry } from "../../../types/hath";
import { blocksOf, inFlightOf, isPartial, mergeNewest, mergeOlder, oldestSeq, seedThought } from "./history";

const T = (minutes: number) => new Date(Date.parse("2026-12-01T10:00:00Z") + minutes * 60_000).toISOString();
const turn = (ord: number): WorkEntry => ({ ord, at: T(ord), type: "turn", usage: { input_tokens: 1, output_tokens: 1, cache_write: 0, cache_read: 0 }, thinking: null, text: `t${ord}`, calls: [] });
const block = (id: string, ords: number[], over: Partial<WorkBlock> = {}): WorkBlock => ({
  type: "work",
  id,
  from_at: T(0),
  to_at: T(1),
  active_ms: 1000,
  tool_calls: ords.length,
  usage: { calls: ords.length, input_tokens: 0, output_tokens: 0, cache_write: 0, cache_read: 0 },
  running: false,
  failed: false,
  entries: ords.map(turn),
  in_flight: null,
  ...over,
});
const message = (seq: number): ThreadItem => {
  const record: ThreadMessage = { id: `m${seq}`, seq, kind: "message", from_agent_id: null, to_agent_id: "a", content: `m${seq}`, created_at: T(seq) };
  return { type: "message", message: record };
};
const page = (items: ThreadItem[], next: string | null = null): ThreadPage => ({ items, next_before: next });
/** The thread as keys: m<seq>, then <block id>:<ords>. */
const shape = (items: ThreadItem[]) => items.map((item) => (item.type === "message" ? `m${item.message.seq}` : `${item.id}:${item.entries.map((entry) => entry.ord).join(",")}`));

describe("merging the newest page", () => {
  it("is the page itself when nothing is held", () => {
    const first = page([message(1), block("work-1", [0, 1])], "c1");
    expect(mergeNewest(null, first)).toEqual({ items: first.items, next_before: "c1" });
  });

  it("merges by key: the block's summary and call in flight are replaced, its entries from the page's lowest ord on, and the older cursor is kept", () => {
    const held = mergeNewest(null, page([message(1), block("work-1", [0, 1], { running: true, to_at: null, active_ms: 1000 })], "c1"));
    const older = mergeOlder(held, page([message(0)], "c0"));
    const next = mergeNewest(older, page([block("work-1", [1, 2, 3], { running: true, to_at: null, active_ms: 5000, in_flight: { step: 4, thinking: "x", started_at: T(3) } })]));
    expect(shape(next.items)).toEqual(["m0", "m1", "work-1:0,1,2,3"]);
    expect(blocksOf(next).get("work-1")?.active_ms).toBe(5000);
    expect(blocksOf(next).get("work-1")?.in_flight?.step).toBe(4);
    expect(next.next_before).toBe("c0");
  });

  it("keeps a message that closed the block and starts the next one after it", () => {
    const held = mergeNewest(null, page([message(1), block("work-1", [0, 1], { running: true, to_at: null })]));
    const next = mergeNewest(held, page([block("work-1", [1, 2]), message(2), block("work-2", [], { running: true, to_at: null })]));
    expect(shape(next.items)).toEqual(["m1", "work-1:0,1,2", "m2", "work-2:"]);
  });

  it("puts work-start before the first message and a block right after the message it follows", () => {
    const held = mergeNewest(null, page([block("work-start", [0]), message(1), block("work-1", [0]), message(2)]));
    const next = mergeNewest(held, page([message(2), block("work-2", [0])]));
    expect(shape(next.items)).toEqual(["work-start:0", "m1", "work-1:0", "m2", "work-2:0"]);
  });

  it("drops what is held when the page lacks the newest unit held, keeping the page and its cursor", () => {
    const held = mergeOlder(mergeNewest(null, page([message(1), block("work-1", [0, 1])], "c1")), page([message(0)], null));
    const far = page([message(40), block("work-40", [0])], "c40");
    expect(mergeNewest(held, far)).toEqual({ items: far.items, next_before: "c40" });
  });

  it("drops it too when the newest held message is not on the page", () => {
    const held = mergeNewest(null, page([message(1), message(2)], "c1"));
    expect(mergeNewest(held, page([message(3)], "c2")).items.map((item) => (item.type === "message" ? item.message.seq : 0))).toEqual([3]);
  });

  it("keeps what is held when a late row shifted the newest ords: the page still reaches the block at or before the held newest entry", () => {
    const held = mergeNewest(null, page([message(1), block("work-1", [0, 1, 2])]));
    const next = mergeNewest(held, page([block("work-1", [2, 3, 4])]));
    expect(shape(next.items)).toEqual(["m1", "work-1:0,1,2,3,4"]);
  });
});

describe("merging an older page", () => {
  it("lets a block span pages under one id: the older entries join the newer ones and the summary stays whole", () => {
    const held = mergeNewest(null, page([block("work-1", [5, 6, 7], { tool_calls: 8 })], "c5"));
    const next = mergeOlder(held, page([message(1), block("work-1", [2, 3, 4], { tool_calls: 8 })], "c2"));
    expect(shape(next.items)).toEqual(["m1", "work-1:2,3,4,5,6,7"]);
    expect(next.next_before).toBe("c2");
    expect(blocksOf(next).get("work-1")?.tool_calls).toBe(8);
  });

  it("does not take an older page's empty call in flight over the held one", () => {
    const held = mergeNewest(null, page([block("work-1", [5], { running: true, to_at: null, in_flight: { step: 6, thinking: "now", started_at: T(5) } })], "c5"));
    const next = mergeOlder(held, page([block("work-1", [4], { running: true, to_at: null })], null));
    expect(blocksOf(next).get("work-1")?.in_flight?.thinking).toBe("now");
    expect(next.next_before).toBeNull();
  });

  it("reads the oldest message held", () => {
    const held = mergeOlder(mergeNewest(null, page([message(5)], "c5")), page([message(2), message(3)]));
    expect(oldestSeq(held)).toBe(2);
    expect(oldestSeq(undefined)).toBeNull();
  });
});

describe("the call in flight", () => {
  it("is the running block's, and nothing when none runs", () => {
    expect(inFlightOf(page([block("work-1", [0], { running: true, to_at: null, in_flight: { step: 2, thinking: "a", started_at: T(0) } })]))?.step).toBe(2);
    expect(inFlightOf(page([block("work-1", [0])]))).toBeNull();
  });

  it("seeds the held thought from it, keeps a held one that streamed further, and drops it with none", () => {
    const inFlight = { step: 2, thinking: "abc", started_at: T(0) };
    expect(seedThought(null, inFlight)?.text).toBe("abc");
    const ahead = { step: 2, text: "abcdef", startedAt: T(0), at: T(0), seq: 9 };
    expect(seedThought(ahead, inFlight)).toBe(ahead);
    expect(seedThought(ahead, null)).toBeNull();
  });
});

describe("a long block across pages", () => {
  const long = () => {
    const pages: ThreadPage[] = [];
    let before: string | null = null;
    do {
      const page = threadPage("normal", "finance-specialist", 100, before);
      pages.push(page);
      before = page.next_before;
    } while (before !== null);
    return pages;
  };

  it("is whole once its pages are merged, with no entry missing and none twice", () => {
    vi.stubGlobal("location", { search: "?longBlock=250" });
    try {
      const pages = long();
      expect(pages.length).toBeGreaterThan(2);
      let held = mergeNewest(null, pages[0]!);
      const id = [...blocksOf(held).values()].find((block) => block.entries.length >= 90)?.id;
      expect(id).toBeDefined();
      expect(isPartial(blocksOf(held).get(id!)!, held.next_before !== null)).toBe(true);
      for (const page of pages.slice(1)) {
        held = mergeOlder(held, page);
      }
      const block = blocksOf(held).get(id!)!;
      expect(isPartial(block, held.next_before !== null)).toBe(false);
      expect(block.entries.map((entry) => entry.ord)).toEqual(block.entries.map((_, index) => index));
      expect(block.entries.filter((entry) => entry.type === "turn")).toHaveLength(250);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
