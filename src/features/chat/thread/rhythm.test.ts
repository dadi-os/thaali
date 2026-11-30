import { describe, expect, it } from "vitest";
import type { ChatMessage } from "../../../contexts/chat";
import { isOneLiner, rhythmOf } from "./rhythm";

const msg = (from_user: boolean, content: string, at: string): ChatMessage => ({ seq: 1, from_user, content, at });

describe("isOneLiner", () => {
  it("is one short paragraph without block Markdown", () => {
    expect(isOneLiner("Done: the weekly summary is in your inbox.")).toBe(true);
    expect(isOneLiner("Run `npm test` again.")).toBe(true);
    expect(isOneLiner("x".repeat(81))).toBe(false);
    expect(isOneLiner("Two\nlines")).toBe(false);
    expect(isOneLiner("- a list item")).toBe(false);
    expect(isOneLiner("## Heading")).toBe(false);
    expect(isOneLiner("> quoted")).toBe(false);
    expect(isOneLiner("| a | b |")).toBe(false);
    expect(isOneLiner("```ts")).toBe(false);
  });
});

describe("rhythmOf", () => {
  it("separates an agent message after an agent message, never one after his bubble or the first", () => {
    const a = msg(false, "First reply.", "2026-11-30T10:00:00Z");
    expect(rhythmOf(undefined, a)).toEqual({ separated: false, tight: false });
    expect(rhythmOf(msg(true, "Hi", "2026-11-30T09:59:00Z"), a)).toEqual({ separated: false, tight: false });
    expect(rhythmOf(a, msg(true, "Thanks", "2026-11-30T10:00:30Z"))).toEqual({ separated: false, tight: false });
  });

  it("tightens two agent one-liners at most two minutes apart, and only those", () => {
    const a = msg(false, "On it.", "2026-11-30T10:00:00Z");
    expect(rhythmOf(a, msg(false, "Signed in.", "2026-11-30T10:02:00Z"))).toEqual({ separated: true, tight: true });
    expect(rhythmOf(a, msg(false, "Signed in.", "2026-11-30T10:02:01Z"))).toEqual({ separated: true, tight: false });
    expect(rhythmOf(a, msg(false, "- a\n- b", "2026-11-30T10:00:10Z"))).toEqual({ separated: true, tight: false });
  });
});
