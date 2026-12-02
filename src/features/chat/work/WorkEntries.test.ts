import { describe, expect, it } from "vitest";
import { thoughtFor } from "./WorkEntries";

describe("thoughtFor", () => {
  it("says how long a turn thought, from the entry before it to the turn", () => {
    expect(thoughtFor("2026-12-01T20:00:00.000Z", "2026-12-01T20:00:12.400Z")).toBe("Thought for 12s");
    expect(thoughtFor("2026-12-01T20:00:00.000Z", "2026-12-01T20:01:05.000Z")).toBe("Thought for 1m 5s");
  });

  it("says just Thought when it cannot tell", () => {
    expect(thoughtFor(null, "2026-12-01T20:00:12.000Z")).toBe("Thought");
    expect(thoughtFor("2026-12-01T20:00:12.000Z", "2026-12-01T20:00:12.200Z")).toBe("Thought");
  });
});
