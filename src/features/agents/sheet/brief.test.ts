import { describe, expect, it } from "vitest";
import type { AgentPresence, AgentRecord, JobLedger } from "../../../types/hath";
import { answerByOf, briefOf } from "./brief";

const NOW = Date.parse("2026-11-15T12:00:00Z");
const OPENED = "2026-11-15T11:56:00Z";
const job = (over: Partial<JobLedger> = {}): JobLedger => ({
  job: 12,
  requester: null,
  opened: { seq: 12, at: OPENED, content: "Check the two pending charges." },
  answer_by: "2026-11-15T12:01:00Z",
  asks: [],
  helpers: [],
  stored: [],
  told: [],
  reminders: [],
  stopped: null,
  ...over,
});
const agent = (state: AgentPresence["state"], running: Partial<AgentRecord["running"]> = {}): Pick<AgentRecord, "id" | "running" | "presence"> => ({
  id: "finance",
  running: { job: null, ...running },
  presence: { state, activity: null, waiting_on: [], standing: null, since: null },
});

describe("briefOf: the job ledger as copy", () => {
  it("takes its tone from Hath's presence state, whatever the ledger says", () => {
    const stopped = { at: "2026-11-15T11:58:00Z", by: "ankur" };
    expect(briefOf(agent("working", { job: job({ stopped }) }), NOW).tone).toBe("working");
    expect(briefOf(agent("stopped", { job: job({ stopped }) }), NOW).tone).toBe("stopped");
    expect(briefOf(agent("waiting"), NOW).tone).toBe("waiting");
    expect(briefOf(agent("idle"), NOW).tone).toBe("idle");
  });

  it("says it works on Ankur's request, another agent's, or its own routine", () => {
    expect(briefOf(agent("working", { job: job() }), NOW).ask).toMatchObject({ who: "You", routine: false });
    expect(briefOf(agent("working", { job: job({ requester: "career-manager" }) }), NOW).ask).toMatchObject({ who: "career-manager", routine: false });
    expect(briefOf(agent("working", { job: job({ requester: "finance" }) }), NOW).ask).toMatchObject({ who: "Routine", routine: true });
    expect(briefOf(agent("working"), NOW).ask).toBeNull();
  });

  it("has no answer clock for a stopped agent, and counts down for one that works", () => {
    expect(briefOf(agent("stopped", { job: job({ stopped: { at: OPENED, by: "ankur" } }) }), NOW).answerBy).toBeNull();
    expect(briefOf(agent("working", { job: job() }), NOW).answerBy).toEqual({ overdue: false, label: "Answer due in 1m" });
  });

  it("carries what it asked, told, stored and will check back on", () => {
    const brief = briefOf(
      agent("working", {
        job: job({ asks: [{ to: "schedule", seq: 3, answered_seq: 4 }, { to: "health", seq: 5, answered_seq: null }], helpers: ["task/browser/3"], stored: ["Chase charges"], told: [{ seq: 6, preview: "Working on it." }], reminders: ["2026-11-15T12:20:00Z"] }),
      }),
      NOW,
    );
    expect(brief).toMatchObject({
      asked: [{ to: "schedule", replied: true }, { to: "health", replied: false }],
      helpers: ["task/browser/3"],
      stored: ["Chase charges"],
      told: ["Working on it."],
      checkBacks: ["2026-11-15T12:20:00Z"],
    });
  });
});

describe("answerByOf", () => {
  it("counts down to the answer time, then counts how late it is", () => {
    expect(answerByOf(job(), NOW)).toEqual({ overdue: false, label: "Answer due in 1m" });
    expect(answerByOf(job({ answer_by: "2026-11-15T11:57:00Z" }), NOW)).toEqual({ overdue: true, label: "Answer 3m overdue" });
  });

  it("has no clock once the requester was told, or for a job with no answer time", () => {
    expect(answerByOf(job({ told: [{ seq: 7, preview: "Done" }] }), NOW)).toBeNull();
    expect(answerByOf(job({ answer_by: null }), NOW)).toBeNull();
  });
});
