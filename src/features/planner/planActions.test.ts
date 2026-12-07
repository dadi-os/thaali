import { describe, expect, it, vi } from "vitest";
import type { Action } from "../../shared/interaction/actions";
import type { AgentRecord } from "../../types/hath";
import type { Plan } from "../../types/planner";
import { planActions, type PlanActionDeps } from "./planActions";

const plan: Plan = { id: "p1", title: "CSE 300 lecture", body: null, rsvp: "yes", start_at: "2026-11-16T15:20:00.000Z", end_at: "2026-11-16T16:40:00.000Z", all_day: false, time_zone: null, attended: null, place: null, hub: null, owner: "cse-300-specialist", notes: [] };

const BEFORE = new Date("2026-11-16T14:00:00.000Z");
const AFTER = new Date("2026-11-16T17:00:00.000Z");

function actionsOf(over: Partial<Plan> = {}, overrides: Partial<PlanActionDeps> = {}) {
  const deps: PlanActionDeps = { agent: null, now: BEFORE, setAttended: vi.fn(), setRsvp: vi.fn(), message: vi.fn(), join: vi.fn(), copyLink: vi.fn(), showInYaad: vi.fn(), ...overrides };
  const rows = planActions({ ...plan, ...over }, deps).filter((row): row is Action => row !== "separator");
  return { rows, deps, byId: (id: string) => rows.find((row) => row.id === id) };
}

describe("plan actions", () => {
  it("offers Attended only once the plan has passed, whatever Ankur said of going, and never for an all-day plan", () => {
    expect(actionsOf().byId("attended-yes")).toBeUndefined();
    expect(actionsOf({}, { now: new Date("2026-11-16T16:00:00.000Z") }).byId("attended-yes")).toBeUndefined();
    expect(actionsOf({}, { now: AFTER }).byId("attended-yes")).toBeDefined();
    expect(actionsOf({ rsvp: "no" }, { now: AFTER }).byId("attended-yes")).toBeDefined();
    expect(actionsOf({ all_day: true }, { now: AFTER }).byId("attended-no")).toBeUndefined();
  });

  it("writes true, false, and takes the same answer back as null", () => {
    const yes = actionsOf({}, { now: AFTER });
    void yes.byId("attended-yes")!.run();
    expect(yes.deps.setAttended).toHaveBeenCalledWith(expect.objectContaining({ id: "p1" }), true);
    const no = actionsOf({ attended: false }, { now: AFTER });
    expect(no.byId("attended-no")!.selected).toBe(true);
    void no.byId("attended-no")!.run();
    expect(no.deps.setAttended).toHaveBeenCalledWith(expect.objectContaining({ id: "p1" }), null);
  });

  it("offers Message agent only when an agent keeps the plan", () => {
    expect(actionsOf().byId("message")).toBeUndefined();
    const agent = { id: "cse-300-specialist", name: "cse-300-specialist" } as AgentRecord;
    const kept = actionsOf({}, { agent });
    void kept.byId("message")!.run();
    expect(kept.deps.message).toHaveBeenCalledWith("cse-300-specialist");
  });

  it("always offers Show in Yaad and opens details when there is a card", () => {
    const details = vi.fn();
    const out = actionsOf({}, { details });
    void out.byId("show-in-yaad")!.run();
    expect(out.deps.showInYaad).toHaveBeenCalledWith("p1");
    void out.byId("details")!.run();
    expect(details).toHaveBeenCalled();
  });

  it("offers Going and Not going until the plan ends, written straight to Yaad", () => {
    const out = actionsOf({ rsvp: "yes" });
    expect(out.byId("rsvp-yes")!.selected).toBe(true);
    expect(out.byId("rsvp-no")!.selected).toBe(false);
    void out.byId("rsvp-no")!.run();
    expect(out.deps.setRsvp).toHaveBeenCalledWith(expect.objectContaining({ id: "p1" }), "no");
    void out.byId("rsvp-yes")!.run();
    expect(out.deps.setRsvp).toHaveBeenLastCalledWith(expect.objectContaining({ id: "p1" }), null);
  });

  it("offers Going and Not going with no agent, and for a plan with no end, but not once the plan has ended", () => {
    expect(actionsOf({}, { agent: null }).byId("rsvp-yes")).toBeDefined();
    expect(actionsOf({ end_at: null }, { now: AFTER }).byId("rsvp-yes")).toBeDefined();
    expect(actionsOf({}, { now: AFTER }).byId("rsvp-yes")).toBeUndefined();
  });

  it("offers Join call and Copy link for a virtual plan, and neither for any other", () => {
    const virtual = actionsOf({ place: { id: "p", title: "Standup", address: "https://meet.google.com/abc-defg-hij", room: null } });
    expect(virtual.byId("join-call")?.detail).toBe("Google Meet · meet.google.com");
    void virtual.byId("join-call")!.run();
    expect(virtual.deps.join).toHaveBeenCalledWith("https://meet.google.com/abc-defg-hij");
    void virtual.byId("copy-link")!.run();
    expect(virtual.deps.copyLink).toHaveBeenCalledWith("https://meet.google.com/abc-defg-hij");
    expect(actionsOf().byId("join-call")).toBeUndefined();
  });
});
