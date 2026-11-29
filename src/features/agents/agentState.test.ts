import { describe, expect, it } from "vitest";
import type { AgentPresence, AgentRunning, JobLedger } from "../../types/hath";
import { agentMark, keepsState, quietLine } from "./agentState";

const NOW = Date.parse("2026-11-15T12:00:00Z");
const job = (over: Partial<JobLedger> = {}): JobLedger => ({ job: 1, requester: null, opened: { seq: 1, at: "2026-11-15T11:50:00Z", content: "x" }, answer_by: null, asks: [], helpers: [], stored: [], told: [], reminders: [], stopped: null, ...over });
const running = (over: Partial<AgentRunning> = {}): AgentRunning => ({ job: null, ...over });
const presence = (over: Partial<AgentPresence> = {}): AgentPresence => ({ state: "idle", activity: null, waiting_on: [], standing: null, since: null, ...over });

describe("keepsState", () => {
  it("keeps by state under each filter chip, stopped included", () => {
    expect(keepsState("All", "stopped")).toBe(true);
    expect(keepsState("Working", "waiting")).toBe(false);
    expect(keepsState("Waiting", "waiting")).toBe(true);
    expect(keepsState("Stopped", "stopped")).toBe(true);
    expect(keepsState("Idle", "stopped")).toBe(false);
  });
});

describe("agentMark", () => {
  it("flags an answer past its time with nothing sent, and nothing else", () => {
    expect(agentMark(running(), "idle", NOW)).toBeNull();
    expect(agentMark(running({ job: job() }), "working", NOW)).toBeNull();
    expect(agentMark(running({ job: job({ answer_by: "2026-11-15T11:55:00Z" }) }), "working", NOW)).toBe("overdue");
    expect(agentMark(running({ job: job({ answer_by: "2026-11-15T12:05:00Z" }) }), "working", NOW)).toBeNull();
    expect(agentMark(running({ job: job({ answer_by: "2026-11-15T11:55:00Z", told: [{ seq: 2, preview: "On it" }] }) }), "working", NOW)).toBeNull();
  });

  it("leaves a stopped agent to its state: it is not also overdue", () => {
    expect(agentMark(running({ job: job({ answer_by: "2026-11-15T11:55:00Z" }) }), "stopped", NOW)).toBeNull();
  });
});

describe("quietLine", () => {
  const thought = { wakeId: "w", step: 2, text: "Comparing the two charges against the statement" };

  it("is the live thought while the agent works, else Hath's activity", () => {
    expect(quietLine(presence({ state: "working", activity: "Reading piazza.com" }), thought)).toBe(thought.text);
    expect(quietLine(presence({ state: "working", activity: "Reading piazza.com" }), undefined)).toBe("Reading piazza.com");
    expect(quietLine(presence({ state: "waiting", activity: "Waiting on finance-specialist" }), thought)).toBe("Waiting on finance-specialist");
    expect(quietLine(presence({ state: "idle" }), thought)).toBeNull();
  });
});
