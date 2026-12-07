import { describe, expect, it } from "vitest";
import type { Plan } from "../../types/planner";
import { planLook } from "./planLook";
import type { TimeState } from "./timeState";

type Going = Plan["rsvp"];
type There = Plan["attended"];
const kind = (rsvp: Going, attended: There, state: TimeState) => planLook({ rsvp, attended }, state).kind;

describe("planLook", () => {
  it("lets an attended answer win: green whether or not he said he was going", () => {
    for (const rsvp of [null, "yes", "no"] as const) expect(planLook({ rsvp, attended: true }, "past")).toMatchObject({ kind: "attended", fill: "var(--slab-attended)", hatched: false, caption: "Attended" });
  });

  it("tints red a plan he was not at and did not say he is not going to", () => {
    for (const rsvp of ["yes", null] as const) expect(planLook({ rsvp, attended: false }, "past")).toMatchObject({ kind: "missed", fill: "var(--slab-missed)", hatched: false, caption: "Didn’t attend" });
  });

  it("voids with hatching a plan he is not going to, whether or not he says he was not there", () => {
    expect(planLook({ rsvp: "no", attended: null }, "later")).toMatchObject({ kind: "declined", hatched: true, dashed: true, caption: "Not going" });
    expect(planLook({ rsvp: "no", attended: false }, "past")).toMatchObject({ kind: "declined", hatched: true, caption: "Didn’t attend" });
  });

  it("follows the clock when nothing decides it", () => {
    for (const rsvp of [null, "yes"] as const) {
      expect(kind(rsvp, null, "later")).toBe("upcoming");
      expect(kind(rsvp, null, "next")).toBe("upcoming");
      expect(kind(rsvp, null, "now")).toBe("now");
    }
  });

  it("keeps a past plan with nothing answered bright with a dashed ask, and a going one with no attendance quiet", () => {
    expect(planLook({ rsvp: null, attended: null }, "past")).toMatchObject({ kind: "unanswered", fill: "var(--slab)", dashed: true, caption: null });
    expect(planLook({ rsvp: "yes", attended: null }, "past")).toMatchObject({ kind: "past", dashed: false, caption: null });
  });
});
