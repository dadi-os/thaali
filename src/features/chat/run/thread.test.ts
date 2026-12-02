import { describe, expect, it } from "vitest";
import type { ChatMessage } from "../../../contexts/chat";
import type { RunRecord } from "../../../types/hath";
import { runSpan, threadItems } from "./thread";

const T = (minutes: number, seconds = 0) => new Date(Date.parse("2026-12-01T10:00:00Z") + minutes * 60_000 + seconds * 1000).toISOString();
const NOW = Date.parse(T(30));

const run = (over: Partial<RunRecord>): RunRecord => ({
  id: "r",
  agent_id: "a",
  opened_by: null,
  started_at: T(0),
  ended_at: T(1),
  outcome: "yielded",
  error: null,
  usage: { calls: 1, input_tokens: 0, output_tokens: 0, cache_write: 0, cache_read: 0 },
  counts: { tool_calls: 0, messages_sent: 0, messages_received: 0 },
  activity_trimmed: false,
  ...over,
});
const message = (seq: number, at: string, fromUser: boolean): ChatMessage => ({ seq, from_user: fromUser, content: `m${seq}`, at });

describe("runSpan", () => {
  it("measures to the end, or to now while it goes on", () => {
    expect(runSpan({ started_at: T(0), ended_at: T(0, 42) }, NOW)).toBe(42_000);
    expect(runSpan({ started_at: T(29), ended_at: null }, NOW)).toBe(60_000);
  });
});

describe("threadItems", () => {
  it("puts each run at its start: after the message that opened it, before what it sent, a running one at the bottom", () => {
    const messages = [message(1, T(0), true), message(2, T(2), false), message(3, T(10), true)];
    const first = run({ id: "first", started_at: T(0, 1), ended_at: T(2, 30) });
    const live = run({ id: "live", started_at: T(10, 1), ended_at: null, outcome: "running" });
    const order = threadItems(messages, [live, first]).map((item) => (item.kind === "run" ? item.run.id : item.message.seq));
    expect(order).toEqual([1, "first", 2, 3, "live"]);
  });
});
