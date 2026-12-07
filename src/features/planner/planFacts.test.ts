import { describe, expect, it } from "vitest";
import type { Plan } from "../../types/planner";
import { factsTitle, placeLine, planFacts } from "./planFacts";

const plan = (over: Partial<Plan> = {}): Plan => ({
  id: "p", title: "CSE 300 lecture", body: null, rsvp: null, start_at: "2026-12-07T10:20:00Z", end_at: "2026-12-07T11:40:00Z", all_day: false, time_zone: null, attended: null,
  place: { id: "pl", title: "Engineering Building", address: "1 Main St", room: "1345" }, hub: null, owner: "cse-300-specialist", notes: [], ...over,
});

describe("plan facts", () => {
  it("lists where, then the keeping agent, in the order blocks reveal them", () => {
    expect(planFacts(plan(), "cse-300-specialist")).toEqual([
      { kind: "place", text: "Engineering Building · room 1345" },
      { kind: "agent", text: "cse-300-specialist" },
    ]);
  });
  it("leaves out what a plan lacks: no place, no agent", () => {
    expect(planFacts(plan({ place: null }), null)).toEqual([]);
    expect(planFacts(plan({ place: null }), "x").map((fact) => fact.kind)).toEqual(["agent"]);
  });
  it("does not repeat the video call as a place", () => {
    const call = plan({ place: { id: "pl", title: "Zoom", address: "https://zoom.us/j/123456789", room: null }, join_url: "https://zoom.us/j/123456789" });
    expect(placeLine(call)).toBeNull();
  });
  it("puts every fact in the hover title", () => {
    expect(factsTitle(planFacts(plan(), "cse-300-specialist"))).toBe("Engineering Building · room 1345 · cse-300-specialist");
  });
});
