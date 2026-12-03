import { describe, expect, it } from "vitest";
import { formatAgeSpan, formatRelativeAge } from "../../../shared/lib/ux/time";
import type { ThreadItem, WorkBlock } from "../../../types/hath";
import { agentFacts, type LatestThreadFeed } from "./facts";

const NOW = Date.parse("2026-11-15T12:00:00Z");
const iso = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString();
const AGENT = "finance-specialist";
const agent = { id: AGENT, created_at: "2026-09-29T15:00:00Z" };
const created = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" }).format(new Date(agent.created_at));

/** A work block as `GET /agents/:id/thread` returns it. */
const work = (id: string, toMin: number | null, running = false): WorkBlock => ({
  type: "work",
  id,
  from_at: iso((toMin ?? 0) - 5),
  to_at: toMin === null ? null : iso(toMin),
  active_ms: 300_000,
  tool_calls: 4,
  usage: { calls: 3, input_tokens: 12, output_tokens: 900, cache_write: 1200, cache_read: 40_000 },
  running,
  failed: false,
  entries: [],
  in_flight: null,
});
const message = (seq: number, atMin: number, fromAgent: boolean): ThreadItem => ({
  type: "message",
  message: { id: `m${seq}`, seq, kind: "message", from_agent_id: fromAgent ? AGENT : null, to_agent_id: fromAgent ? null : AGENT, content: "x", created_at: iso(atMin) },
});
const ready = (...items: ThreadItem[]): LatestThreadFeed => ({ kind: "ready", page: { items, next_before: null } });
const lastActiveOf = (feed: LatestThreadFeed) => agentFacts({ agent, latest: feed, now: NOW }).find((fact) => fact.label === "Last active")!.value;

describe("time words", () => {
  it("says how long compactly, as Khisso's RelativeAge does", () => {
    expect(formatAgeSpan(20_000)).toBe("20s");
    expect(formatAgeSpan(4 * 60_000)).toBe("4m");
    expect(formatAgeSpan(163 * 60_000)).toBe("2h 43m");
    expect(formatAgeSpan(5 * 3_600_000)).toBe("5h");
    expect(formatAgeSpan(13 * 86_400_000)).toBe("13d");
    expect(formatAgeSpan(56 * 86_400_000)).toBe("8w");
    expect(formatAgeSpan(63 * 86_400_000)).toBe("2mo");
    expect(formatRelativeAge(iso(-4), NOW)).toBe("4m ago");
    expect(formatRelativeAge(iso(20), NOW)).toBe("in 20m");
    expect(formatRelativeAge(iso(0), NOW)).toBe("now");
  });
});

describe("agentFacts", () => {
  it("is the same short block for every agent: last active and the day it was created, one value each", () => {
    expect(agentFacts({ agent, latest: ready(work("work-1", -13 * 1440)), now: NOW }).map((fact) => [fact.label, fact.value])).toEqual([
      ["Last active", "13d ago"],
      ["Created", created],
    ]);
  });

  it("reads Last active from the newest thread page: Working now, else the later of its latest work and its newest message to Ankur, else Never", () => {
    expect(lastActiveOf(ready(message(4, -60, true), work("work-4", null, true)))).toBe("Working now");
    expect(lastActiveOf(ready(work("work-3", -50), message(4, -42, true)))).toBe("42m ago");
    expect(lastActiveOf(ready(message(4, -30, false), work("work-4", -12)))).toBe("12m ago");
    expect(lastActiveOf(ready(message(4, -30, false)))).toBe("Never");
  });

  it("keeps a page still being read and one that could not be read apart from Never", () => {
    expect(lastActiveOf({ kind: "loading" })).toBeNull();
    expect(lastActiveOf({ kind: "error" })).toBe("Could not read");
  });

  it("names who the agent reports to first, as a link", () => {
    const facts = agentFacts({ agent, latest: ready(), now: NOW, parent: { id: "boss", name: "career-manager" } });
    expect(facts[0]).toEqual({ label: "Reports to", value: "career-manager", agentId: "boss" });
    expect(facts).toHaveLength(3);
  });
});
