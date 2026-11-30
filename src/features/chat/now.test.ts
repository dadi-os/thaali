import { describe, expect, it } from "vitest";
import type { AgentPresence, PresenceState } from "../../types/hath";
import { nowLine, nowPlan, nowWords, splitNow } from "./now";

function presence(state: PresenceState, activity: string | null = null): AgentPresence {
  return { state, activity, waiting_on: [], standing: null, since: null };
}

const conv = (id: string) => ({ agent_id: id, agent_name: id });

describe("splitNow", () => {
  it("puts working, waiting and unread agents in Now in that order, by name, and leaves everyone else in the list in its order", () => {
    const conversations = ["idle-b", "unread-a", "waiting-z", "working-y", "stopped", "working-b", "idle-a"].map(conv);
    const presences = {
      "waiting-z": presence("waiting", "Waiting on career-manager"),
      "working-y": presence("working", "Reading piazza.com"),
      "working-b": presence("working"),
      stopped: presence("stopped"),
      "idle-a": presence("idle"),
    };
    const { now, rest } = splitNow(conversations, presences, { "unread-a": 2, "idle-b": 0 });
    expect(now.map((c) => c.agent_id)).toEqual(["working-b", "working-y", "waiting-z", "unread-a"]);
    expect(rest.map((c) => c.agent_id)).toEqual(["idle-b", "stopped", "idle-a"]);
  });

  it("keeps a stopped agent with unread replies in Now as idle, and never lists one agent twice", () => {
    const { now, rest } = splitNow([conv("a"), conv("b")], { a: presence("stopped") }, { a: 1 });
    expect(now.map((c) => c.agent_id)).toEqual(["a"]);
    expect(rest.map((c) => c.agent_id)).toEqual(["b"]);
  });
});

describe("nowLine", () => {
  it("is the activity while working, else Working; Waiting with no target; N unread at rest, a stopped agent included", () => {
    expect(nowLine(presence("working", "Reading gradescope.com"), 3)).toBe("Reading gradescope.com");
    expect(nowLine(presence("working"), 0)).toBe("Working");
    expect(nowLine(presence("waiting", "Waiting on a browser helper (linkedin.com)"), 2)).toBe("Waiting");
    expect(nowLine(presence("stopped"), 1)).toBe("1 unread");
    expect(nowLine(presence("idle"), 1)).toBe("1 unread");
    expect(nowLine(undefined, 4)).toBe("4 unread");
  });

  it("tells a screen reader the state and unread replies the line leaves out", () => {
    expect(nowWords("finance", presence("working", "Reading piazza.com"), 2)).toBe("finance, working, Reading piazza.com, 2 unread");
    expect(nowWords("coder", presence("waiting"), 0)).toBe("coder, Waiting");
    expect(nowWords("career", presence("idle"), 1)).toBe("career, 1 unread");
  });
});

describe("nowPlan", () => {
  it("gives few agents large orbs and many smaller ones, three across in the default rail", () => {
    expect(nowPlan(1, 292)).toMatchObject({ columns: 1, side: 64, text: 14 });
    expect(nowPlan(2, 292)).toMatchObject({ columns: 2, side: 56 });
    expect(nowPlan(4, 292).columns).toBe(2);
    expect(nowPlan(5, 292).columns).toBe(3);
    expect(nowPlan(6, 292)).toMatchObject({ columns: 3, side: 44, text: 13 });
    expect(nowPlan(12, 292)).toMatchObject({ columns: 3, side: 36 });
  });

  it("balances rows in the narrowest rail and spreads out in the widest", () => {
    expect(nowPlan(3, 252).columns).toBe(2);
    expect(nowPlan(6, 552).columns).toBe(6);
    expect(nowPlan(12, 552).columns).toBe(6);
    expect(nowPlan(7, 552).columns).toBe(4);
  });
});
