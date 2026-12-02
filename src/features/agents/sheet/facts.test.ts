import { describe, expect, it } from "vitest";
import { formatAgeSpan, formatRelativeAge } from "../../../shared/lib/ux/time";
import type { RunRecord } from "../../../types/hath";
import { agentFacts, type LastRunFeed } from "./facts";

const NOW = Date.parse("2026-11-15T12:00:00Z");
const iso = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString();
const agent = { created_at: "2026-09-29T15:00:00Z" };
const created = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" }).format(new Date(agent.created_at));

/** A run as `GET /agents/:id/runs?limit=1` returns it. */
const run = (startedMin: number, endedMin: number | null): RunRecord => ({
  id: "0b6f7d5e-6a0c-4b1e-9a43-2f1d7c3a1000",
  agent_id: "finance-specialist",
  started_at: iso(startedMin),
  ended_at: endedMin === null ? null : iso(endedMin),
  outcome: endedMin === null ? "running" : "yielded",
  error: null,
  usage: { calls: 3, input_tokens: 12, output_tokens: 900, cache_write: 1200, cache_read: 40_000 },
  counts: { tool_calls: 4, messages_sent: 1, messages_received: 1 },
  activity_trimmed: false,
});
const lastActive = (lastRun: LastRunFeed) => agentFacts({ agent, lastRun, now: NOW }).find((fact) => fact.label === "Last active")!.value;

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
    expect(agentFacts({ agent, lastRun: { kind: "ready", run: run(-13 * 1440 - 5, -13 * 1440) }, now: NOW }).map((fact) => [fact.label, fact.value])).toEqual([
      ["Last active", "13d ago"],
      ["Created", created],
    ]);
  });

  it("reads Last active from the newest run: when it ended, Working now while it is open, Never with no run", () => {
    expect(lastActive({ kind: "ready", run: run(-50, -42) })).toBe("42m ago");
    expect(lastActive({ kind: "ready", run: run(-3, null) })).toBe("Working now");
    expect(lastActive({ kind: "ready", run: null })).toBe("Never");
  });

  it("keeps a run still being read and one that could not be read apart from Never", () => {
    expect(lastActive({ kind: "loading" })).toBeNull();
    expect(lastActive({ kind: "error" })).toBe("Could not read");
  });

  it("names who the agent reports to first, as a link", () => {
    const facts = agentFacts({ agent, lastRun: { kind: "ready", run: null }, now: NOW, parent: { id: "boss", name: "career-manager" } });
    expect(facts[0]).toEqual({ label: "Reports to", value: "career-manager", agentId: "boss" });
    expect(facts).toHaveLength(3);
  });
});
