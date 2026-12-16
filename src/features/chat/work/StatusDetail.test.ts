import { describe, expect, it } from "vitest";
import { sinceWords, targetParts, targetWords } from "./StatusDetail";

describe("status detail words", () => {
  it("names what a waiting agent waits on: an agent, or a helper with its page and state", () => {
    expect(targetWords({ kind: "agent", agent_id: "education-specialist" })).toBe("education-specialist");
    expect(targetWords({ kind: "helper", task: "task/browser/3f2a", helper: "browser", status: "working", host: "piazza.com" })).toBe("browser helper (piazza.com), working");
    expect(targetWords({ kind: "helper", task: "task/terminal/9", helper: "terminal", status: null, host: null })).toBe("terminal helper");
  });
  it("says how long the agent has been in its state, and nothing before Hath says when", () => {
    const now = Date.parse("2026-12-07T10:05:00Z");
    expect(sinceWords("2026-12-07T10:02:00Z", now)).toBe("3 min");
    expect(sinceWords("2026-12-07T10:04:20Z", now)).toBe("40s");
    expect(sinceWords(null, now)).toBeNull();
  });
  it("splits a target into its name and the quieter line under it", () => {
    expect(targetParts({ kind: "agent", agent_id: "career-manager" })).toEqual({ name: "career-manager", detail: "" });
    expect(targetParts({ kind: "helper", task: "task/browser/3f2a", helper: "browser", status: "working", host: "piazza.com" })).toEqual({ name: "browser helper", detail: "piazza.com · working" });
    expect(targetParts({ kind: "helper", task: "task/terminal/9", helper: "terminal", status: null, host: null })).toEqual({ name: "terminal helper", detail: "" });
  });
});
