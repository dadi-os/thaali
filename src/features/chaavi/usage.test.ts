import { describe, expect, it } from "vitest";
import type { ChaaviItem, ChaaviLastUsed } from "../../types/chaavi";
import { actorLabel, isStale, orderItems, usedLine, usedShort } from "./usage";

const NOW = Date.parse("2026-12-13T12:00:00Z");
const used = (hoursAgo: number, by: string | null = "thaali", how: ChaaviLastUsed["how"] = "reveal"): ChaaviLastUsed => ({ at: new Date(NOW - hoursAgo * 3_600_000).toISOString(), by, how });
const item = (name: string, lastUsed: ChaaviLastUsed | null) => ({ id: name, name, type: "note", folderId: null, favorite: false, hasNotes: false, fields: [], revisionDate: null, lastUsed }) as ChaaviItem;

describe("last use", () => {
  it("names the actor in words", () => {
    expect(actorLabel(used(1, "browser-helper:agent-7"))).toBe("Browser helper");
    expect(actorLabel(used(1, "terminal-helper:a"))).toBe("Terminal helper");
    expect(actorLabel(used(1, "khisso", "autofill"))).toBe("Khisso AutoFill");
    expect(actorLabel(used(1, "khisso-autofill"))).toBe("Khisso AutoFill");
    expect(actorLabel(used(1, "khisso", "copy"))).toBe("Khisso");
    expect(actorLabel(used(1, null))).toBe("Unknown");
  });

  it("words a use and an unused item", () => {
    expect(usedLine(used(3, "browser-helper:x", "login"), NOW)).toBe("3h ago · Browser helper · signed in");
    expect(usedLine(null, NOW)).toBe("Never used");
    expect(usedShort(item("a", null), NOW)).toBe("Never");
    expect(usedShort(item("a", used(48)), NOW)).toBe("2d");
  });

  it("calls an item stale when never used or idle past 90 days", () => {
    expect(isStale(item("a", null), NOW)).toBe(true);
    expect(isStale(item("a", used(91 * 24)), NOW)).toBe(true);
    expect(isStale(item("a", used(24)), NOW)).toBe(false);
  });

  it("orders recent with never-used last and idle with never-used first", () => {
    const items = [item("b", used(5)), item("a", null), item("c", used(1)), item("d", used(900))];
    expect(orderItems(items, "recent").map((i) => i.name)).toEqual(["c", "b", "d", "a"]);
    expect(orderItems(items, "idle").map((i) => i.name)).toEqual(["a", "d", "b", "c"]);
    expect(orderItems(items, "name").map((i) => i.name)).toEqual(["a", "b", "c", "d"]);
  });
});
