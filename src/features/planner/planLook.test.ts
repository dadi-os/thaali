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

  it("tints red a plan he was going to and was not at", () => {
    expect(planLook({ rsvp: "yes", attended: false }, "past")).toMatchObject({ kind: "missed", fill: "var(--slab-missed)", hatched: false, caption: "Didn’t attend" });
  });

  it("voids with hatching a plan he is not going to, or was not at without having said he was going", () => {
    expect(planLook({ rsvp: "no", attended: null }, "later")).toMatchObject({ kind: "declined", hatched: true, dashed: true, caption: "Not going" });
    expect(planLook({ rsvp: "no", attended: false }, "past")).toMatchObject({ kind: "declined", hatched: true, caption: "Didn’t attend" });
    expect(planLook({ rsvp: null, attended: false }, "past")).toMatchObject({ kind: "declined", hatched: true, caption: "Didn’t attend" });
  });

  it("follows the clock when nothing decides it: bright before the end, quiet after", () => {
    for (const rsvp of [null, "yes"] as const) {
      expect(kind(rsvp, null, "later")).toBe("upcoming");
      expect(kind(rsvp, null, "next")).toBe("upcoming");
      expect(kind(rsvp, null, "now")).toBe("now");
      expect(kind(rsvp, null, "past")).toBe("past");
    }
    expect(planLook({ rsvp: "yes", attended: null }, "past").caption).toBeNull();
  });
});
