import { describe, expect, it } from "vitest";
import type { ThreadMessage, WorkBlock } from "../../../types/hath";
import { reminderWords, wakeHeader, wakeOf } from "./wake";

const msg = (over: Partial<ThreadMessage>): ThreadMessage => ({ id: "m", seq: 1, kind: "message", from_agent_id: null, to_agent_id: "a", content: "x", created_at: "2026-12-03T10:00:00Z", ...over });
const block = (message: ThreadMessage, ord = 0): WorkBlock => ({ id: "b", entries: [{ ord, at: message.created_at, type: "message", message }] }) as unknown as WorkBlock;

describe("wakeOf", () => {
  it("names a reminder with its title, or none", () => {
    const wake = wakeOf(block(msg({ kind: "reminder", reminder_title: " Pay rent " })), false)!;
    expect(reminderWords(wake as never)).toBe("Pay rent");
    expect(reminderWords(wakeOf(block(msg({ kind: "reminder" })), false) as never)).toBe("Reminder");
  });
  it("names the agent that woke it, and Hath's notice", () => {
    expect(wakeHeader(wakeOf(block(msg({ from_agent_id: "statement-helper" })), false))).toBe("Woken by statement-helper");
    expect(wakeHeader(wakeOf(block(msg({ kind: "notice" })), false))).toBe("Woken by Hath");
  });
  it("shows the reminder marker and the wake line when the message above is the agent's own, or when nothing is above", () => {
    // afterUser is false: the thread message above (if any) is the agent's message to Ankur, or there is none.
    expect(wakeOf(block(msg({ kind: "reminder", reminder_title: "Pay rent" })), false)?.kind).toBe("reminder");
    expect(wakeHeader(wakeOf(block(msg({ from_agent_id: "statement-helper" })), false))).toBe("Woken by statement-helper");
  });
  it("words every cause for the one line above the pill: a reminder by its title, an agent, Hath, and nothing for none", () => {
    expect(wakeHeader(wakeOf(block(msg({ kind: "reminder", reminder_title: "Pay rent" })), false))).toBe("Pay rent");
    expect(wakeHeader(wakeOf(block(msg({ kind: "reminder" })), false))).toBe("Reminder");
    expect(wakeHeader(null)).toBeNull();
  });
  it("says nothing right under Ankur's own message, or when the first entries are unread", () => {
    expect(wakeOf(block(msg({ kind: "reminder" })), true)).toBeNull();
    expect(wakeOf(block(msg({ from_agent_id: "x" })), true)).toBeNull();
    expect(wakeOf(block(msg({ from_agent_id: "x" }), 3), false)).toBeNull();
  });
});
