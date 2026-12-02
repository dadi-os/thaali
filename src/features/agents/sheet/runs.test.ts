import { describe, expect, it } from "vitest";
import type { RunEntry } from "../../../types/hath";
import { runDetail, runList } from "../../../dev/fixtures/runs";
import type { RunMessage } from "../../../types/hath";
import { callTarget, countsLine, haltSentence, nowLine, prettyJson, rawContent, openerLine, runDuration } from "./runs";

/** The newest run of the fixtures' working agent: running, with its last call unanswered. */
function runningEntries(): RunEntry[] {
  const [newest] = runList("normal", "finance-specialist", 5, null).runs;
  return runDetail("normal", "finance-specialist", newest!.id).entries;
}

const message = (over: Partial<RunMessage>): RunMessage => ({ id: "m", seq: 1, kind: "message", from_agent_id: null, to_agent_id: "a", content: "x", created_at: "2026-12-01T10:00:00Z", ...over });

describe("openerLine", () => {
  it("calls Ankur's message You and another agent's by its name, linked", () => {
    expect(openerLine(message({}))).toEqual({ lead: "You", agentId: null, name: null });
    expect(openerLine(message({ from_agent_id: "career-manager" }))).toEqual({ lead: "", agentId: "career-manager", name: "career-manager" });
  });

  it("calls a reminder's run Reminder: its title, or Reminder alone, never linked", () => {
    expect(openerLine(message({ kind: "reminder", from_agent_id: "a", reminder_title: "Morning money check" }))).toEqual({ lead: "Reminder: Morning money check", agentId: null, name: null });
    expect(openerLine(message({ kind: "reminder", from_agent_id: "a", reminder_title: null }))).toEqual({ lead: "Reminder", agentId: null, name: null });
    expect(openerLine(message({ kind: "reminder", from_agent_id: "a" }))).toEqual({ lead: "Reminder", agentId: null, name: null });
  });

  it("calls Hath's note Note from Hath and a run nothing opened Started by hand", () => {
    expect(openerLine(message({ kind: "notice" }))).toEqual({ lead: "Note from Hath", agentId: null, name: null });
    expect(openerLine(null)).toEqual({ lead: "Started by hand", agentId: null, name: null });
  });
});

describe("run figures", () => {
  it("counts what a run did and leaves out zeros", () => {
    expect(countsLine({ tool_calls: 22, messages_sent: 1, messages_received: 1 })).toBe("22 tool calls · 1 message sent");
    expect(countsLine({ tool_calls: 1, messages_sent: 0, messages_received: 0 })).toBe("1 tool call");
    expect(countsLine({ tool_calls: 0, messages_sent: 0, messages_received: 0 })).toBe("");
  });

  it("measures an ended run by its end and a running one by now", () => {
    const start = "2026-11-08T22:00:00.000Z";
    expect(runDuration({ started_at: start, ended_at: "2026-11-08T22:06:41.900Z" }, 0)).toBe("7m");
    expect(runDuration({ started_at: start, ended_at: null }, Date.parse(start) + 12_000)).toBe("12s");
  });
});

describe("callTarget", () => {
  it("prefers the keys that name a target and cuts long text", () => {
    expect(callTarget({ id: "task/browser/4fa9b970", message: "Read only..." })).toBe("task/browser/4fa9b970");
    expect(callTarget({ path: "~/finance/budget.md", content: "x" })).toBe("~/finance/budget.md");
    expect(callTarget({ instruction: "x".repeat(200) })).toHaveLength(72);
  });

  it("falls to the first text value, and is empty when there is none", () => {
    expect(callTarget({ flag: true, other: "hello" })).toBe("hello");
    expect(callTarget({})).toBe("");
    expect(callTarget(null)).toBe("");
  });
});

describe("nowLine", () => {
  it("reads the latest call, running while it has no result", () => {
    const line = nowLine(runningEntries());
    expect(line).toMatchObject({ name: "recall", target: "gym membership monthly charge", running: true });
  });

  it("answers null when no turn has called anything", () => {
    expect(nowLine(runningEntries().filter((entry) => entry.type === "message"))).toBeNull();
    expect(nowLine([])).toBeNull();
  });

  it("is not running once the call has its result", () => {
    const answered = runningEntries().map((entry): RunEntry => (entry.type === "turn" ? { ...entry, calls: entry.calls.map((call) => ({ ...call, result: call.result ?? { content: "ok", is_error: false, truncated: false, chars: 2 } })) } : entry));
    expect(nowLine(answered)?.running).toBe(false);
  });
});

describe("haltSentence", () => {
  it("turns Hath's error codes into plain sentences", () => {
    expect(haltSentence(new Error('HTTP 404 POST http://hath.dadi/x: {"error":{"type":"task_not_found"}}'))).toBe("That task no longer exists.");
    expect(haltSentence(new Error("HTTP 409 POST x: task_conflict"))).toBe("The task changed while stopping it; try again.");
    expect(haltSentence(new Error("HTTP 502 POST x: nas down"))).toBe("Nas did not answer, so the task was not stopped.");
  });
});

describe("tool text", () => {
  it("indents JSON and leaves other text and unfinished JSON as received", () => {
    expect(prettyJson('{"a":1}')).toBe('{\n  "a": 1\n}');
    expect(prettyJson("plain")).toBe("plain");
    expect(prettyJson('{"a":')).toBe('{"a":');
    expect(prettyJson({ b: 2 })).toBe('{\n  "b": 2\n}');
  });

  it("reads a raw row's content, or the whole payload when it has no text", () => {
    expect(rawContent({ payload: { content: "full text" } })).toBe("full text");
    expect(rawContent({ payload: { name: "x" } })).toBe('{\n  "name": "x"\n}');
  });
});
