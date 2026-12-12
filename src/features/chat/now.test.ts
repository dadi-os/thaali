import { describe, expect, it } from "vitest";
import type { AgentPresence, PresenceState } from "../../types/hath";
import { NOW_CARD, NOW_CARD_MAX_PX, NOW_GAP_PX, nowCardWidth, nowColumns, isLive, nowLine, nowWords, splitPinned, statusLine } from "./now";

function presence(state: PresenceState, activity: string | null = null): AgentPresence {
  return { state, activity, waiting_on: [], since: null };
}

const conv = (id: string, last_at = "2026-11-30T12:00:00.000Z") => ({ agent_id: id, agent_name: id, last_at });

describe("splitPinned", () => {
  it("pins only agents with unread messages, and puts everyone else, working or waiting included, in one list", () => {
    const conversations = ["idle-b", "unread-a", "waiting-z", "working-y", "unread-working"].map((id) => conv(id));
    const { pinned, rest } = splitPinned(conversations, { "unread-a": 2, "unread-working": 1, "idle-b": 0 });
    expect(pinned.map((c) => c.agent_id)).toEqual(["unread-a", "unread-working"]);
    expect(rest.map((c) => c.agent_id)).toEqual(["idle-b", "waiting-z", "working-y"]);
  });

  it("orders both newest message first, by name on a tie, whatever the agents are doing", () => {
    const { pinned, rest } = splitPinned([conv("old", "2026-11-28T09:00:00.000Z"), conv("new", "2026-11-30T18:00:00.000Z"), conv("mid", "2026-11-29T23:00:00.000Z")], {});
    expect(rest.map((c) => c.agent_id)).toEqual(["new", "mid", "old"]);
    expect(pinned).toEqual([]);
    const unread = splitPinned([conv("a", "2026-11-28T09:00:00.000Z"), conv("b", "2026-11-30T18:00:00.000Z")], { a: 1, b: 3 });
    expect(unread.pinned.map((c) => c.agent_id)).toEqual(["b", "a"]);
  });
});

describe("statusLine", () => {
  it("is the activity while working (else Working), what it waits on while waiting, and null at rest", () => {
    expect(statusLine(presence("working", "Reading gradescope.com"))).toBe("Reading gradescope.com");
    expect(statusLine(presence("working"))).toBe("Working");
    expect(statusLine({ ...presence("waiting"), waiting_on: [{ kind: "agent", agent_id: "career-manager" }] })).toBe("Waiting on career-manager");
    expect(statusLine({ ...presence("waiting"), waiting_on: [{ kind: "helper", task: "task/browser/1", helper: "browser", status: null, host: "piazza.com" }, { kind: "agent", agent_id: "a" }] })).toBe("Waiting on browser helper (piazza.com) +1");
    expect(statusLine(presence("waiting", "Waiting on a terminal helper"))).toBe("Waiting on a terminal helper");
    expect(statusLine(presence("waiting"))).toBe("Waiting");
    expect(statusLine(presence("idle"))).toBeNull();
    expect(statusLine(undefined)).toBeNull();
    expect(isLive(presence("waiting"))).toBe(true);
    expect(isLive(presence("idle"))).toBe(false);
  });
});

describe("nowLine", () => {
  it("is the status line while working or waiting, even for an unread agent, and N unread at rest", () => {
    expect(nowLine(presence("working", "Reading gradescope.com"), 3)).toBe("Reading gradescope.com");
    expect(nowLine(presence("working"), 0)).toBe("Working");
    expect(nowLine(presence("waiting", "Waiting on a browser helper (linkedin.com)"), 2)).toBe("Waiting on a browser helper (linkedin.com)");
    expect(nowLine(presence("idle"), 1)).toBe("1 unread");
    expect(nowLine(undefined, 4)).toBe("4 unread");
  });

  it("tells a screen reader the state and unread replies the line leaves out", () => {
    expect(nowWords("finance", presence("working", "Reading piazza.com"), 2)).toBe("finance, working, Reading piazza.com, 2 unread");
    expect(nowWords("coder", presence("waiting"), 0)).toBe("coder, Waiting");
    expect(nowWords("career", presence("idle"), 1)).toBe("career, 1 unread");
  });
});

describe("nowColumns", () => {
  it("fits fixed portrait cards: two in the narrowest rail, three in the default, five in the widest, never fewer than one", () => {
    expect(nowColumns(240)).toBe(2);
    expect(nowColumns(280)).toBe(3);
    expect(nowColumns(540)).toBe(5);
    expect(nowColumns(40)).toBe(1);
  });
});

describe("nowCardWidth", () => {
  it("shares a row's spare room between its cards so a full row spans the grid, never below the card's own width or past the cap", () => {
    for (const width of [248, 288, 330, 388, 470, 548]) {
      const columns = nowColumns(width);
      const card = nowCardWidth(width);
      expect(card).toBeGreaterThanOrEqual(NOW_CARD.width);
      expect(card).toBeLessThanOrEqual(NOW_CARD_MAX_PX);
      const row = columns * card + (columns - 1) * NOW_GAP_PX;
      expect(row).toBeLessThanOrEqual(width);
      if (card < NOW_CARD_MAX_PX) expect(width - row).toBeLessThan(columns);
    }
  });

  it("never shrinks a card below its own width in a narrow grid, and caps it in a wide one", () => {
    expect(nowCardWidth(60)).toBe(NOW_CARD.width);
    expect(nowCardWidth(2000)).toBeLessThanOrEqual(NOW_CARD_MAX_PX);
  });
});
