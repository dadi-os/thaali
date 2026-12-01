import { describe, expect, it } from "vitest";
import type { AgentPresence, PresenceState } from "../../types/hath";
import { NOW_CARD, NOW_CARD_MAX_PX, NOW_GAP_PX, nowCardWidth, nowColumns, nowLine, nowWords, splitNow } from "./now";

function presence(state: PresenceState, activity: string | null = null): AgentPresence {
  return { state, activity, waiting_on: [], standing: null, since: null };
}

const conv = (id: string, last_at = "2026-11-30T12:00:00.000Z") => ({ agent_id: id, agent_name: id, last_at });

describe("splitNow", () => {
  it("puts working, waiting and unread agents in Now in that order, by name, and everyone else in Idle by name when they last wrote at once", () => {
    const conversations = ["idle-b", "unread-a", "waiting-z", "working-y", "stopped", "working-b", "idle-a"].map((id) => conv(id));
    const presences = {
      "waiting-z": presence("waiting", "Waiting on career-manager"),
      "working-y": presence("working", "Reading piazza.com"),
      "working-b": presence("working"),
      stopped: presence("stopped"),
      "idle-a": presence("idle"),
    };
    const { now, rest } = splitNow(conversations, presences, { "unread-a": 2, "idle-b": 0 });
    expect(now.map((c) => c.agent_id)).toEqual(["working-b", "working-y", "waiting-z", "unread-a"]);
    expect(rest.map((c) => c.agent_id)).toEqual(["idle-a", "idle-b", "stopped"]);
  });

  it("orders Idle newest message first, as Khisso does", () => {
    const { rest } = splitNow([conv("old", "2026-11-28T09:00:00.000Z"), conv("new", "2026-11-30T18:00:00.000Z"), conv("mid", "2026-11-29T23:00:00.000Z")], {}, {});
    expect(rest.map((c) => c.agent_id)).toEqual(["new", "mid", "old"]);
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
