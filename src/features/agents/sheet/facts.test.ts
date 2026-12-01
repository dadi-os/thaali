import { describe, expect, it } from "vitest";
import { formatAgeSpan, formatRelativeAge } from "../../../shared/lib/ux/time";
import { agentFacts } from "./facts";

const NOW = Date.parse("2026-11-15T12:00:00Z");
const iso = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString();
const agent = { updated_at: iso(-13 * 1440), created_at: "2026-09-29T15:00:00Z" };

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
    expect(agentFacts({ agent, now: NOW }).map((fact) => [fact.label, fact.value])).toEqual([
      ["Last active", "13d ago"],
      ["Created", new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" }).format(new Date(agent.created_at))],
    ]);
  });

  it("names who the agent reports to first, as a link", () => {
    const facts = agentFacts({ agent, now: NOW, parent: { id: "boss", name: "career-manager" } });
    expect(facts[0]).toEqual({ label: "Reports to", value: "career-manager", agentId: "boss" });
    expect(facts).toHaveLength(3);
  });
});
