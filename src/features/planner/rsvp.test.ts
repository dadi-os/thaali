import { describe, expect, it } from "vitest";
import type { Plan } from "../../types/planner";
import { asksRsvp, rsvpAfter, rsvpChoice } from "./rsvp";

const plan: Plan = { id: "p", title: "CSE 300 lecture", body: null, rsvp: null, start_at: "2026-11-20T10:20:00.000Z", end_at: "2026-11-20T11:40:00.000Z", all_day: false, time_zone: null, attended: null, place: null, hub: null, owner: "cse-300-specialist", notes: [] };

describe("going", () => {
  it("is asked until the plan ends, and always of a plan with no end", () => {
    expect(asksRsvp(plan, new Date("2026-11-20T09:00:00.000Z"))).toBe(true);
    expect(asksRsvp(plan, new Date("2026-11-20T10:30:00.000Z"))).toBe(true);
    expect(asksRsvp(plan, new Date("2026-11-20T12:00:00.000Z"))).toBe(false);
    expect(asksRsvp({ ...plan, end_at: null }, new Date("2026-11-30T12:00:00.000Z"))).toBe(true);
  });

  it("writes the tapped answer, and the same answer again clears it", () => {
    expect(rsvpAfter(null, "yes")).toBe("yes");
    expect(rsvpAfter("yes", "yes")).toBeNull();
    expect(rsvpAfter("yes", "no")).toBe("no");
    expect(rsvpAfter("no", "no")).toBeNull();
  });

  it("selects the answer Yaad holds, and neither while it holds none", () => {
    expect(rsvpChoice(plan)).toBe("");
    expect(rsvpChoice({ ...plan, rsvp: "yes" })).toBe("yes");
    expect(rsvpChoice({ ...plan, rsvp: "no" })).toBe("no");
  });
});
