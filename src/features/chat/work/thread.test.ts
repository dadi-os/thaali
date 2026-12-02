import { describe, expect, it } from "vitest";
import type { ChatMessage } from "../../../contexts/chat";
import type { ThreadMessage, ThreadPage, WorkBlock } from "../../../types/hath";
import { blockSeq, oldestCoveredSeq, START_BLOCK, threadItems, workBlocks } from "./thread";

const T = (minutes: number) => new Date(Date.parse("2026-12-01T10:00:00Z") + minutes * 60_000).toISOString();

const block = (id: string, over: Partial<WorkBlock> = {}): WorkBlock => ({
  type: "work",
  id,
  from_at: T(0),
  to_at: T(1),
  active_ms: 60_000,
  tool_calls: 2,
  usage: { calls: 1, input_tokens: 0, output_tokens: 0, cache_write: 0, cache_read: 0 },
  running: false,
  failed: false,
  ...over,
});
const chat = (seq: number, fromUser: boolean): ChatMessage => ({ seq, from_user: fromUser, content: `m${seq}`, at: T(seq) });
const record = (seq: number): ThreadMessage => ({ id: `m${seq}`, seq, kind: "message", from_agent_id: null, to_agent_id: "a", content: `m${seq}`, created_at: T(seq) });
const page = (items: ThreadPage["items"], next: string | null = null): ThreadPage => ({ items, next_before: next });

describe("work block placement", () => {
  it("reads the message a block follows from its id", () => {
    expect(blockSeq("work-1180")).toBe(1180);
    expect(blockSeq(START_BLOCK)).toBeNull();
  });

  it("puts each block right after its message, and the start block first only when the thread reaches the first message", () => {
    const blocks = new Map([
      [START_BLOCK, block(START_BLOCK)],
      ["work-2", block("work-2")],
      ["work-3", block("work-3", { running: true, to_at: null })],
    ]);
    const order = (fromStart: boolean) => threadItems([chat(1, true), chat(2, false), chat(3, true)], blocks, fromStart).map((item) => (item.kind === "work" ? item.block.id : item.message.seq));
    expect(order(true)).toEqual([START_BLOCK, 1, 2, "work-2", 3, "work-3"]);
    expect(order(false)).toEqual([1, 2, "work-2", 3, "work-3"]);
  });

  it("draws no block for a message not drawn, and none after a message still sending", () => {
    const blocks = new Map([["work-9", block("work-9")]]);
    expect(threadItems([chat(1, true), { ...chat(-1, true), pending: true }], blocks, false).map((item) => item.kind)).toEqual(["message", "message"]);
  });

  it("collects the blocks of every page, the newer copy of one on two pages winning", () => {
    const pages = [page([{ type: "message", message: record(5) }, block("work-5", { tool_calls: 9 })], "c1"), page([{ type: "message", message: record(4) }, block("work-5", { tool_calls: 3 })])];
    expect(workBlocks(pages).get("work-5")?.tool_calls).toBe(9);
    expect(oldestCoveredSeq(pages)).toBe(4);
  });
});
