import { describe, expect, it } from "vitest";
import type { Recurrence, Reminder } from "../../../types/hath";
import { activeReminders, daysLabel, nextRunWords, recurrenceWords, reminderName, timeLabel } from "./reminders";

const daily = (at: string[], days: Recurrence["days"] = null, max: number | null = null): Recurrence => ({ kind: days === null ? "daily" : "weekly", at_local: at, days, every_minutes: null, max_runs: max });

describe("recurrenceWords", () => {
  it("says Once for a one-shot", () => {
    expect(recurrenceWords(null)).toBe("Once");
  });

  it("names every set time of a daily reminder in one line", () => {
    expect(recurrenceWords(daily(["09:20", "13:10", "19:40"]))).toBe("Daily 9:20 AM, 1:10 PM, 7:40 PM");
  });

  it("names weekdays, weekends and other days", () => {
    expect(recurrenceWords(daily(["08:00"], ["mon", "tue", "wed", "thu", "fri"]))).toBe("Weekdays 8:00 AM");
    expect(recurrenceWords(daily(["10:00"], ["sun", "sat"]))).toBe("Weekends 10:00 AM");
    expect(recurrenceWords(daily(["18:00"], ["fri", "mon"]))).toBe("Mon, Fri 6:00 PM");
  });

  it("says an interval in minutes or hours, its days and its run limit", () => {
    expect(recurrenceWords({ kind: "interval", at_local: null, days: null, every_minutes: 20, max_runs: null })).toBe("Every 20 min");
    expect(recurrenceWords({ kind: "interval", at_local: null, days: ["mon", "tue", "wed", "thu", "fri"], every_minutes: 90, max_runs: 3 })).toBe("Every 1 h 30 min on Weekdays, 3 runs");
    expect(recurrenceWords(daily(["07:00"], null, 1))).toBe("Daily 7:00 AM, 1 run");
  });

  it("says the day a cadence ends, with its run limit, and the year only when it is not this year's", () => {
    const now = Date.parse("2026-12-01T12:00:00");
    const until = new Date("2026-12-20T23:00:00").toISOString();
    expect(recurrenceWords({ ...daily(["09:20"]), until }, now)).toBe("Daily 9:20 AM, until Dec 20");
    expect(recurrenceWords({ kind: "interval", at_local: null, days: null, every_minutes: 20, max_runs: 3, until }, now)).toBe("Every 20 min, 3 runs, until Dec 20");
    expect(recurrenceWords({ ...daily(["09:20"]), until: new Date("2027-01-04T09:00:00").toISOString() }, now)).toBe("Daily 9:20 AM, until Jan 4, 2027");
    expect(recurrenceWords({ ...daily(["09:20"]), until: null }, now)).toBe("Daily 9:20 AM");
  });

  it("reads the fields, not the kind, so a kind this build does not know still says something", () => {
    const unknown = (fields: Omit<Recurrence, "kind">) => ({ kind: "fortnightly", ...fields }) as unknown as Recurrence;
    expect(recurrenceWords(unknown({ at_local: ["08:00"], days: null, every_minutes: null, max_runs: null }))).toBe("Daily 8:00 AM");
    expect(recurrenceWords(unknown({ at_local: null, days: null, every_minutes: null, max_runs: 2 }))).toBe("Repeats, 2 runs");
  });
});

describe("reminder words", () => {
  it("reads times and days", () => {
    expect(timeLabel("00:05")).toBe("12:05 AM");
    expect(daysLabel(null)).toBe("Daily");
    expect(() => timeLabel("noon")).toThrow();
  });

  it("calls a reminder by its title, else its note's first line", () => {
    expect(reminderName({ title: "Email triage", note: "Read the mail." })).toBe("Email triage");
    expect(reminderName({ title: null, note: "\nAnkur asked to work on his short.\nMore." })).toBe("Ankur asked to work on his short.");
  });

  it("says when it fires next, nearest first", () => {
    const now = Date.parse("2026-12-01T16:00:00");
    expect(nextRunWords("2026-12-01T20:00:00", now)).toMatch(/^in 4h · \w+ 8:00 PM$/);
  });

  it("keeps the active ones, next run first, leaving the ended ones out", () => {
    const base = { agent_id: "a", title: null, note: "n", recurrence: null, runs: 0, last_run_at: null, created_at: "2026-12-01T00:00:00Z" };
    const list: Reminder[] = [
      { ...base, id: "late", next_run_at: "2026-12-03T00:00:00Z", active: true },
      { ...base, id: "ended", next_run_at: "2026-12-01T00:00:00Z", active: false },
      { ...base, id: "soon", next_run_at: "2026-12-02T00:00:00Z", active: true },
    ];
    expect(activeReminders(list).map((r) => r.id)).toEqual(["soon", "late"]);
  });
});
