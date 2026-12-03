import { describe, expect, it } from "vitest";
import type { ThreadMessage, WorkBlock } from "../../../types/hath";
import { reminderWords, wakeLine, wakeOf } from "./wake";

const msg = (over: Partial<ThreadMessage>): ThreadMessage => ({ id: "m", seq: 1, kind: "message", from_agent_id: null, to_agent_id: "a", content: "x", created_at: "2026-12-03T10:00:00Z", ...over });
const block = (message: ThreadMessage, ord = 0): WorkBlock => ({ id: "b", entries: [{ ord, at: message.created_at, type: "message", message }] }) as unknown as WorkBlock;

describe("wakeOf", () => {
  it("names a reminder with its title, or none", () => {
    const wake = wakeOf(block(msg({ kind: "reminder", reminder_title: " Pay rent " })), false)!;
    expect(reminderWords(wake as never)).toBe("Pay rent");
    expect(reminderWords(wakeOf(block(msg({ kind: "reminder" })), false) as never)).toBe("Reminder");
  });
  it("names the agent that woke it, and Hath's notice", () => {
    expect(wakeLine(wakeOf(block(msg({ from_agent_id: "statement-helper" })), false)!)).toBe("Woken by statement-helper");
    expect(wakeLine(wakeOf(block(msg({ kind: "notice" })), false)!)).toBe("Woken by Hath");
  });
  it("says nothing after a thread message, or when the first entries are unread", () => {
    expect(wakeOf(block(msg({ from_agent_id: "x" })), true)).toBeNull();
    expect(wakeOf(block(msg({ from_agent_id: "x" }), 3), false)).toBeNull();
  });
});
