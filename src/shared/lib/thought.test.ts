import { describe, expect, it } from "vitest";
import { nextThought } from "./thought";

const at = "2026-12-01T20:00:00.000Z";
const later = "2026-12-01T20:00:05.000Z";

describe("nextThought", () => {
  it("takes each newer event's whole text, keeping when the step began", () => {
    const one = nextThought(null, { step: 1, thinking: "Reading the", seq: 1, at });
    const two = nextThought(one, { step: 1, thinking: "Reading the statement first", seq: 2, at: later });
    expect(two).toEqual({ step: 1, text: "Reading the statement first", startedAt: at, at: later, seq: 2 });
  });

  it("ignores an older event that arrives late", () => {
    const two = nextThought(nextThought(null, { step: 1, thinking: "All of it", seq: 2, at }), { step: 1, thinking: "All", seq: 1, at: later });
    expect(two.text).toBe("All of it");
  });

  it("starts again on a new step or a retried one", () => {
    const one = nextThought(null, { step: 1, thinking: "First step", seq: 3, at });
    expect(nextThought(one, { step: 2, thinking: "Second", seq: 1, at: later })).toMatchObject({ step: 2, text: "Second", startedAt: later });
    expect(nextThought(one, { step: 1, thinking: "Again", seq: 1, reset: true, at: later })).toMatchObject({ text: "Again", startedAt: later });
  });
});
