import { describe, expect, it } from "vitest";
import type { AgentRunning, JobLedger } from "../../types/hath";
import { agentMark, keepsState } from "./agentState";

const NOW = Date.parse("2026-11-15T12:00:00Z");
const job = (over: Partial<JobLedger> = {}): JobLedger => ({ job: 1, requester: null, opened: { seq: 1, at: "2026-11-15T11:50:00Z", content: "x" }, answer_by: null, asks: [], helpers: [], stored: [], told: [], reminders: [], stopped: null, ...over });
const running = (over: Partial<AgentRunning> = {}): AgentRunning => ({ job: null, ...over });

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
