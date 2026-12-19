import { describe, expect, it } from "vitest";
import type { NasWebFillItem } from "../../../types/nas";
import { groupItems, planFill } from "./fill";

const login = (id: string, match: NasWebFillItem["match"] = "exact"): NasWebFillItem => ({ id, name: id, type: "login", match });
const card: NasWebFillItem = { id: "card", name: "Visa", type: "card", match: "other", hint: "Visa ending 4242" };

describe("fill plan", () => {
  it("fills the one exact login by itself", () => {
    expect(planFill("login", [login("a")])).toEqual({ kind: "auto", item: login("a") });
  });

  it("asks when several logins match", () => {
    expect(planFill("login", [login("a"), login("b")])).toEqual({ kind: "choose" });
  });

  it("asks rather than fill when the only login is for another site", () => {
    expect(planFill("login", [login("a", "other")])).toEqual({ kind: "choose" });
  });

  it("shows nothing when there is nothing", () => {
    expect(planFill("login", [])).toEqual({ kind: "none" });
  });

  it("offers a card at once on a payment field and nothing without one", () => {
    expect(planFill("payment", [card])).toEqual({ kind: "choose" });
    expect(planFill("payment", [login("a")])).toEqual({ kind: "none" });
  });
});

describe("grouping", () => {
  it("puts a login for another site apart and keeps cards with this site, most recently used first", () => {
    const old = { ...login("old"), last_used: { at: "2026-01-01T00:00:00Z", by: null, how: "login" as const } };
    const recent = { ...login("recent"), last_used: { at: "2026-12-01T00:00:00Z", by: null, how: "login" as const } };
    const groups = groupItems([old, card, recent]);
    expect(groups.here.map((item) => item.id)).toEqual(["recent", "old", "card"]);
    expect(groups.other.map((item) => item.id)).toEqual([]);
    expect(groupItems([login("far", "other")]).other.map((item) => item.id)).toEqual(["far"]);
  });
});

import { groupByMatch } from "./fill";

describe("fill groups", () => {
  const at = (iso: string) => ({ at: iso, by: "ankur" }) as unknown as NasWebFillItem["last_used"];
  const items: NasWebFillItem[] = [
    { ...login("older"), last_used: at("2026-01-01T00:00:00Z") },
    { ...login("newer"), last_used: at("2026-02-01T00:00:00Z") },
    login("sibling", "parent"),
    login("elsewhere", "other"),
    card,
  ];

  it("groups by how well a login matches, newest use first", () => {
    const groups = groupByMatch(items);
    expect(groups.map((g) => g.id)).toEqual(["exact", "parent", "card", "other"]);
    expect(groups[0]!.items.map((i) => i.id)).toEqual(["newer", "older"]);
  });

  it("filters by name, username or hint and drops empty groups", () => {
    expect(groupByMatch(items, "4242").map((g) => g.id)).toEqual(["card"]);
    expect(groupByMatch(items, "ELSE").flatMap((g) => g.items.map((i) => i.id))).toEqual(["elsewhere"]);
    expect(groupByMatch(items, "zzz")).toEqual([]);
  });
});
